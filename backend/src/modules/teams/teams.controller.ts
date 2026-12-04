import { Request, Response } from "express";
import { z } from "zod";
import { TeamsService } from "./teams.service.js";
import { resolveOrgId, extractId } from "../../common/resolve-org.js";

const VALID_ROLES = ["Founder", "Admin", "Operator", "Developer"] as const;

const inviteSchema = z
  .object({
    email: z.string().trim().email("A valid email is required").max(254),
    name: z.string().trim().min(1, "Name is required").max(120),
    role: z.enum(VALID_ROLES).default("Operator"),
  })
  .strip();
const roleSchema = z.object({ role: z.enum(VALID_ROLES) }).strip();
export const acceptInviteSchema = z
  .object({
    token: z.string().trim().min(20).max(200),
    password: z.string().min(8, "Password must be at least 8 characters").max(200),
  })
  .strip();

export class TeamsController {
  static listMembers = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const members = await TeamsService.listMembers(orgId);
    return res.status(200).json({ success: true, data: members });
  };

  /** Returns the one-time token once; the frontend turns it into a link the admin shares. */
  static inviteMember = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const input = inviteSchema.parse(req.body ?? {});
    const member = await TeamsService.inviteMember(orgId, input, req.user?.role);
    return res.status(201).json({ success: true, data: member });
  };

  static renewInvite = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const member = await TeamsService.renewInvite(extractId(req.params.id), orgId);
    return res.status(200).json({ success: true, data: member });
  };

  static updateRole = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const { role } = roleSchema.parse(req.body ?? {});
    const member = await TeamsService.updateMemberRole(extractId(req.params.id), orgId, role, req.user?.role);
    return res.status(200).json({ success: true, data: member });
  };

  static removeMember = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await TeamsService.removeMember(extractId(req.params.id), orgId, req.user?.role);
    return res.status(200).json({ success: true, data: result });
  };

  static describeInvite = async (req: Request, res: Response) => {
    const token = String(req.params.token ?? "");
    const invite = await TeamsService.describeInvite(token);
    return res.status(200).json({ success: true, data: invite });
  };

  static acceptInvite = async (req: Request, res: Response) => {
    const { token, password } = acceptInviteSchema.parse(req.body ?? {});
    const result = await TeamsService.acceptInvite(token, password);
    return res.status(200).json({ success: true, data: result });
  };
}
