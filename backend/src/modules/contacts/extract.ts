import { normalizeEmail, normalizePhone } from "../leads/normalize.js";

/**
 * Contact details a business publishes on its own web page (decision D-contacts).
 *
 * Deterministic, no AI, nothing guessed: only `mailto:` / `tel:` / WhatsApp links and email
 * addresses or Indian phone numbers written out in the page text. Obfuscated addresses
 * ("name [at] site") are not decoded.
 */
export interface FoundContact {
  kind: "email" | "phone";
  /** Normalised (lower-case email, E.164-style phone). */
  value: string;
  /** As written on the page. */
  display: string;
  whatsapp: boolean;
  roleAddress: boolean;
}

const ROLE_LOCAL_PARTS = new Set([
  "info", "contact", "contactus", "hello", "hi", "enquiry", "enquiries", "inquiry", "inquiries", "sales", "office",
  "admin", "support", "care", "customercare", "help", "mail", "booking", "bookings", "reservations", "reception",
  "appointment", "appointments", "team", "business", "marketing", "orders", "service", "services", "webmaster", "enquire",
]);

/** Addresses that appear in page code but belong to tools, not the business. */
const NOISE_DOMAINS = ["sentry.io", "wixpress.com", "sentry-next.wixpress.com", "example.com", "example.org", "domain.com", "email.com", "yourdomain.com", "w3.org", "schema.org"];
const FILE_SUFFIX = /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|xml|pdf|woff2?|ttf|mp4)$/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/g;
/**
 * Indian numbers as usually written: mobiles (6–9 then 9 digits, optional +91/0 and one space or
 * hyphen inside), and +91 landlines (area code + number). Other digit runs are never read as phones.
 */
const PHONE_RE = /(?<![\d+])(?:(?:\+91|0091|\b0)[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)|\+91[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\d)/g;
const MAX_PER_KIND = 5;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/** Visible text: scripts, styles, comments and tags removed. */
export function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ");
}

export function usableEmail(raw: string): string | undefined {
  const email = normalizeEmail(raw.replace(/^mailto:/i, "").split("?")[0]);
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/.test(email)) return undefined;
  const [local, domain] = email.split("@");
  if (FILE_SUFFIX.test(email)) return undefined;
  // Nobody reads these: never a way to reach the business.
  if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster)$/.test(local.replace(/[._]/g, ""))) return undefined;
  if (NOISE_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return undefined;
  return email;
}

function isRole(email: string): boolean {
  return ROLE_LOCAL_PARTS.has(email.split("@")[0].replace(/[._-]/g, ""));
}

/** All hrefs in the page, entity-decoded. */
function hrefs(html: string): string[] {
  return [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1].trim()));
}

/** WhatsApp link → its phone number, or undefined. */
function whatsappNumber(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (host === "wa.me") return url.pathname.slice(1).split("/")[0] || undefined;
  if (host === "api.whatsapp.com" || host === "web.whatsapp.com") return url.searchParams.get("phone") ?? undefined;
  return undefined;
}

/** WhatsApp numbers are written without "+"; read 91XXXXXXXXXX and 10-digit mobiles as Indian. */
function waPhone(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return normalizePhone(digits.length === 10 ? digits : `+${digits}`);
}

export function extractContacts(html: string): FoundContact[] {
  const out = new Map<string, FoundContact>();
  const add = (c: FoundContact) => {
    const key = `${c.kind}:${c.value}`;
    const existing = out.get(key);
    if (existing) {
      existing.whatsapp ||= c.whatsapp;
      return;
    }
    if ([...out.values()].filter((x) => x.kind === c.kind).length >= MAX_PER_KIND) return;
    out.set(key, c);
  };

  for (const href of hrefs(html)) {
    if (/^mailto:/i.test(href)) {
      for (const part of decode(href.slice(7)).split("?")[0].split(",")) {
        const email = usableEmail(part);
        if (email) add({ kind: "email", value: email, display: part.trim().slice(0, 254), whatsapp: false, roleAddress: isRole(email) });
      }
    } else if (/^tel:/i.test(href)) {
      const display = decode(href.slice(4)).trim();
      const phone = normalizePhone(display);
      if (phone) add({ kind: "phone", value: phone, display: display.slice(0, 254), whatsapp: false, roleAddress: false });
    } else {
      const wa = whatsappNumber(href);
      const phone = wa ? waPhone(wa) : undefined;
      if (phone) add({ kind: "phone", value: phone, display: wa!.slice(0, 254), whatsapp: true, roleAddress: false });
    }
  }

  const text = visibleText(html);
  for (const m of text.matchAll(EMAIL_RE)) {
    const email = usableEmail(m[0]);
    if (email) add({ kind: "email", value: email, display: m[0], whatsapp: false, roleAddress: isRole(email) });
  }
  for (const m of text.matchAll(PHONE_RE)) {
    const phone = normalizePhone(m[0]);
    if (phone) add({ kind: "phone", value: phone, display: m[0].trim(), whatsapp: false, roleAddress: false });
  }

  // Business mailboxes first, then in page order.
  return [...out.values()].sort((a, b) => Number(b.roleAddress) - Number(a.roleAddress));
}

/**
 * The page's own "contact" page on the same site, if it links to one. Only same-site http(s)
 * links whose path or text says contact / reach us / get in touch.
 */
export function findContactPage(html: string, pageUrl: URL): URL | undefined {
  const site = pageUrl.hostname.replace(/^www\./, "");
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const score = (href: string, text: string) => {
    const t = `${href} ${visibleText(text)}`.toLowerCase();
    if (/contact/.test(t)) return 3;
    if (/reach[\s-]?us|get[\s-]?in[\s-]?touch|enquir|inquir/.test(t)) return 2;
    return 0;
  };
  let best: { url: URL; s: number } | undefined;
  for (const [, rawHref, text] of links) {
    const s = score(rawHref, text);
    if (!s) continue;
    let url: URL;
    try {
      url = new URL(decodeEntities(rawHref.trim()), pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    if (url.hostname.replace(/^www\./, "") !== site) continue;
    if (url.pathname === pageUrl.pathname && url.search === pageUrl.search) continue;
    if (!best || s > best.s) best = { url, s };
  }
  if (best) best.url.hash = "";
  return best?.url;
}
