import { Router } from "express";
import { LeadsController } from "./leads.controller.js";
import { validateBody } from "../../common/validate.middleware.js";
import { asyncHandler } from "../../common/async-handler.js";
import { requireAuth } from "../../middleware/auth.js";
import { agentRunRateLimit } from "../../middleware/rate-limit.js";
import {
  addNoteSchema,
  convertLeadSchema,
  createLeadSchema,
  importLeadsSchema,
  updateLeadSchema,
} from "../../validators/lead.validator.js";

export const leadsRouter = Router();

leadsRouter.use(requireAuth);

leadsRouter.get("/", asyncHandler(LeadsController.getLeads));
leadsRouter.post("/", validateBody(createLeadSchema), asyncHandler(LeadsController.createLead));
// Static paths before /:leadId.
leadsRouter.get("/export", asyncHandler(LeadsController.exportCsv));
leadsRouter.post("/import", validateBody(importLeadsSchema), asyncHandler(LeadsController.importCsv));
leadsRouter.get("/audits", asyncHandler(LeadsController.listAudits));
leadsRouter.get("/:leadId", asyncHandler(LeadsController.getLeadById));
leadsRouter.patch("/:leadId", validateBody(updateLeadSchema), asyncHandler(LeadsController.updateLead));
leadsRouter.delete("/:leadId", asyncHandler(LeadsController.deleteLead));
leadsRouter.get("/:leadId/notes", asyncHandler(LeadsController.getNotes));
leadsRouter.post("/:leadId/notes", validateBody(addNoteSchema), asyncHandler(LeadsController.addNote));
leadsRouter.post("/:leadId/audit", asyncHandler(LeadsController.runLeadAudit));
leadsRouter.get("/:leadId/contacts", asyncHandler(LeadsController.getContacts));
leadsRouter.post("/:leadId/contacts/find", agentRunRateLimit, asyncHandler(LeadsController.findContacts));
leadsRouter.post("/:leadId/convert", validateBody(convertLeadSchema), asyncHandler(LeadsController.convertLeadToClient));
