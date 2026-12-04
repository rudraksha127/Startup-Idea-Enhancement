import { z } from "zod";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { HttpError } from "../../common/http-error.js";
import { complianceFacts } from "../../common/compliance.js";
import { IntegrationsService } from "../integrations/integrations.service.js";

export const updateSettingsSchema = z
  .object({ organizationName: z.string().trim().min(1, "Organization name is required").max(120) })
  .strip();

export class SettingsService {
  /** The organization as stored, plus real compliance and integration status. No defaults are invented. */
  static async getSettings(orgId: string) {
    const org = await OrganizationsRepository.findById(orgId);
    if (!org) throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
    const integrations = await IntegrationsService.listIntegrations();
    return {
      organization: {
        id: org.orgId,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        credits: org.credits,
        createdAt: org.createdAt,
      },
      compliance: complianceFacts(),
      integrations: integrations.map(({ id, provider, status, message }) => ({ id, provider, status, message })),
    };
  }

  static async updateSettings(data: unknown, orgId: string) {
    const input = updateSettingsSchema.parse(data ?? {});
    await OrganizationsRepository.update(orgId, { name: input.organizationName });
    return this.getSettings(orgId);
  }
}
