import { z } from "zod";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { LeadsRepository } from "../../repositories/leads.repository.js";
import { AuditLogsRepository } from "../../repositories/audit-logs.repository.js";
import { OSM_ATTRIBUTION } from "../../integrations/overpass.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { HttpError } from "../../common/http-error.js";
import { LeadsService } from "../leads/leads.service.js";
import { runBackendWebsiteAudit } from "../leads/website-audit-engine.js";
import { ContactsService } from "../contacts/contacts.service.js";
import { OutreachService } from "../outreach/outreach.service.js";
import { ExploreService, type ExploredBusiness } from "./explore.service.js";
import { istDate, istDayStart } from "./time.js";

const ACTIVE_CLOSING_STAGES = ["Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation"] as const;

export const autonomousCampaignSchema = z
  .object({
    cities: z.array(z.string().trim().min(2).max(80)).min(1, "Enter at least one city").max(6).default(["Indore"]),
    categories: z
      .array(z.string().trim().min(1).max(80))
      .min(1)
      .max(9)
      .default(["food", "healthcare", "gyms", "beauty", "real-estate"]),
    source: z.enum(["hybrid", "osm", "google"]).default("hybrid"),
    excludeChains: z.boolean().default(true),
    excludedBrands: z.array(z.string().trim().min(2).max(80)).max(50).optional(),
    limitPerCity: z.coerce.number().int().min(10).max(100).default(80),
    maxLeadsToSave: z.coerce.number().int().min(1).max(120).default(60),
    autoEnrichWebsites: z.boolean().default(true),
    maxWebsitesToEnrich: z.coerce.number().int().min(0).max(15).default(8),
    autoQueueOutreach: z.boolean().default(true),
    targetClosingsPerDay: z.coerce.number().int().min(1).max(50).default(15),
  })
  .strip();

export interface DailyTargetStatus {
  runDate: string;
  targetClosingsPerDay: number;
  assumptionsNote: string;
  benchmarks: {
    discoveredSmbsDaily: number;
    contactableSmbsDaily: number;
    outreachDaily: number;
    activeDealsNeeded: number;
  };
  actualToday: {
    discoveredToday: number;
    contactableToday: number;
    withEmailToday: number;
    outreachQueuedToday: number;
    outreachPendingApproval: number;
    outreachApprovedToday: number;
    outreachSentToday: number;
    positiveRepliesToday: number;
    activeClosingDeals: number;
    wonToday: number;
  };
  pacingPct: number;
  nextActions: string[];
}

function buildTailoredColdPitch(params: {
  businessName: string;
  city: string;
  category: string;
  website?: string | null;
  auditScore?: number | null;
  topService?: string;
}): { subject: string; emailBody: string; whatsappBody: string } {
  const pkg = params.topService || "Website & Lead Automation";
  const gapLine = !params.website
    ? `I noticed ${params.businessName} does not have an official website listed yet — which means local customers searching in ${params.city} have no direct booking or enquiry page.`
    : typeof params.auditScore === "number" && params.auditScore < 75
      ? `I checked ${params.businessName}'s site (${params.website}) and spotted quick mobile/SEO improvements (scored ${params.auditScore}/100 in our technical check) that are likely costing direct enquiries.`
      : `I checked ${params.businessName}'s presence in ${params.city} (${params.website}) and see an easy way to convert more local visitors into booked customers via ${pkg}.`;

  return {
    subject: `Quick growth idea for ${params.businessName} (${params.city})`,
    emailBody: [
      `Hi ${params.businessName} team,`,
      "",
      gapLine,
      "",
      `We help local ${params.category} businesses in ${params.city} launch fast, mobile-first conversion sites with instant WhatsApp lead capture (${pkg}).`,
      "",
      "Would a quick 10-minute walkthrough of a tailored mockup for your business be helpful this week?",
      "",
      "Best regards,",
      "AgencyOS Growth Team",
      "",
      'If you would prefer not to hear from us, reply "STOP" and we will remove your address immediately.',
    ].join("\n"),
    whatsappBody: `Hi ${params.businessName} team! ${gapLine} Can I share a quick 2-minute conversion idea for ${params.category} in ${params.city}? Reply STOP if not interested.`,
  };
}

