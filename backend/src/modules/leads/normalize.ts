/**
 * Deterministic normalisation for dedupe keys (ported from the lead-engine branch).
 * No network calls, no AI.
 */

// Free / personal mailbox providers: their domain says nothing about the company.
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "ymail.com", "rediffmail.com",
  "hotmail.com", "outlook.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com",
  "proton.me", "protonmail.com", "zoho.com", "zohomail.in", "gmx.com", "mail.com", "yandex.com",
]);

// Hosting/social domains shared by many businesses: never a company identity.
const SHARED_HOST_DOMAINS = new Set([
  "facebook.com", "instagram.com", "linkedin.com", "twitter.com", "x.com", "youtube.com", "wa.me",
  "whatsapp.com", "google.com", "sites.google.com", "business.site", "wixsite.com", "blogspot.com",
  "wordpress.com", "github.io", "vercel.app", "netlify.app", "pages.dev", "linktr.ee", "justdial.com",
  "indiamart.com", "zomato.com", "swiggy.com", "practo.com",
]);

export function normalizeEmail(email: string | undefined | null): string | undefined {
  const v = email?.trim().toLowerCase();
  return v ? v : undefined;
}

/** "https://www.Example.com/about?x=1" or "example.com" → "example.com". */
export function hostnameFromUrl(input: string | undefined | null): string | undefined {
  const raw = input?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    return host.includes(".") ? host : undefined;
  } catch {
    return undefined;
  }
}

function isSharedHost(host: string): boolean {
  for (const shared of SHARED_HOST_DOMAINS) {
    if (host === shared || host.endsWith(`.${shared}`)) return true;
  }
  return false;
}

/** Company domain for dedupe: the website, else a non-free-mail email domain. Shared hosts → undefined. */
export function companyDomain(website: string | undefined | null, email: string | undefined | null): string | undefined {
  const fromSite = hostnameFromUrl(website);
  if (fromSite && !isSharedHost(fromSite)) return fromSite;
  const emailDomain = normalizeEmail(email)?.split("@")[1];
  if (emailDomain && !FREE_MAIL_DOMAINS.has(emailDomain) && !isSharedHost(emailDomain)) return emailDomain;
  return undefined;
}

/** Adds https:// to bare domains so stored websites are clickable. */
export function normalizeWebsite(input: string | undefined | null): string | undefined {
  const raw = input?.trim();
  if (!raw) return undefined;
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

/**
 * E.164-style phone key. Indian 10-digit mobiles (6-9 prefix) and 0-prefixed numbers get +91;
 * fewer than 7 or more than 15 digits is not a usable key.
 */
export function normalizePhone(phone: string | undefined | null): string | undefined {
  const raw = phone?.trim();
  if (!raw) return undefined;
  const hasPlus = raw.startsWith("+") || raw.startsWith("00");
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  if (digits.length < 7 || digits.length > 15) return undefined;
  if (!hasPlus) {
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
    if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  }
  return `+${digits}`;
}
