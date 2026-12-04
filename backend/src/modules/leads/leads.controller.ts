import { Request, Response } from "express";
import { ContactsService } from "../contacts/contacts.service.js";
import { LeadsService, type Actor } from "./leads.service.js";
import { resolveOrgId, extractId } from "../../common/resolve-org.js";

const actorOf = (req: Request): Actor => ({ userId: req.user?.userId, name: req.user?.name, email: req.user?.email });
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export class LeadsController {
  static getLeads = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await LeadsService.getLeads({
      orgId,
      search: str(req.query.search),
      stage: str(req.query.stage),
      category: str(req.query.category),
      newToday: str(req.query.new) === "today",
      page: parseInt(str(req.query.page) || "1", 10) || 1,
      limit: parseInt(str(req.query.limit) || "10", 10) || 10,
    });
    return res.status(200).json(result);
  };

  static getLeadById = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const lead = await LeadsService.getLeadDetail(extractId(req.params.leadId), orgId);
    return res.status(200).json({ lead });
  };

  static createLead = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const lead = await LeadsService.createLead(req.body, orgId, actorOf(req));
    return res.status(201).json({ success: true, lead });
  };

  static updateLead = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const lead = await LeadsService.updateLead(extractId(req.params.leadId), orgId, req.body, actorOf(req));
    return res.status(200).json({ success: true, lead });
  };

  static deleteLead = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    await LeadsService.deleteLead(extractId(req.params.leadId), orgId, actorOf(req));
    return res.status(200).json({ success: true });
  };

  static getNotes = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const notes = await LeadsService.getNotes(extractId(req.params.leadId), orgId);
    return res.status(200).json({ notes });
  };

  static addNote = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const note = await LeadsService.addNote(extractId(req.params.leadId), orgId, req.body.text, actorOf(req));
    return res.status(201).json({ success: true, note });
  };

  static listAudits = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ audits: await LeadsService.listAudits(orgId) });
  };

  static runLeadAudit = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await LeadsService.runLeadAudit(extractId(req.params.leadId), orgId);
    return res.status(200).json({ success: result.dataMode !== "unreachable", ...result });
  };

  /** Contacts stored for the lead, with where each came from. */
  static getContacts = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, ...(await ContactsService.list(extractId(req.params.leadId), orgId)) });
  };

  /** Reads the lead's own website for published contacts (D-contacts). Contacts nobody. */
  static findContacts = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, ...(await ContactsService.enrichLead(extractId(req.params.leadId), orgId)) });
  };

  static convertLeadToClient = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await LeadsService.convertLeadToClient(extractId(req.params.leadId), orgId, req.body, actorOf(req));
    return res.status(result.alreadyConverted ? 200 : 201).json({ success: true, ...result });
  };

  static exportCsv = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const csv = await LeadsService.exportCsv(orgId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="leads-${date}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(csv);
  };

  static importCsv = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await LeadsService.importCsv(orgId, req.body.csv, req.body.source, actorOf(req));
    return res.status(200).json({ success: true, ...result });
  };
}