export class AutonomousCampaignService {
  static async getDailyTargetStatus(orgId: string, targetClosingsPerDay = 15): Promise<DailyTargetStatus> {
    const db = await getDb();
    const target = Math.min(Math.max(Math.round(targetClosingsPerDay), 1), 50);
    const runDate = istDate(new Date());
    const dayStart = istDayStart(runDate).toISOString();

    const [leadStats, activeStats, wonStats, msgStats, replyStats] = await Promise.all([
      db.query<{ total: number; contactable: number; with_email: number }>(
        `select count(*)::int as total,
                count(*) filter (where coalesce(trim(email), '') <> '' or coalesce(trim(phone), '') <> '')::int as contactable,
                count(*) filter (where coalesce(trim(email), '') <> '')::int as with_email
           from public.leads
          where organization_id = $1 and created_at >= $2::timestamptz`,
        [orgId, dayStart]
      ),
      db.query<{ n: number }>(
        `select count(*)::int as n from public.leads where organization_id = $1 and stage = any($2::text[])`,
        [orgId, [...ACTIVE_CLOSING_STAGES]]
      ),
      db.query<{ n: number }>(
        `select count(distinct lead_id)::int as n
           from public.lead_stage_events
          where organization_id = $1 and to_stage = 'Won' and created_at >= $2::timestamptz`,
        [orgId, dayStart]
      ),
      db.query<{ total_today: number; pending_approval: number; approved_today: number; sent_today: number }>(
        `select count(*) filter (where created_at >= $2::timestamptz)::int as total_today,
                count(*) filter (where status = 'Pending_Approval')::int as pending_approval,
                count(*) filter (where approved_at >= $2::timestamptz)::int as approved_today,
                count(*) filter (where sent_at >= $2::timestamptz)::int as sent_today
           from public.outreach_messages
          where organization_id = $1`,
        [orgId, dayStart]
      ),
      db.query<{ positive_today: number }>(
        `select count(*)::int as positive_today
           from public.replies
          where organization_id = $1 and intent in ('POSITIVE_LEAD', 'INFORMATION_REQUEST') and received_at >= $2::timestamptz`,
        [orgId, dayStart]
      ),
    ]);

    const l = leadStats.rows[0] ?? { total: 0, contactable: 0, with_email: 0 };
    const m = msgStats.rows[0] ?? { total_today: 0, pending_approval: 0, approved_today: 0, sent_today: 0 };
    const activeClosingDeals = activeStats.rows[0]?.n ?? 0;
    const wonToday = wonStats.rows[0]?.n ?? 0;
    const positiveRepliesToday = replyStats.rows[0]?.positive_today ?? 0;

    // Bottom-up planning ratios: 25% proposal-to-win, 20% outreach-to-active deal, 50% SMB contact rate.
    const activeDealsNeeded = target * 4;
    const outreachDaily = activeDealsNeeded * 5;
    const contactableSmbsDaily = outreachDaily;
    const discoveredSmbsDaily = Math.ceil(contactableSmbsDaily * 1.5);

    const pacingPct = Math.min(100, Math.round((wonToday / target) * 100));
    const nextActions: string[] = [];
    if (l.contactable < contactableSmbsDaily) {
      nextActions.push(
        `Add ${contactableSmbsDaily - l.contactable} more contactable SMBs today via multi-city Autonomous Hunt (excludes corporate chains like Cashify).`
      );
    }
    if (m.pending_approval > 0) {
      nextActions.push(`Review and approve ${m.pending_approval} queued outreach message(s) in Outreach.`);
    }
    if (positiveRepliesToday > 0) {
      nextActions.push(`Follow up on ${positiveRepliesToday} positive reply/enquiry today to close deals.`);
    }
    if (activeClosingDeals > 0 && wonToday < target) {
      nextActions.push(`Work ${activeClosingDeals} active pipeline deal(s) toward Won (${wonToday}/${target} closed today).`);
    }
    if (nextActions.length === 0) {
      nextActions.push("Daily SMB pipeline target is populated; continue approving outreach and advancing interested replies.");
    }

    return {
      runDate,
      targetClosingsPerDay: target,
      assumptionsNote:
        "Planning funnel ratios (25% deal win rate, 20% outreach-to-opportunity) show the SMB volume needed to pace toward your closing goal; actual closings depend on calls and offer fit.",
      benchmarks: {
        discoveredSmbsDaily,
        contactableSmbsDaily,
        outreachDaily,
        activeDealsNeeded,
      },
      actualToday: {
        discoveredToday: l.total,
        contactableToday: l.contactable,
        withEmailToday: l.with_email,
        outreachQueuedToday: m.total_today,
        outreachPendingApproval: m.pending_approval,
        outreachApprovedToday: m.approved_today,
        outreachSentToday: m.sent_today,
        positiveRepliesToday,
        activeClosingDeals,
        wonToday,
      },
      pacingPct,
      nextActions,
    };
  }

