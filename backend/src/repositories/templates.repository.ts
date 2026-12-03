import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { TemplateRecord, ProposalRecord } from "../infrastructure/persistence/records.js";

const TEMPLATE_INSERTABLE = [
  "templateId", "name", "category", "categoryBadge", "previewImage", "description", "basePrice", "rating", "usesCount",
  "tagsJson", "featuresJson", "variationsJson",
] as const;
const PROPOSAL_INSERTABLE = [
  "proposalId", "leadId", "organizationId", "title", "totalAmount", "currency", "milestonesJson", "deliverablesJson",
  "status",
] as const;

/**
 * The built-in service catalogue (name, category, base price, features). Ratings and usage counts
 * are deliberately absent: they are only shown once real projects produce them.
 */
export const SEED_TEMPLATES: Omit<TemplateRecord, "ROWID" | "createdAt">[] = [
  {
    templateId: "tpl-1",
    name: "Modern Restaurant & Bar",
    category: "Restaurant",
    categoryBadge: "bg-emerald-50 text-emerald-700",
    description: "High-converting food and dining framework with online table booking, dynamic digital menu, and location schema.",
    previewImage: "/assets/templates/restaurant.jpg",
    basePrice: 50000,
    tagsJson: JSON.stringify(["Table Reservation", "Digital Menu", "Local Business Schema", "Speed Optimized"]),
  },
  {
    templateId: "tpl-2",
    name: "Specialty Cafe & Roastery",
    category: "Cafe",
    categoryBadge: "bg-amber-50 text-amber-700",
    description: "Warm artisanal cafe presentation with beverage tasting notes, barista stories, and event hosting bookings.",
    previewImage: "/assets/templates/restaurant.jpg",
    basePrice: 42000,
    tagsJson: JSON.stringify(["Artisanal Coffee", "Weekly Events", "Mobile Menu", "WhatsApp Connect"]),
  },
  {
    templateId: "tpl-3",
    name: "CarePoint Dental & Medical Clinic",
    category: "Clinic",
    categoryBadge: "bg-blue-50 text-blue-700",
    description: "HIPAA/DPDP compliant healthcare practice website with appointment intake, doctor credentials, and insurance FAQs.",
    previewImage: "/assets/templates/clinic.jpg",
    basePrice: 65000,
    tagsJson: JSON.stringify(["Doctor Profiles", "Appointment Intake", "DPDP Compliant", "Patient Reviews"]),
  },
  {
    templateId: "tpl-4",
    name: "Pulse Fitness Club & Gym",
    category: "Gym",
    categoryBadge: "bg-purple-50 text-purple-700",
    description: "High-energy athletic club and CrossFit layout with workout class schedules, membership tiers, and trainer portfolios.",
    previewImage: "/assets/templates/restaurant.jpg",
    basePrice: 48000,
    tagsJson: JSON.stringify(["Class Schedules", "Membership Tiers", "Trainer Profiles", "Trial Pass"]),
  },
  {
    templateId: "tpl-5",
    name: "Grand Plaza Luxury Hotel",
    category: "Hotel",
    categoryBadge: "bg-indigo-50 text-indigo-700",
    description: "Luxury hospitality showcase featuring room suites preview, amenity gallery, direct booking engine, and local attractions.",
    previewImage: "/assets/templates/hotel.jpg",
    basePrice: 95000,
    tagsJson: JSON.stringify(["Direct Booking Engine", "Virtual Room Tour", "Amenity Gallery", "Concierge Guide"]),
  },
  {
    templateId: "tpl-6",
    name: "Glow Beauty Salon & Spa",
    category: "Salon",
    categoryBadge: "bg-pink-50 text-pink-700",
    description: "Modern aesthetic spa and beauty lounge framework with stylist slot booking, bridal packages, and gift cards.",
    previewImage: "/assets/templates/salon.jpg",
    basePrice: 40000,
    tagsJson: JSON.stringify(["Stylist Booking", "Bridal Packages", "WhatsApp Reminders", "Service Menu"]),
  },
];

let seeded: Promise<void> | null = null;

/** Inserts the built-in catalogue once per database; existing rows are never overwritten. */
async function ensureSeeded(db: SqlExecutor): Promise<void> {
  for (const t of SEED_TEMPLATES) {
    const { cols, vals } = toColumns(t as Record<string, unknown>, TEMPLATE_INSERTABLE);
    await db.query(
      `${insertSql("templates", cols).replace(" returning *", "")} on conflict (template_id) do nothing`,
      vals
    );
  }
}

async function catalogueDb(q?: SqlExecutor): Promise<SqlExecutor> {
  const db = q ?? (await getDb());
  if (!seeded) {
    seeded = ensureSeeded(db).catch((err) => {
      seeded = null;
      throw err;
    });
  }
  await seeded;
  return db;
}

export class TemplatesRepository {
  static async findAll(category?: string, q?: SqlExecutor): Promise<TemplateRecord[]> {
    const db = await catalogueDb(q);
    const { rows } =
      category && category !== "All"
        ? await db.query("select * from public.templates where lower(category) = lower($1) order by template_id", [category])
        : await db.query("select * from public.templates order by template_id");
    return rows.map((r) => fromRow<TemplateRecord>(r));
  }

  static async findById(templateId: string, q?: SqlExecutor): Promise<TemplateRecord | null> {
    const db = await catalogueDb(q);
    const { rows } = await db.query("select * from public.templates where template_id = $1", [templateId]);
    return rows[0] ? fromRow<TemplateRecord>(rows[0]) : null;
  }

  static async create(data: Omit<TemplateRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<TemplateRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, templateId: data.templateId || newId("tpl") }, TEMPLATE_INSERTABLE);
    const { rows } = await db.query(insertSql("templates", cols), vals);
    return fromRow<TemplateRecord>(rows[0]);
  }

  static async findProposalsByOrg(orgId: string, q?: SqlExecutor): Promise<ProposalRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.proposals where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map((r) => fromRow<ProposalRecord>(r));
  }

  static async createProposal(data: Omit<ProposalRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<ProposalRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, proposalId: data.proposalId || newId("prop") }, PROPOSAL_INSERTABLE);
    const { rows } = await db.query(insertSql("proposals", cols), vals);
    return fromRow<ProposalRecord>(rows[0]);
  }
}
