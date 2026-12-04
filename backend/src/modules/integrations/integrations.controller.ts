import { Request, Response } from "express";
import { z } from "zod";
import { IntegrationsService } from "./integrations.service.js";
import { HttpError } from "../../common/http-error.js";

const testSchema = z.object({ provider: z.string().trim().min(1).max(40) }).strip();

export class IntegrationsController {
  static getIntegrations = async (_req: Request, res: Response) => {
    const integrations = await IntegrationsService.listIntegrations();
    return res.status(200).json({ success: true, integrations });
  };

  /** Tests a provider with the server's own configured credential. Keys are never accepted from the client. */
  static testIntegration = async (req: Request, res: Response) => {
    const { provider } = testSchema.parse(req.body ?? {});
    const result = await IntegrationsService.testProvider(provider);
    return res.status(200).json({ success: true, result });
  };

  static getDiagnostics = async (_req: Request, res: Response) => {
    const diagnostics = await IntegrationsService.getDiagnostics();
    return res.status(200).json({ success: true, data: diagnostics });
  };

  static testWebhook = async () => {
    throw new HttpError(
      501,
      "Sending test webhooks is not available. Use the provider's own test tool (Stripe CLI, n8n test run).",
      "NOT_AVAILABLE"
    );
  };
}
