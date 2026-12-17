import { Request, Response } from "express";
import { DiscoveryService } from "./discovery.service.js";
import { ExploreService } from "./explore.service.js";
import { AutonomousCampaignService } from "./autonomous-campaign.service.js";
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

  /** Interactive GeoProspecting discovery across Hybrid, OpenStreetMap, or Google Places. */
  static explore = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await ExploreService.explore(orgId, req.body);
    return res.status(200).json({ success: true, ...result });
  };

  /** Live SSRF-safe website audit + contact extraction preview for a discovered business URL. */
  static enrichPreview = async (req: Request, res: Response) => {
    await resolveOrgId(req);
    const result = await ExploreService.enrichPreview(req.body);
    return res.status(200).json({ success: true, ...result });
  };

  /** Save multiple discovered prospects into the CRM with deduplication. */
  static saveBulk = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await ExploreService.saveBulk(orgId, req.body, {
      userId: req.user?.userId,
      name: req.user?.name,
      email: req.user?.email,
    });
    return res.status(200).json({ success: true, ...result });
  };

  /** Category-wise business directory counts, leads, and matched service packages. */
  static directory = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const result = await ExploreService.getDirectory(orgId, category);
    return res.status(200).json({ success: true, ...result });
  };

  /** Runs an autonomous SMB discovery + chain exclusion + audit/contact enrichment + outreach prep campaign. */
  static runAutonomousCampaign = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await AutonomousCampaignService.runCampaign(orgId, req.body, {
      userId: req.user?.userId,
      role: req.user?.role,
    });
    return res.status(200).json({ success: true, ...result });
  };

  /** Computes daily pipeline progress toward the configured closing target (e.g. 10-15 closings/day). */
  static dailyTarget = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const rawTarget = Number(req.query.target ?? 15);
    const target = Number.isFinite(rawTarget) ? rawTarget : 15;
    const result = await AutonomousCampaignService.getDailyTargetStatus(orgId, target);
    return res.status(200).json({ success: true, ...result });
  };
}
