import { Request, Response } from "express";
import { MapsService } from "./maps.service.js";
import { resolveOrgId } from "../../common/resolve-org.js";

export class MapsController {
  static getStatus = async (_req: Request, res: Response) => {
    return res.status(200).json({ success: true, ...MapsService.getStatus() });
  };

  static searchPlaces = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await MapsService.searchPlaces(orgId, req.body);
    return res.status(200).json({ success: true, ...result });
  };
}
