import { HttpError } from "../../common/http-error.js";
import { LeadContactsRepository, type LeadContactRecord, type NewLeadContact } from "../../repositories/lead-contacts.repository.js";
import { normalizePhone } from "../leads/normalize.js";
import { safeGet, type SafeFetchResult } from "../leads/safe-fetch.js";
import { validateAuditUrl, type AuditFetchDeps } from "../leads/website-audit-engine.js";
import { LeadsService } from "../leads/leads.service.js";
import { extractContacts, findContactPage, usableEmail, type FoundContact } from "./extract.js";

/**
 * Contact enrichment (Increment 4b, decision D-contacts).
 *
 * For a lead with a website: read its home page and at most one contact page on the same site
 * through the SSRF-guarded fetch, keep the emails and phone numbers the business publishes there,
 * and record the page and date each came from. The organization's suppression list is checked
 * first: an opted-out contact is never stored. Nothing is guessed and nobody is contacted.
 */
export interface LeadContactDto {
  contactId: string;
  kind: "email" | "phone";
  value: string;
  display: string;
  whatsapp: boolean;
  roleAddress: boolean;
  source: "business_website" | "openstreetmap";
  sourceUrl: string;
  foundAt: string;
}

export interface EnrichResult {
  contacts: LeadContactDto[];
  checkedAt: string | null;
  /** Contacts stored by this check (not stored before). */
  added: number;
  /** Contacts found but not stored because they are on the suppression list. */
  skippedOptedOut: number;
  /** Pages of the business's site that were read. */
  pagesChecked: string[];
  /** False when the website could not be read at all. */
  reachable: boolean;
  /** Empty lead email/phone fields filled from what was found. */
  filled: { email?: string; phone?: string };
}

/** Overridable in tests: the page fetcher (default: the SSRF-guarded safeGet). */
export const contactsDeps: AuditFetchDeps = {};

const toDto = (c: LeadContactRecord): LeadContactDto => ({
  contactId: c.contactId,
  kind: c.kind,
  value: c.value,
  display: c.display,
  whatsapp: Boolean(c.whatsapp),
  roleAddress: Boolean(c.roleAddress),
  source: c.source,
  sourceUrl: c.sourceUrl,
  foundAt: typeof c.foundAt === "string" ? c.foundAt : new Date(c.foundAt as unknown as Date).toISOString(),
});

/** GET with up to 3 same-policy redirects; returns the final URL and HTML, or null. */
async function fetchHtml(start: URL, fetchPage: (u: URL) => Promise<SafeFetchResult>): Promise<{ url: URL; html: string } | null> {
  let url = start;
  for (let hop = 0; hop <= 3; hop++) {
    let res: SafeFetchResult;
    try {
      res = await fetchPage(url);
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      if (!res.location || hop === 3) return null;
      try {
        url = validateAuditUrl(new URL(res.location, url).toString());
      } catch {
        return null;
      }
      continue;
    }
    if (res.status >= 400) return null;
    return { url, html: res.body };
  }
  return null;
}

export class ContactsService {
  static async list(leadId: string, orgId: string) {
    await LeadsService.requireLead(leadId, orgId);
    const [contacts, checkedAt] = await Promise.all([LeadContactsRepository.list(leadId, orgId), LeadContactsRepository.checkedAt(leadId, orgId)]);
    return { contacts: contacts.map(toDto), checkedAt };
  }

  /** Drops contacts on the suppression list. */
  static async withoutSuppressed<T extends { kind: "email" | "phone"; value: string }>(orgId: string, found: T[]) {
    const blocked = await LeadContactsRepository.suppressed(orgId, found.map((f) => f.value));
    return { kept: found.filter((f) => !blocked.has(f.value)), skipped: found.filter((f) => blocked.has(f.value)).length };
  }

  /** OpenStreetMap email/phone for a new lead, minus opted-out ones (checked before storing). */
  static async allowedOsmContacts(orgId: string, email?: string, phone?: string) {
    const found: Array<{ kind: "email" | "phone"; value: string; raw: string }> = [];
    const e = email ? usableEmail(email) : undefined;
    if (e) found.push({ kind: "email", value: e, raw: email! });
    const p = normalizePhone(phone);
    if (p) found.push({ kind: "phone", value: p, raw: phone! });
    const { kept } = await this.withoutSuppressed(orgId, found);
    return {
      email: kept.find((k) => k.kind === "email")?.raw,
      phone: kept.find((k) => k.kind === "phone")?.raw,
      contacts: kept,
    };
  }

