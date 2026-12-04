import { LeadsRepository, type DuplicateMatch } from "../../repositories/leads.repository.js";
import { ClientsRepository } from "../../repositories/clients.repository.js";
import { ProjectsRepository } from "../../repositories/projects.repository.js";
import { AuditLogsRepository } from "../../repositories/audit-logs.repository.js";
import type { ConvertLeadInput, CreateLeadInput, UpdateLeadInput } from "../../validators/lead.validator.js";
import type { LeadAuditRecord, LeadRecord, LeadStageEventRecord } from "../../infrastructure/persistence/records.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../../infrastructure/persistence/sql/executor.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { HttpError } from "../../common/http-error.js";
import { runBackendWebsiteAudit } from "./website-audit-engine.js";
import { STAGES, allowedNextStages, canTransition, isStage, type Stage } from "./stages.js";
import { companyDomain, normalizeEmail, normalizePhone, normalizeWebsite } from "./normalize.js";
import { csvCell, parseLeadImport, toCsv } from "./csv.js";
import { DISCOVERY_SOURCES, istDate, istDayStart } from "../discovery/time.js";

export interface GetLeadsQuery {
  orgId: string;
  search?: string;
  stage?: string;
  category?: string;
  /** Only leads created by daily discovery today (IST). */
  newToday?: boolean;
  page?: number;
  limit?: number;
}

export interface Actor {
  userId?: string;
  name?: string;
  email?: string;
}

export interface LeadAuditDto {
  auditId: string;
  performanceScore: number;
  seoScore: number;
  accessibilityScore: number;
  mobileScore: number;
  detectedTech: string[];
  issues: unknown[];
  createdAt: string;
}

export type LeadDto = Omit<LeadRecord, "ROWID"> & {
  id: string;
  allowedNextStages: Stage[];
  latestAudit?: LeadAuditDto | null;
  stageHistory?: LeadStageEventRecord[];
};

export function toLeadDto(lead: LeadRecord): LeadDto {
  const { ROWID: _rowid, ...rest } = lead;
  return { ...rest, id: lead.leadId, allowedNextStages: allowedNextStages(lead.stage) };
}

function toAuditDto(a: LeadAuditRecord): LeadAuditDto {
  let issues: unknown[] = [];
  try {
    const parsed = a.issuesJson ? JSON.parse(a.issuesJson) : [];
    issues = Array.isArray(parsed) ? parsed : [];
  } catch {
    issues = [];
  }
  return {
    auditId: a.auditId,
    performanceScore: a.performanceScore,
    seoScore: a.seoScore,
    accessibilityScore: a.accessibilityScore,
    mobileScore: a.mobileScore,
    detectedTech: a.detectedTech ? a.detectedTech.split(",").map((t) => t.trim()).filter(Boolean) : [],
    issues,
    createdAt: a.createdAt,
  };
}

const DUPLICATE_LABEL: Record<DuplicateMatch["reason"], string> = {
  googlePlaceId: "the same Google place",
  osmId: "the same OpenStreetMap place",
  domain: "the same website domain",
  phone: "the same phone number",
  email: "the same email",
};

function duplicateError(match: DuplicateMatch): HttpError {
  return new HttpError(409, `Duplicate of "${match.lead.businessName}" (${DUPLICATE_LABEL[match.reason]})`, "DUPLICATE_LEAD", {
    duplicateOf: match.lead.leadId,
    duplicateName: match.lead.businessName,
    reason: match.reason,
  });
}

/** Postgres unique_violation: a concurrent insert won the race on a dedupe index. */
function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

interface DedupeKeys {
  googlePlaceId?: string;
  osmId?: string;
  domain?: string;
  phoneNormalized?: string;
  email?: string;
}

function dedupeKeys(input: { website?: string; email?: string; phone?: string; googlePlaceId?: string; osmId?: string }): DedupeKeys {
  return {
    googlePlaceId: input.googlePlaceId || undefined,
    osmId: input.osmId || undefined,
    domain: companyDomain(input.website, input.email),
    phoneNormalized: normalizePhone(input.phone),
    email: normalizeEmail(input.email),
  };
}

