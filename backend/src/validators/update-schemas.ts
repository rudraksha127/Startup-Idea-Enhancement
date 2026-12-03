import { z } from "zod";

/**
 * Allow-lists for PATCH bodies (SECURITY_ASSESSMENT S6). Unknown keys are stripped, so a
 * request can never set identity, tenant, derived or financial-ledger fields such as
 * `organizationId`, `clientId`, `totalValue`, `sentCount` or `dryRunMode`.
 */
const optionalText = (max = 200) => z.string().trim().max(max).optional();

export const ClientUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    domain: optionalText(253),
    type: optionalText(100),
    location: optionalText(200),
    phone: optionalText(40),
    email: z.string().trim().email().max(254).optional(),
    contactPerson: optionalText(120),
    status: z.enum(["Active", "Onboarding", "Completed", "Archived"]).optional(),
  })
  .strip();

export const ProjectUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    subtitle: optionalText(300),
    type: optionalText(100),
    status: z.enum(["Active", "Completed", "On Hold", "Cancelled"]).optional(),
    budget: z.number().nonnegative().max(1e10).optional(),
    progress: z.number().min(0).max(100).optional(),
    deadline: z.string().datetime({ offset: true }).or(z.string().date()).optional(),
  })
  .strip();

export const CampaignUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    service: optionalText(200),
    channel: z.enum(["Email", "WhatsApp", "Multi-channel"]).optional(),
    audience: optionalText(500),
    status: z.enum(["Draft", "Pending_Approval", "Active", "Paused", "Completed"]).optional(),
    templateSubject: optionalText(300),
  })
  .strip();

export type ClientUpdate = z.infer<typeof ClientUpdateSchema>;
export type ProjectUpdate = z.infer<typeof ProjectUpdateSchema>;
export type CampaignUpdate = z.infer<typeof CampaignUpdateSchema>;
