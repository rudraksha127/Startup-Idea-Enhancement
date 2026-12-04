import { Request, Response } from "express";
import { TemplatesService } from "./templates.service.js";
import { resolveOrgId, extractId } from "../../common/resolve-org.js";

export class TemplatesController {
  static listTemplates = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    return res.status(200).json({ success: true, templates: await TemplatesService.listTemplates(orgId, category) });
  };

  static getTemplateById = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const template = await TemplatesService.getTemplateById(extractId(req.params.id), orgId);
    if (!template) return res.status(404).json({ error: "Package not found", code: "TEMPLATE_NOT_FOUND" });
    return res.status(200).json({ success: true, template });
  };

  static createTemplate = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(201).json({ success: true, template: await TemplatesService.createTemplate(orgId, req.body) });
  };

  static updateTemplate = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, template: await TemplatesService.updateTemplate(extractId(req.params.id), orgId, req.body) });
  };

  static deleteTemplate = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    await TemplatesService.deleteTemplate(extractId(req.params.id), orgId);
    return res.status(200).json({ success: true });
  };

  static applyTemplate = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await TemplatesService.applyTemplate(extractId(req.params.id), orgId, req.body);
    return res.status(201).json({ success: true, ...result });
  };
}
