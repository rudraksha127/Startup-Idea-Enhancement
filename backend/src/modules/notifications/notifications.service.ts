import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { DISCOVERY_SOURCES, istDate, istDayStart } from "../discovery/time.js";

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  category: "lead" | "agent" | "project" | "billing" | "system";
  unread: boolean;
  href: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What needs the founder's attention now, computed from the organization's own records each time:
 * messages waiting for approval, leads discovered today, overdue invoices and failed discovery runs.
 * Nothing is stored or invented; an item disappears once the underlying work is done.
 */
export class NotificationsService {
  static async list(orgId: string, now: Date = new Date()): Promise<NotificationItem[]> {
    const db = await getDb();
    const today = istDate(now);
    const dayStart = istDayStart(today).toISOString();

    const [pending, discovered, overdue, failed] = await Promise.all([
      db.query<{ n: number; latest: string | null }>(
        `select count(*)::int as n, max(updated_at) as latest from public.outreach_messages
         where organization_id = $1 and status = 'Pending_Approval'`,
        [orgId]
      ),
      db.query<{ n: number; latest: string | null }>(
        `select count(*)::int as n, max(created_at) as latest from public.leads
         where organization_id = $1 and source = any($2::text[]) and created_at >= $3`,
        [orgId, DISCOVERY_SOURCES, dayStart]
      ),
      db.query<{ n: number; latest: string | null }>(
        `select count(*)::int as n, min(due_date) as latest from public.invoices
         where organization_id = $1 and (status = 'Overdue' or (status = 'Pending' and due_date < $2))`,
        [orgId, now.toISOString()]
      ),
      db.query<{ n: number; latest: string | null }>(
        `select count(*)::int as n, max(run_date)::text as latest from public.discovery_runs
         where organization_id = $1 and status = 'failed' and run_date = $2`,
        [orgId, today]
      ),
    ]);

    const items: NotificationItem[] = [];
    const time = (v: string | null) => (v ? new Date(v).toISOString() : now.toISOString());
    const add = ({ rows }: { rows: { n: number; latest: string | null }[] }, item: Omit<NotificationItem, "time" | "unread" | "detail"> & { detail: (n: number) => string }) => {
      const n = Number(rows[0]?.n ?? 0);
      if (n > 0) items.push({ ...item, detail: item.detail(n), time: time(rows[0].latest), unread: true });
    };

    add(pending, {
      id: "outreach-pending",
      title: "Messages waiting for approval",
      detail: (n) => `${plural(n, "message is", "messages are")} waiting for your approval.`,
      category: "lead",
      href: "/outreach",
    });
    add(discovered, {
      id: "leads-new-today",
      title: "New leads today",
      detail: (n) => `Daily discovery added ${plural(n, "lead", "leads")} today.`,
      category: "lead",
      href: "/leads?new=today",
    });
    add(overdue, {
      id: "invoices-overdue",
      title: "Overdue invoices",
      detail: (n) => `${plural(n, "invoice is", "invoices are")} past the due date and unpaid.`,
      category: "billing",
      href: "/billing",
    });
    add(failed, {
      id: "discovery-failed",
      title: "Discovery run failed",
      detail: (n) => `${plural(n, "search", "searches")} failed today. Open Discovery for the reason.`,
      category: "system",
      href: "/discovery",
    });
    return items;
  }
}
