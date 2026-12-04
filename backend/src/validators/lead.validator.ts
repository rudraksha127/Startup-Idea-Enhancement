import { z } from "zod";
import { STAGES } from "../modules/leads/stages.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/**
 * A new lead. Only what the caller actually knows is stored: no default rating, review count,
 * score, location or image (those were fabricated before). Rating/review count are accepted only
 * when they come from a real source such as the Google Places API.
 */
export const createLeadSchema = z.object({
  businessName: z.string().trim().min(1, "Business name is required").max(200),
  category: optionalText(100),
  contactName: optionalText(120),
  email: z
    .string()
    .trim()
    .max(254)
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.string().email("Invalid email").optional()),
  phone: optionalText(40),
  website: optionalText(500),
  address: optionalText(300),
  city: optionalText(100),
  /** Legacy UI field: "City, State" free text. Used for city when city is absent. */
  location: optionalText(200),
  source: optionalText(100),
  sourceAttribution: optionalText(500),
  googlePlaceId: optionalText(300),
  /** OpenStreetMap element ("node/123"); set by daily discovery. */
  osmId: z
    .string()
    .trim()
    .regex(/^(node|way|relation)\/\d{1,20}$/, "Invalid OpenStreetMap id")
    .optional(),
  rating: z.number().min(0).max(5).nullable().optional(),
  reviewCount: z.number().int().min(0).nullable().optional(),
});

/** Edits to a lead. `stage` moves go through the transition table (stages.ts). */
export const updateLeadSchema = z
  .object({
    stage: z.enum(STAGES).optional(),
    lostReason: optionalText(500),
    stageNote: optionalText(500),
    businessName: z.string().trim().min(1).max(200).optional(),
    category: optionalText(100),
    contactName: optionalText(120),
    email: z
      .string()
      .trim()
      .max(254)
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.string().email("Invalid email").optional()),
    phone: optionalText(40),
    website: optionalText(500),
    address: optionalText(300),
    city: optionalText(100),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });

export const addNoteSchema = z.object({
  text: z.string().trim().min(1, "Note text is required").max(5000),
});

export const convertLeadSchema = z.object({
  /** Agreed deal value in INR. No default: unknown stays 0, it is never invented. */
  dealValue: z.number().min(0).max(1_000_000_000).optional(),
  /** Creates a project for the new client when given. */
  projectTitle: optionalText(200),
});

export const importLeadsSchema = z.object({
  csv: z.string().min(1, "CSV text is required").max(2 * 1024 * 1024, "CSV is larger than 2 MB"),
  source: optionalText(100),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export type ConvertLeadInput = z.infer<typeof convertLeadSchema>;
