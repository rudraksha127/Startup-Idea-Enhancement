/**
 * Opportunity score for a business found by daily discovery. Same weights as the
 * lead-qualification agent (agents/definitions): website opportunity up to 50, reputation up to 50.
 *
 * Google's rating, review count and website are used here in memory only (D-places-storage), so
 * the stored reasons are phrased as buckets ("well rated on Google"), never the raw values.
 */
export interface DiscoveryScoreInput {
  /** Google lists a website for the business. */
  hasWebsite: boolean;
  /** Overall score from our own audit of that website, when it could be measured. */
  auditScore: number | null;
  /** The website was listed but did not respond to our check. */
  websiteUnreachable: boolean;
  rating: number | null;
  reviewCount: number | null;
  /** Where the business was found; only changes the wording of the reasons. Default Google. */
  listedOn?: "Google" | "OpenStreetMap";
}

export type Tier = "Hot" | "Warm" | "Nurture" | "Unqualified";

export interface DiscoveryScore {
  score: number;
  tier: Tier;
  reasons: string[];
}

export function scoreDiscoveredLead(input: DiscoveryScoreInput): DiscoveryScore {
  const reasons: string[] = [];

  let website = 0;
  if (!input.hasWebsite) {
    website = 50;
    reasons.push(
      input.listedOn === "OpenStreetMap"
        ? "No website listed on OpenStreetMap (it may still have one; OpenStreetMap is often incomplete)"
        : "No website listed on Google"
    );
  } else if (typeof input.auditScore === "number") {
    website = Math.round((100 - input.auditScore) * 0.5);
    reasons.push(`Website checked: ${Math.round(input.auditScore)}/100 on our audit`);
  } else if (input.websiteUnreachable) {
    reasons.push("Website did not respond when we checked it (not scored)");
  } else {
    reasons.push("Website not checked");
  }

  let rating = 0;
  if (typeof input.rating === "number") {
    rating = input.rating >= 4 ? 25 : input.rating >= 3 ? 10 : 0;
    reasons.push(input.rating >= 4 ? "Well rated on Google" : input.rating >= 3 ? "Average rating on Google" : "Low rating on Google");
  } else if (input.listedOn !== "OpenStreetMap") {
    reasons.push("No Google rating");
  }

  let reviews = 0;
  if (typeof input.reviewCount === "number") {
    reviews = Math.min(25, Math.round(input.reviewCount / 8));
    reasons.push(input.reviewCount >= 100 ? "Many Google reviews (100 or more)" : input.reviewCount >= 20 ? "Some Google reviews (20 to 99)" : "Few Google reviews (under 20)");
  }

  const score = Math.min(100, website + rating + reviews);
  const tier: Tier = score >= 70 ? "Hot" : score >= 45 ? "Warm" : score >= 20 ? "Nurture" : "Unqualified";
  return { score, tier, reasons };
}

/** Best guess at the locality from a Google formatted address ("…, Vijay Nagar, Indore, Madhya Pradesh 452010, India"). */
export function cityFromAddress(address: string | null, fallback: string): string {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const candidate = parts.length >= 3 ? parts[parts.length - 3] : "";
  return candidate && !/\d/.test(candidate) ? candidate : fallback;
}