  static async runCampaign(orgId: string, body: unknown, actor: { userId?: string; role?: string }) {
    const input = autonomousCampaignSchema.parse(body ?? {});
    const db = await getDb();
    const campaignDeadline = Date.now() + 45_000;

    let rawDiscovered = 0;
    let excludedChainsSkipped = 0;
    const chainSampleSet = new Set<string>();
    const candidatePool: ExploredBusiness[] = [];
    const seenKeys = new Set<string>();
    const cityErrors: Array<{ city: string; error: string }> = [];

    const exploreWithBudget = async (city: string) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          ExploreService.explore(orgId, {
            city,
            categories: input.categories,
            limit: input.limitPerCity,
            source: input.source,
            excludeChains: input.excludeChains,
            excludedBrands: input.excludedBrands,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`City discovery timed out for ${city}`)), 18_000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const cityResults = await Promise.allSettled(input.cities.map((city) => exploreWithBudget(city)));
    input.cities.forEach((city, idx) => {
      const settled = cityResults[idx];
      if (!settled || settled.status === "rejected") {
        const reason = settled?.status === "rejected" ? settled.reason : new Error("City lookup failed");
        cityErrors.push({ city, error: reason instanceof Error ? reason.message : "City lookup failed" });
        return;
      }
      const res = settled.value;
      rawDiscovered += res.places.length + (res.excludedChainsCount ?? 0);
      excludedChainsSkipped += res.excludedChainsCount ?? 0;
      for (const s of res.excludedChainSample ?? []) chainSampleSet.add(s);
      for (const place of res.places) {
        const dedupe = `${place.name.toLowerCase().replace(/[^a-z0-9]/g, "")}:${place.city.toLowerCase()}`;
        if (seenKeys.has(dedupe)) continue;
        seenKeys.add(dedupe);
        candidatePool.push(place);
      }
    });

    // Prioritize independent SMBs with highest conversion readiness (contactable + gap).
    candidatePool.sort((a, b) => b.icp.conversionFitScore - a.icp.conversionFitScore);

    let leadsSaved = 0;
    let duplicatesSkipped = 0;
    let errors = 0;
    const savedLeadEntries: Array<{ leadId: string; biz: ExploredBusiness }> = [];

    for (const biz of candidatePool) {
      if (biz.alreadyLead && biz.leadId) {
        duplicatesSkipped++;
        continue;
      }
      if (leadsSaved >= input.maxLeadsToSave) break;
      try {
        const created = await LeadsService.createLead(
          biz.source === "Google Places"
            ? {
                businessName: biz.name,
                category: biz.categoryLabel,
                city: biz.city,
                googlePlaceId: biz.googlePlaceId ?? biz.id,
                source: "Google Places",
                sourceAttribution: "Autonomous SMB Campaign (Google Maps)",
              }
            : {
                businessName: biz.name,
                category: biz.categoryLabel,
                city: biz.city,
                address: biz.address ?? undefined,
                phone: biz.phone ?? undefined,
                email: biz.email ?? undefined,
                website: biz.website ?? undefined,
                osmId: biz.osmId ?? (biz.id.includes("/") ? biz.id : undefined),
                source: "OpenStreetMap",
                sourceAttribution: OSM_ATTRIBUTION,
              },
          orgId,
          { userId: actor.userId }
        );
        await LeadsRepository.update(created.leadId, orgId, { opportunityScore: biz.icp.conversionFitScore });
        leadsSaved++;
        savedLeadEntries.push({ leadId: created.leadId, biz });
      } catch (err) {
        if (err instanceof HttpError && err.code === "DUPLICATE_LEAD") duplicatesSkipped++;
        else errors++;
      }
    }

    // Live website audits & email/phone/WhatsApp extraction on saved website leads.
    let websitesAudited = 0;
    let contactsExtracted = 0;
    const auditedScores = new Map<string, number>();

    if (input.autoEnrichWebsites && input.maxWebsitesToEnrich > 0 && Date.now() < campaignDeadline) {
      const websiteTargets = savedLeadEntries.filter((e) => Boolean(e.biz.website)).slice(0, input.maxWebsitesToEnrich);
      const enrichOneSite = async (entry: { leadId: string; biz: ExploredBusiness }) => {
        if (Date.now() >= campaignDeadline) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            (async () => {
              const audit = await runBackendWebsiteAudit({ website: entry.biz.website! });
              if (audit.dataMode === "live_html") {
                await LeadsRepository.saveAudit({
                  auditId: newId("audit"),
                  leadId: entry.leadId,
                  organizationId: orgId,
                  performanceScore: audit.performanceScore,
                  seoScore: audit.seoScore,
                  accessibilityScore: audit.accessibilityScore,
                  mobileScore: audit.mobileScore,
                  detectedTech: audit.detectedTech,
                  issuesJson: JSON.stringify(audit.issues),
                });
                websitesAudited++;
                auditedScores.set(entry.leadId, audit.overallScore);
                const enriched = await ContactsService.enrichLead(entry.leadId, orgId, { website: entry.biz.website! }).catch(() => null);
                if (enriched) contactsExtracted += enriched.added;
              }
            })(),
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, 9_000);
            }),
          ]);
        } catch {
          // Non-fatal per site
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      const concurrency = 3;
      for (let i = 0; i < websiteTargets.length; i += concurrency) {
        if (Date.now() >= campaignDeadline) break;
        await Promise.allSettled(websiteTargets.slice(i, i + concurrency).map((entry) => enrichOneSite(entry)));
      }
    }

    // Auto-queue personalized Cold Email or WhatsApp outreach drafts (Pending_Approval, suppression checked).
    let outreachQueued = 0;
    let outreachSkippedOptOut = 0;
    let noContactCount = 0;

    if (input.autoQueueOutreach && actor.userId) {
      for (const entry of savedLeadEntries) {
        const freshLead = await LeadsRepository.findById(entry.leadId, orgId, db);
        if (!freshLead) continue;
        const email = freshLead.email?.trim();
        const phone = freshLead.phone?.trim();
        if (!email && !phone) {
          noContactCount++;
          continue;
        }
        const existingMsg = await db.query<{ n: number }>(
          "select 1 as n from public.outreach_messages where organization_id = $1 and lead_id = $2 limit 1",
          [orgId, freshLead.leadId]
        );
        if (existingMsg.rows[0]) continue;

        const pitch = buildTailoredColdPitch({
          businessName: freshLead.businessName,
          city: freshLead.city ?? entry.biz.city,
          category: freshLead.category || entry.biz.categoryLabel,
          website: freshLead.website,
          auditScore: auditedScores.get(freshLead.leadId) ?? null,
          topService: entry.biz.serviceRecommendations[0]?.name,
        });

        try {
          const draft = await OutreachService.createDraft(
            orgId,
            email
              ? { leadId: freshLead.leadId, channel: "Email", subject: pitch.subject, body: pitch.emailBody }
              : { leadId: freshLead.leadId, channel: "WhatsApp", body: pitch.whatsappBody },
            { userId: actor.userId, role: actor.role }
          );
          await OutreachService.transition(draft.id, orgId, "Pending_Approval", { userId: actor.userId, role: actor.role });
          outreachQueued++;
        } catch (err) {
          if (err instanceof HttpError && err.code === "SUPPRESSED") outreachSkippedOptOut++;
        }
      }
    }

    await AuditLogsRepository.log({
      auditId: "",
      organizationId: orgId,
      userId: actor.userId,
      action: "discovery.autonomous_campaign",
      resource: `org:${orgId}`,
      metadataJson: JSON.stringify({
        cities: input.cities,
        categories: input.categories,
        leadsSaved,
        excludedChainsSkipped,
        outreachQueued,
      }),
    });

    const targetStatus = await this.getDailyTargetStatus(orgId, input.targetClosingsPerDay);

    return {
      citiesProcessed: input.cities,
      categoriesProcessed: input.categories,
      rawDiscovered,
      excludedChainsSkipped,
      excludedChainSample: Array.from(chainSampleSet).slice(0, 8),
      leadsSaved,
      duplicatesSkipped,
      errors,
      websitesAudited,
      contactsExtracted,
      outreachQueued,
      outreachSkippedOptOut,
      noContactCount,
      cityErrors,
      targetStatus,
    };
  }
}
