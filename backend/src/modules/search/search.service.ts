import { z } from "zod";
import { getDb } from "../../infrastructure/persistence/sql/database.js";

export interface SearchResult {
  id: string;
  type: "lead" | "client" | "project";
  title: string;
  subtitle: string;
  href: string;
}

const querySchema = z.string().trim().min(2).max(100);

/** Escapes LIKE wildcards so the user's text is matched literally. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

/** Searches the organization's own leads, clients and projects by name. Nothing else is searched. */
export class SearchService {
  static async search(orgId: string, raw: unknown): Promise<SearchResult[]> {
    const parsed = querySchema.safeParse(raw);
    if (!parsed.success) return [];
    const pattern = likePattern(parsed.data);
    const db = await getDb();
    const [leads, clients, projects] = await Promise.all([
      db.query<{ lead_id: string; business_name: string; city: string | null; stage: string }>(
        `select lead_id, business_name, city, stage from public.leads
         where organization_id = $1 and (business_name ilike $2 or email ilike $2 or website ilike $2)
         order by updated_at desc limit 6`,
        [orgId, pattern]
      ),
      db.query<{ client_id: string; name: string; location: string | null }>(
        `select client_id, name, location from public.clients
         where organization_id = $1 and (name ilike $2 or email ilike $2) order by created_at desc limit 4`,
        [orgId, pattern]
      ),
      db.query<{ project_id: string; name: string; client_name: string | null; status: string }>(
        `select project_id, name, client_name, status from public.projects
         where organization_id = $1 and name ilike $2 order by created_at desc limit 4`,
        [orgId, pattern]
      ),
    ]);
    return [
      ...leads.rows.map((r) => ({
        id: r.lead_id,
        type: "lead" as const,
        title: r.business_name,
        subtitle: [r.stage, r.city].filter(Boolean).join(" · "),
        href: `/leads/${r.lead_id}`,
      })),
      ...clients.rows.map((r) => ({ id: r.client_id, type: "client" as const, title: r.name, subtitle: r.location ?? "Client", href: "/clients" })),
      ...projects.rows.map((r) => ({
        id: r.project_id,
        type: "project" as const,
        title: r.name,
        subtitle: [r.status, r.client_name].filter(Boolean).join(" · "),
        href: "/projects",
      })),
    ];
  }
}
