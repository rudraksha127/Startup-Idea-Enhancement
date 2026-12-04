import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, newId } from "../infrastructure/persistence/sql/rows.js";

export type ContactSource = "business_website" | "openstreetmap";

export interface LeadContactRecord {
  contactId: string;
  organizationId: string;
  leadId: string;
  kind: "email" | "phone";
  value: string;
  display: string;
  whatsapp: boolean;
  roleAddress: boolean;
  source: ContactSource;
  sourceUrl: string;
  foundAt: string;
}

export type NewLeadContact = Omit<LeadContactRecord, "contactId" | "foundAt">;

const map = (r: Record<string, unknown>) => fromRow<LeadContactRecord>(r);

export class LeadContactsRepository {
  static async list(leadId: string, orgId: string, q?: SqlExecutor): Promise<LeadContactRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `select * from public.lead_contacts where lead_id = $1 and organization_id = $2
        order by kind, role_address desc, found_at, contact_id`,
      [leadId, orgId]
    );
    return rows.map(map);
  }

  /** Stores contacts not already stored for the lead; returns how many were new. */
  static async addMany(contacts: NewLeadContact[], q?: SqlExecutor): Promise<number> {
    if (contacts.length === 0) return 0;
    const db = q ?? (await getDb());
    let added = 0;
    for (const c of contacts) {
      const { rows } = await db.query(
        `insert into public.lead_contacts
           (contact_id, organization_id, lead_id, kind, value, display, whatsapp, role_address, source, source_url)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (lead_id, kind, value) do nothing returning contact_id`,
        [newId("lct"), c.organizationId, c.leadId, c.kind, c.value, c.display, c.whatsapp, c.roleAddress, c.source, c.sourceUrl.slice(0, 500)]
      );
      added += rows.length;
    }
    return added;
  }

  /** The values (normalised) among these that are on the organization's suppression list. */
  static async suppressed(orgId: string, values: string[], q?: SqlExecutor): Promise<Set<string>> {
    if (values.length === 0) return new Set();
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ value: string }>(
      "select value from public.suppressions where organization_id = $1 and value = any($2::text[])",
      [orgId, values]
    );
    return new Set(rows.map((r) => r.value));
  }

  static async markChecked(leadId: string, orgId: string, q?: SqlExecutor): Promise<string> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ contacts_checked_at: Date | string }>(
      "update public.leads set contacts_checked_at = now() where lead_id = $1 and organization_id = $2 returning contacts_checked_at",
      [leadId, orgId]
    );
    const at = rows[0]?.contacts_checked_at;
    return at instanceof Date ? at.toISOString() : String(at ?? "");
  }

  static async checkedAt(leadId: string, orgId: string, q?: SqlExecutor): Promise<string | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ contacts_checked_at: Date | string | null }>(
      "select contacts_checked_at from public.leads where lead_id = $1 and organization_id = $2",
      [leadId, orgId]
    );
    const at = rows[0]?.contacts_checked_at;
    if (!at) return null;
    return at instanceof Date ? at.toISOString() : String(at);
  }
}
