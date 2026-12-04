import { Request, Response } from "express";
import { DiscoveryService } from "./discovery.service.js";
import { resolveOrgId, extractId } from "../../common/resolve-org.js";

export class DiscoveryController {
  static listSearches = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json(await DiscoveryService.listSearches(orgId));
  };

  static addSearch = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const search = await DiscoveryService.addSearch(orgId, req.body, req.user?.userId);
    return res.status(201).json({ success: true, search });
  };

  static updateSearch = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const search = await DiscoveryService.updateSearch(orgId, extractId(req.params.id), req.body);
    return res.status(200).json({ success: true, search });
  };

  static deleteSearch = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    await DiscoveryService.deleteSearch(orgId, extractId(req.params.id));
    return res.status(200).json({ success: true });
  };

  static updateSettings = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, ...(await DiscoveryService.updateSettings(orgId, req.body)) });
  };

  static listRuns = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ runs: await DiscoveryService.listRuns(orgId) });
  };

  /** "Run now": today's due searches, in the same daily slots the scheduler uses. */
  static runNow = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await DiscoveryService.runOrg(orgId, "manual", req.user?.userId);
    return res.status(200).json({ success: true, ...result });
  };
}
