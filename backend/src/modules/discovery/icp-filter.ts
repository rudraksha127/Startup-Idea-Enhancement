/**
 * Deterministic SMB Ideal Client Profile (ICP) filter & conversion-readiness scorer.
 *
 * Excludes large national/corporate chains (e.g. Cashify, Tanishq, Domino's, banks,
 * telecom outlets) where branch managers lack authority to hire an external agency,
 * and prioritizes independent local SMBs with verified contactability + digital gaps.
 */

export const DEFAULT_EXCLUDED_BRANDS: readonly string[] = [
  "cashify",
  "tanishq",
  "caratlane",
  "kalyan jewellers",
  "malabar gold",
  "senco gold",
  "pc jeweller",
  "pizza hut",
  "domino's",
  "dominos",
  "kfc",
  "mcdonald",
  "burger king",
  "starbucks",
  "costa coffee",
  "subway",
  "baskin robbins",
  "haldiram",
  "bikanervala",
  "barbeque nation",
  "wow momo",
  "chai point",
  "croma",
  "reliance digital",
  "reliance smart",
  "reliance trends",
  "vijay sales",
  "poorvika",
  "lenskart",
  "nykaa",
  "decathlon",
  "pantaloons",
  "max fashion",
  "westside",
  "zudio",
  "bata",
  "metro shoes",
  "apollo pharmacy",
  "apollo clinic",
  "medplus",
  "fortis",
  "max healthcare",
  "medanta",
  "dr lal pathlabs",
  "thyrocare",
  "hdfc bank",
  "icici bank",
  "state bank of india",
  "sbi bank",
  "axis bank",
  "kotak mahindra",
  "bank of baroda",
  "punjab national bank",
  "jio store",
  "airtel store",
  "bsnl",
  "indian oil",
  "bharat petroleum",
  "hpcl",
  "cult.fit",
  "cultfit",
  "anytime fitness",
  "gold's gym",
  "dmart",
];

/** Short brand abbreviations matched strictly as whole words so we do not falsely block real SMBs. */
const SHORT_WORD_BRANDS: readonly string[] = ["sbi", "kfc", "pnb", "jio"];

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchExcludedBrand(
  name: string,
  website?: string | null,
  extraExclusions: readonly string[] = []
): string | null {
  const hay = `${name} ${website ?? ""}`.toLowerCase().trim();
  if (!hay) return null;

  const customList = extraExclusions
    .map((b) => b.trim().toLowerCase())
    .filter((b) => b.length >= 2);

  for (const brand of [...customList, ...DEFAULT_EXCLUDED_BRANDS]) {
    if (brand.length <= 4) {
      if (new RegExp(`\\b${escapeRegex(brand)}\\b`, "i").test(hay)) return brand;
    } else if (hay.includes(brand)) {
      return brand;
    }
  }

  for (const abbr of SHORT_WORD_BRANDS) {
    if (new RegExp(`\\b${abbr}\\b`, "i").test(hay)) return abbr.toUpperCase();
  }

  return null;
}

export type ConversionTier = "High-Convert SMB" | "Reachable SMB" | "Research Needed" | "Excluded Chain";

export interface SmbIcpAssessment {
  isExcludedChain: boolean;
  matchedBrand: string | null;
  chainReason: string | null;
  contactable: boolean;
  conversionFitScore: number;
  conversionTier: ConversionTier;
}

export function assessSmbIcp(params: {
  name: string;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  baseScore?: number;
  extraExclusions?: readonly string[];
}): SmbIcpAssessment {
  const matchedBrand = matchExcludedBrand(params.name, params.website, params.extraExclusions);
  const contactable = Boolean((params.email && params.email.trim()) || (params.phone && params.phone.trim()));
  const base = Math.max(0, Math.min(100, Math.round(params.baseScore ?? 55)));

  if (matchedBrand) {
    return {
      isExcludedChain: true,
      matchedBrand,
      chainReason: `Excluded corporate/franchise brand ("${matchedBrand}") — low local decision-maker conversion`,
      contactable,
      conversionFitScore: Math.max(5, Math.min(35, base - 45)),
      conversionTier: "Excluded Chain",
    };
  }

  // Boost independent SMBs that are directly reachable AND show clear website opportunity gaps.
  const contactBonus = params.email && params.phone ? 22 : params.email ? 18 : params.phone ? 14 : 0;
  const gapBonus = !params.website ? 14 : 6;
  const conversionFitScore = Math.min(100, Math.round(base * 0.65) + contactBonus + gapBonus);

  const conversionTier: ConversionTier =
    contactable && conversionFitScore >= 72
      ? "High-Convert SMB"
      : contactable
        ? "Reachable SMB"
        : "Research Needed";

  return {
    isExcludedChain: false,
    matchedBrand: null,
    chainReason: null,
    contactable,
    conversionFitScore,
    conversionTier,
  };
}
