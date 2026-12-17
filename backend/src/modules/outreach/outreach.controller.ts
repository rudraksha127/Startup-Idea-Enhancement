import { Request, Response } from "express";
import { OutreachService, type Actor, type MessageStatus } from "./outreach.service.js";
import { resolveOrgId, extractId } from "../../common/resolve-org.js";

const actor = (req: Request): Actor => ({ userId: req.user?.userId ?? "", role: req.user?.role });

const step = (to: MessageStatus) => async (req: Request, res: Response) => {
  const orgId = await resolveOrgId(req);
  const message = await OutreachService.transition(extractId(req.params.id), orgId, to, actor(req), req.body);
  return res.status(200).json({ success: true, data: message });
};

export class OutreachController {
  static listMessages = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const leadId = typeof req.query.leadId === "string" ? req.query.leadId : undefined;
    return res.status(200).json({ success: true, ...(await OutreachService.listMessages(orgId, { status, leadId })) });
  };

  static createDraft = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(201).json({ success: true, data: await OutreachService.createDraft(orgId, req.body, actor(req)) });
  };

  static getMessage = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, data: await OutreachService.getMessage(extractId(req.params.id), orgId) });
  };

  static editMessage = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, data: await OutreachService.editMessage(extractId(req.params.id), orgId, req.body) });
  };

  static deleteMessage = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    await OutreachService.deleteMessage(extractId(req.params.id), orgId);
    return res.status(200).json({ success: true });
  };

  static submit = step("Pending_Approval");
  static approve = step("Approved");
  static reject = step("Rejected");
  static backToDraft = step("Draft");
  static markSent = step("Sent");

  static bulkApprove = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const limit = typeof req.body?.limit === "number" ? req.body.limit : 100;
    return res.status(200).json({ success: true, data: await OutreachService.bulkApprovePending(orgId, actor(req), limit) });
  };

  static logReply = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, data: await OutreachService.logReply(extractId(req.params.id), orgId, req.body, actor(req)) });
  };

  static listReplies = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, data: await OutreachService.listReplies(orgId) });
  };

  static listSuppressions = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    return res.status(200).json({ success: true, data: await OutreachService.listSuppressions(orgId) });
  };

  static addSuppression = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    const result = await OutreachService.addSuppression(orgId, req.body, actor(req));
    return res.status(result.added ? 201 : 200).json({ success: true, data: result });
  };

  static removeSuppression = async (req: Request, res: Response) => {
    const orgId = await resolveOrgId(req);
    await OutreachService.removeSuppression(extractId(req.params.id), orgId, actor(req));
    return res.status(200).json({ success: true });
  };

  /** There is no send path. Sending happens outside AgencyOS, then the message is marked sent. */
  static send = async (_req: Request, res: Response) =>
    res.status(501).json({
      error: "AgencyOS does not send messages. Send it from your own email or WhatsApp, then mark it as sent.",
      code: "SENDING_NOT_AVAILABLE",
    });
}