function actorLabel(actor: Actor): string | undefined {
  return actor.userId;
}

export class LeadsService {
  static async getLeads(params: GetLeadsQuery) {
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, Math.min(100, params.limit || 10));
    const stage = params.stage && params.stage !== "All" ? params.stage : undefined;
    if (stage && !isStage(stage)) throw new HttpError(400, `Unknown stage "${stage}"`, "INVALID_STAGE");
    const category = params.category && params.category !== "All" ? params.category : undefined;

    const [{ leads, total }, byStage] = await Promise.all([
      LeadsRepository.findByOrg(params.orgId, {
        stage,
        category,
        search: params.search?.trim() || undefined,
        ...(params.newToday ? { source: DISCOVERY_SOURCES, createdFrom: istDayStart(istDate(new Date())) } : {}),
        limit,
        offset: (page - 1) * limit,
      }),
      LeadsRepository.countByStage(params.orgId),
    ]);
    const counts: Record<string, number> = { All: Object.values(byStage).reduce((a, b) => a + b, 0) };
    for (const s of STAGES) counts[s] = byStage[s] ?? 0;

    return {
      leads: leads.map(toLeadDto),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      counts,
      stages: STAGES,
    };
  }

  static async requireLead(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadRecord> {
    const lead = await LeadsRepository.findById(leadId, orgId, q);
    if (!lead) throw new HttpError(404, "Lead not found", "NOT_FOUND");
    return lead;
  }

  static async getLeadDetail(leadId: string, orgId: string): Promise<LeadDto> {
    const lead = await this.requireLead(leadId, orgId);
    const [audit, history] = await Promise.all([
      LeadsRepository.getAudit(lead.leadId, orgId),
      LeadsRepository.getStageEvents(lead.leadId, orgId),
    ]);
    return { ...toLeadDto(lead), latestAudit: audit ? toAuditDto(audit) : null, stageHistory: history };
  }

  /**
   * Creates a lead after deterministic dedupe (place id, company domain, phone, email). The
   * unique indexes are the final guard: a concurrent duplicate insert also yields 409.
   */
  static async createLead(input: CreateLeadInput, orgId: string, actor: Actor = {}): Promise<LeadDto> {
    const email = normalizeEmail(input.email);
    const keys = dedupeKeys({ ...input, email });
    const db = await getDb();
    try {
      const lead = await db.tx(async (t) => {
        const dup = await LeadsRepository.findDuplicate(orgId, keys, undefined, t);
        if (dup) throw duplicateError(dup);
        const created = await LeadsRepository.create(
          {
            leadId: newId("lead"),
            organizationId: orgId,
            businessName: input.businessName,
            category: input.category ?? "",
            contactName: input.contactName,
            email,
            phone: input.phone,
            website: normalizeWebsite(input.website),
            address: input.address,
            city: input.city ?? input.location?.split(",")[0]?.trim() ?? undefined,
            rating: input.rating ?? undefined,
            reviewCount: input.reviewCount ?? undefined,
            source: input.source ?? "Manual Entry",
            sourceAttribution: input.sourceAttribution,
            googlePlaceId: keys.googlePlaceId,
            osmId: keys.osmId,
            domain: keys.domain,
            phoneNormalized: keys.phoneNormalized,
            stage: "Prospect",
          },
          t
        );
        await LeadsRepository.addStageEvent(
          { leadId: created.leadId, organizationId: orgId, fromStage: null, toStage: "Prospect", changedBy: actorLabel(actor), reason: "created" },
          t
        );
        return created;
      });
      return toLeadDto(lead);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const dup = await LeadsRepository.findDuplicate(orgId, keys);
        if (dup) throw duplicateError(dup);
        throw new HttpError(409, "A lead with the same identity already exists", "DUPLICATE_LEAD");
      }
      throw err;
    }
  }

  /**
   * Field edits and/or a stage move. Stage moves must follow the transition table; Won is
   * reached only through conversion (so every Won lead has a client).
   */
  static async updateLead(leadId: string, orgId: string, input: UpdateLeadInput, actor: Actor = {}): Promise<LeadDto> {
    const db = await getDb();
    try {
      const lead = await db.tx(async (t) => {
        let lead = await LeadsRepository.findByIdForUpdate(leadId, orgId, t);
        if (!lead) throw new HttpError(404, "Lead not found", "NOT_FOUND");

        const fields: Partial<LeadRecord> = {};
        for (const k of ["businessName", "category", "contactName", "phone", "address", "city"] as const) {
          if (input[k] !== undefined) fields[k] = input[k];
        }
        if (input.website !== undefined) fields.website = normalizeWebsite(input.website);
        if (input.email !== undefined) fields.email = normalizeEmail(input.email);
        const identityChanged = input.website !== undefined || input.email !== undefined || input.phone !== undefined;
        if (identityChanged) {
          const keys = dedupeKeys({
            website: fields.website ?? lead.website,
            email: fields.email ?? lead.email,
            phone: fields.phone ?? lead.phone,
          });
          const dup = await LeadsRepository.findDuplicate(orgId, keys, lead.leadId, t);
          if (dup) throw duplicateError(dup);
          fields.domain = keys.domain;
          fields.phoneNormalized = keys.phoneNormalized;
        }
        if (Object.keys(fields).length > 0) lead = await LeadsRepository.update(lead.leadId, orgId, fields, t);

        if (input.stage && input.stage !== lead.stage) {
          if (input.stage === "Won") {
            throw new HttpError(422, "Mark a lead as Won by converting it to a client", "USE_CONVERT");
          }
          if (!canTransition(lead.stage, input.stage)) {
            throw new HttpError(422, `Cannot move a lead from ${lead.stage} to ${input.stage}`, "INVALID_TRANSITION", {
              from: lead.stage,
              to: input.stage,
              allowed: allowedNextStages(lead.stage),
            });
          }
          const moved = await LeadsRepository.changeStage(
            lead.leadId,
            orgId,
            {
              from: lead.stage,
              to: input.stage,
              changedBy: actorLabel(actor),
              reason: input.stage === "Lost" ? input.lostReason : input.stageNote,
              lostReason: input.stage === "Lost" ? input.lostReason ?? null : input.stage === "Prospect" ? null : undefined,
            },
            t
          );
          if (!moved) throw new HttpError(409, "The lead was changed by someone else; reload and try again", "STAGE_CONFLICT");
          lead = moved;
        }
        return lead;
      });
      return toLeadDto(lead);
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "Another lead already has this website, phone or email", "DUPLICATE_LEAD");
      throw err;
    }
  }

  static async deleteLead(leadId: string, orgId: string, actor: Actor = {}): Promise<void> {
    const lead = await this.requireLead(leadId, orgId);
    if (lead.convertedClientId) {
      throw new HttpError(409, "A converted lead cannot be deleted; it is the history of a client", "LEAD_CONVERTED");
    }
    await LeadsRepository.delete(lead.leadId, orgId);
    await AuditLogsRepository.log({
      auditId: "",
      organizationId: orgId,
      userId: actor.userId,
      action: "lead.deleted",
      resource: `lead:${lead.leadId}`,
      metadataJson: JSON.stringify({ businessName: lead.businessName }),
    });
  }

  static async getNotes(leadId: string, orgId: string) {
    const lead = await this.requireLead(leadId, orgId);
    return LeadsRepository.getNotes(lead.leadId, orgId);
  }

  static async addNote(leadId: string, orgId: string, text: string, actor: Actor = {}) {
    const lead = await this.requireLead(leadId, orgId);
    return LeadsRepository.addNote({
      noteId: newId("note"),
      leadId: lead.leadId,
      organizationId: orgId,
      author: actor.name || actor.email || "Unknown",
      text,
    });
  }

  /** Runs the real website audit and stores its measurements. Never changes the stage. */
  /** Stored audits across the organization's leads, newest first. */
  static async listAudits(orgId: string) {
    const rows = await LeadsRepository.findRecentAudits(orgId, 50);
    return rows.map((a) => ({ ...toAuditDto(a), leadId: a.leadId, businessName: a.businessName, website: a.website ?? null }));
  }

  static async runLeadAudit(leadId: string, orgId: string) {
    const lead = await this.requireLead(leadId, orgId);

    const result = await runBackendWebsiteAudit({
      website: lead.website,
      rating: lead.rating,
      reviewCount: lead.reviewCount,
    });
    if (result.dataMode === "unreachable") {
      return { lead: toLeadDto(lead), audit: null, dataMode: result.dataMode, issues: result.issues };
    }
    if (result.dataMode === "no_website") {
      // Nothing was measured, so no audit row (no zero "scores"). Having no website is itself
      // the finding, and the qualification rule scores it as a strong opportunity.
      const updated = await LeadsRepository.update(lead.leadId, orgId, { opportunityScore: result.opportunityScore });
      return { lead: toLeadDto(updated), audit: null, dataMode: result.dataMode, issues: result.issues };
    }

    const audit = await LeadsRepository.saveAudit({
      auditId: newId("audit"),
      leadId: lead.leadId,
      organizationId: orgId,
      performanceScore: result.performanceScore,
      seoScore: result.seoScore,
      accessibilityScore: result.accessibilityScore,
      mobileScore: result.mobileScore,
      detectedTech: result.detectedTech,
      issuesJson: JSON.stringify(result.issues),
    });
    const updated = await LeadsRepository.update(lead.leadId, orgId, { opportunityScore: result.opportunityScore });
    return { lead: toLeadDto(updated), audit: toAuditDto(audit), dataMode: result.dataMode };
  }

  /**
   * Lead → client (+ optional project) in one transaction. Idempotent: a lead that already has a
   * client returns that client and creates nothing. Allowed only where the pipeline allows Won.
   */
  static async convertLeadToClient(leadId: string, orgId: string, input: ConvertLeadInput, actor: Actor = {}) {
    const db = await getDb();
    return db.tx(async (t) => {
      const lead = await LeadsRepository.findByIdForUpdate(leadId, orgId, t);
      if (!lead) throw new HttpError(404, "Lead not found", "NOT_FOUND");

      if (lead.convertedClientId) {
        const client = await ClientsRepository.findById(lead.convertedClientId, orgId, t);
        return { lead: toLeadDto(lead), client, project: null, alreadyConverted: true };
      }
      if (!canTransition(lead.stage, "Won")) {
        throw new HttpError(
          422,
          `A lead in ${lead.stage} cannot be converted yet; move it to Meeting or later first`,
          "INVALID_TRANSITION",
          { from: lead.stage, to: "Won", allowed: allowedNextStages(lead.stage) }
        );
      }

      const dealValue = input.dealValue ?? 0;
      const client = await ClientsRepository.create(
        {
          clientId: newId("cli"),
          organizationId: orgId,
          name: lead.businessName,
          domain: lead.website,
          type: lead.category || undefined,
          location: lead.city || lead.address || undefined,
          phone: lead.phone || undefined,
          email: lead.email,
          contactPerson: lead.contactName,
          status: "Onboarding",
          totalValue: dealValue,
          projectsCount: input.projectTitle ? 1 : 0,
        },
        t
      );

      let project = null;
      if (input.projectTitle) {
        project = await ProjectsRepository.create(
          {
            projectId: newId("prj"),
            organizationId: orgId,
            clientId: client.clientId,
            clientName: client.name,
            name: input.projectTitle,
            type: lead.category || "",
            status: "Active",
            budget: dealValue,
            amountPaid: 0,
            amountDue: dealValue,
            progress: 0,
          },
          t
        );
      }

      const won = await LeadsRepository.changeStage(
        lead.leadId,
        orgId,
        { from: lead.stage, to: "Won", changedBy: actorLabel(actor), reason: "converted to client", convertedClientId: client.clientId },
        t
      );
      if (!won) throw new HttpError(409, "The lead was changed by someone else; reload and try again", "STAGE_CONFLICT");

      await AuditLogsRepository.log(
        {
          auditId: "",
          organizationId: orgId,
          userId: actor.userId,
          action: "lead.converted",
          resource: `lead:${lead.leadId}`,
          metadataJson: JSON.stringify({ clientId: client.clientId, projectId: project?.projectId ?? null, dealValue }),
        },
        t
      );
      return { lead: toLeadDto(won), client, project, alreadyConverted: false };
    });
  }

  static async exportCsv(orgId: string): Promise<string> {
    const { leads } = await LeadsRepository.findByOrg(orgId, { limit: 10000 });
    const headers = [
      "Lead ID", "Business Name", "Contact Name", "Email", "Phone", "Website", "Category", "Address", "City",
      "Stage", "Lost Reason", "Opportunity Score", "Rating", "Review Count", "Source", "Created At",
    ];
    const rows = leads.map((l) => [
      l.leadId, l.businessName, l.contactName, l.email, l.phone, l.website, l.category, l.address, l.city,
      l.stage, l.lostReason, l.opportunityScore, l.rating, l.reviewCount, l.source, l.createdAt,
    ]);
    return toCsv(headers, rows);
  }

  /**
   * Imports a CSV. Each row is validated and deduplicated exactly like a manual create (against
   * existing leads and earlier rows of the same file). Nothing is invented for missing columns.
   */
  static async importCsv(orgId: string, csv: string, source: string | undefined, actor: Actor = {}) {
    const parsed = parseLeadImport(csv);
    if (parsed.fatalError) throw new HttpError(422, parsed.fatalError, "IMPORT_UNREADABLE");

    const created: LeadDto[] = [];
    const duplicates: Array<{ row: number; businessName: string; duplicateOf?: string; reason?: string }> = [];
    const invalid: Array<{ row: number; error: string }> = [];

    for (const { rowNumber, values } of parsed.rows) {
      const contactName = values.contactName ?? ([values.firstName, values.lastName].filter(Boolean).join(" ") || undefined);
      const businessName = values.businessName ?? contactName;
      if (!businessName) {
        invalid.push({ row: rowNumber, error: "Missing company or name" });
        continue;
      }
      const email = values.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) ? values.email : undefined;
      if (values.email && !email) {
        invalid.push({ row: rowNumber, error: `Invalid email "${csvCell(values.email)}"` });
        continue;
      }
      try {
        const lead = await this.createLead(
          {
            businessName: businessName.slice(0, 200),
            contactName: contactName?.slice(0, 120),
            email,
            phone: values.phone?.slice(0, 40),
            website: values.website?.slice(0, 500),
            address: values.address?.slice(0, 300),
            city: values.city?.slice(0, 100),
            category: values.category?.slice(0, 100),
            source: (values.source ?? source ?? "CSV Import").slice(0, 100),
          } as CreateLeadInput,
          orgId,
          actor
        );
        created.push(lead);
      } catch (err) {
        if (err instanceof HttpError && err.code === "DUPLICATE_LEAD") {
          duplicates.push({
            row: rowNumber,
            businessName,
            duplicateOf: err.details?.duplicateOf as string | undefined,
            reason: err.details?.reason as string | undefined,
          });
        } else {
          throw err;
        }
      }
    }

    return {
      created: created.length,
      duplicates,
      invalid,
      truncated: parsed.truncated,
      mappedHeaders: parsed.mappedHeaders,
      unmappedHeaders: parsed.unmappedHeaders,
      leads: created,
    };
  }
}