  /** Records the OpenStreetMap listing's contacts with their source. */
  static async addOsmContacts(orgId: string, leadId: string, osmId: string, contacts: Array<{ kind: "email" | "phone"; value: string; raw: string }>) {
    return LeadContactsRepository.addMany(
      contacts.map((c) => ({
        organizationId: orgId,
        leadId,
        kind: c.kind,
        value: c.value,
        display: c.raw.slice(0, 254),
        whatsapp: false,
        roleAddress: c.kind === "email" && /^(info|contact|hello|enquiry|sales|office)@/.test(c.value),
        source: "openstreetmap",
        sourceUrl: `https://www.openstreetmap.org/${osmId}`,
      }))
    );
  }

  /** Reads the lead's website for published contacts. Never contacts anyone. */
  /**
   * `opts.website` is for daily discovery from Google: the website Google lists is used in memory
   * only (D-places-storage), so for those leads only the page path is recorded, not the URL.
   */
  static async enrichLead(leadId: string, orgId: string, opts: AuditFetchDeps & { website?: string } = {}): Promise<EnrichResult> {
    const lead = await LeadsService.requireLead(leadId, orgId);
    const website = lead.website ?? opts.website;
    const pathOnly = !lead.website;
    if (!website) throw new HttpError(400, "This lead has no website to check. Add contacts by hand.", "NO_WEBSITE");
    let home: URL;
    try {
      home = validateAuditUrl(website);
    } catch {
      throw new HttpError(400, "The lead's website address cannot be checked", "UNSAFE_URL");
    }
    const fetchPage = opts.fetchPage ?? contactsDeps.fetchPage ?? ((u: URL) => safeGet(u, { timeoutMs: 7000, maxBytes: 512 * 1024 }));

    const where = (u: URL) => (pathOnly ? `${u.pathname}${u.search}`.slice(0, 500) || "/" : u.toString());
    const pagesChecked: string[] = [];
    const found: Array<FoundContact & { sourceUrl: string }> = [];
    const first = await fetchHtml(home, fetchPage);
    if (first) {
      pagesChecked.push(where(first.url));
      found.push(...extractContacts(first.html).map((c) => ({ ...c, sourceUrl: where(first.url) })));
      const contactPage = findContactPage(first.html, first.url);
      if (contactPage) {
        let safe: URL | null = null;
        try {
          safe = validateAuditUrl(contactPage.toString());
        } catch {
          safe = null;
        }
        const second = safe ? await fetchHtml(safe, fetchPage) : null;
        if (second) {
          pagesChecked.push(where(second.url));
          found.push(...extractContacts(second.html).map((c) => ({ ...c, sourceUrl: where(second.url) })));
        }
      }
    }

    // Same contact on both pages: keep the first sighting.
    const unique = found.filter((c, i) => found.findIndex((d) => d.kind === c.kind && d.value === c.value) === i);
    const { kept, skipped } = await this.withoutSuppressed(orgId, unique);
    const rows: NewLeadContact[] = kept.map((c) => ({
      organizationId: orgId,
      leadId,
      kind: c.kind,
      value: c.value,
      display: c.display,
      whatsapp: c.whatsapp,
      roleAddress: c.roleAddress,
      source: "business_website",
      sourceUrl: c.sourceUrl,
    }));
    const added = await LeadContactsRepository.addMany(rows);
    const checkedAt = first ? await LeadContactsRepository.markChecked(leadId, orgId) : await LeadContactsRepository.checkedAt(leadId, orgId);

    // Fill empty lead fields so drafting can use them; a contact that belongs to another lead
    // (dedupe) is kept in the list but not copied onto this one.
    const filled: EnrichResult["filled"] = {};
    const email = kept.find((c) => c.kind === "email");
    if (!lead.email && email) {
      try {
        await LeadsService.updateLead(leadId, orgId, { email: email.value } as Parameters<typeof LeadsService.updateLead>[2]);
        filled.email = email.value;
      } catch (err) {
        if (!(err instanceof HttpError && err.code === "DUPLICATE_LEAD")) throw err;
      }
    }
    const phone = kept.find((c) => c.kind === "phone");
    if (!lead.phone && phone) {
      try {
        await LeadsService.updateLead(leadId, orgId, { phone: phone.value } as Parameters<typeof LeadsService.updateLead>[2]);
        filled.phone = phone.value;
      } catch (err) {
        if (!(err instanceof HttpError && err.code === "DUPLICATE_LEAD")) throw err;
      }
    }

    const contacts = (await LeadContactsRepository.list(leadId, orgId)).map(toDto);
    return { contacts, checkedAt: checkedAt || null, added, skippedOptedOut: skipped, pagesChecked, reachable: Boolean(first), filled };
  }

  /** Whether a lead has a stored contact (discovery counts these). */
  static async hasContact(leadId: string, orgId: string): Promise<boolean> {
    return (await LeadContactsRepository.list(leadId, orgId)).length > 0;
  }
}

