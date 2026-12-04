/**
 * The lead contract as Express returns it (backend/src/modules/leads/leads.service.ts → LeadDto).
 * Only these fields exist; the UI must not invent ratings, scores, locations or images.
 */
export const STAGES = [
  "Prospect",
  "Qualified",
  "Interested",
  "Meeting",
  "Requirements",
  "Proposal",
  "Negotiation",
  "Won",
  "Lost",
] as const;

export type LeadStage = (typeof STAGES)[number];

export interface LeadAudit {
  auditId: string;
  performanceScore: number;
  seoScore: number;
  accessibilityScore: number;
  mobileScore: number;
  detectedTech: string[];
  issues: unknown[];
  createdAt: string;
}

export interface LeadStageEvent {
  eventId: string;
  fromStage?: LeadStage | null;
  toStage: LeadStage;
  changedBy?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface Lead {
  id: string;
  leadId: string;
  businessName: string;
  category: string;
  contactName?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  city?: string;
  rating?: number;
  reviewCount?: number;
  opportunityScore?: number;
  stage: LeadStage;
  lostReason?: string;
  convertedClientId?: string;
  source: string;
  sourceAttribution?: string;
  googlePlaceId?: string;
  createdAt: string;
  updatedAt: string;
  allowedNextStages: LeadStage[];
  latestAudit?: LeadAudit | null;
  stageHistory?: LeadStageEvent[];
}

export interface LeadNote {
  noteId: string;
  author: string;
  text: string;
  createdAt: string;
}

export const STAGE_STYLE: Record<LeadStage, string> = {
  Prospect: "bg-slate-50 text-slate-700 border-slate-200",
  Qualified: "bg-blue-50 text-blue-700 border-blue-200",
  Interested: "bg-sky-50 text-sky-700 border-sky-200",
  Meeting: "bg-violet-50 text-violet-700 border-violet-200",
  Requirements: "bg-indigo-50 text-indigo-700 border-indigo-200",
  Proposal: "bg-amber-50 text-amber-800 border-amber-200",
  Negotiation: "bg-orange-50 text-orange-800 border-orange-200",
  Won: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Lost: "bg-gray-100 text-gray-600 border-gray-300",
};

/** Reads `{ error }` from a failed API response, with a readable fallback. */
export async function apiError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data?.error === "Validation failed" && typeof data.message === "string") return data.message;
    if (typeof data?.error === "string") return data.error;
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return "Your session has expired. Sign in again.";
  if (res.status >= 500) return `${fallback} (server error ${res.status})`;
  return fallback;
}

export function formatDate(iso: string | undefined, withTime = false): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function displayHost(website: string | undefined): string | undefined {
  if (!website) return undefined;
  return website.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}
