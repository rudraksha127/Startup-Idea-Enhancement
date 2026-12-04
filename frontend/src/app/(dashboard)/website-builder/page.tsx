"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Smartphone, Tablet, Monitor, Phone, MapPin, Star, Send, Download } from "lucide-react";
import type { Lead } from "@/features/leads/lead-model";

interface TemplateTheme {
  id: string;
  name: string;
  category: string;
  primaryColor: string;
  heroImage: string;
}

const TEMPLATES: TemplateTheme[] = [
  { id: "restaurant", name: "Restaurant", category: "Restaurant", primaryColor: "#E11D48", heroImage: "/assets/urban-kitchen.jpg" },
  { id: "cafe", name: "Cafe", category: "Cafe", primaryColor: "#D97706", heroImage: "/assets/templates/restaurant.jpg" },
  { id: "clinic", name: "Clinic", category: "Clinic", primaryColor: "#0284C7", heroImage: "/assets/templates/clinic.jpg" },
  { id: "gym", name: "Gym", category: "Gym", primaryColor: "#10B981", heroImage: "/assets/templates/gym.jpg" },
  { id: "salon", name: "Salon", category: "Salon", primaryColor: "#8B5CF6", heroImage: "/assets/templates/salon.jpg" },
  { id: "hotel", name: "Hotel", category: "Hotel", primaryColor: "#475569", heroImage: "/assets/templates/hotel.jpg" },
];

interface Fields {
  businessName: string;
  tagline: string;
  phone: string;
  address: string;
  ctaText: string;
  highlights: [string, string, string];
}

const EMPTY: Fields = {
  businessName: "",
  tagline: "",
  phone: "",
  address: "",
  ctaText: "Contact us",
  highlights: ["", "", ""],
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A standalone HTML file of the concept, so it can be shared without a hosted link. */
function standaloneHtml(f: Fields, t: TemplateTheme, rating?: { value: number; count?: number }): string {
  const name = escapeHtml(f.businessName || "Your business");
  const highlights = f.highlights.filter((h) => h.trim());
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} — website concept</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#171918}
header{display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:1px solid #eee}
.brand{font-weight:800}.cta{background:${t.primaryColor};color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:700}
.hero{background:linear-gradient(135deg,${t.primaryColor},#171918);color:#fff;padding:72px 24px}
.hero h1{margin:0 0 8px;font-size:32px;max-width:640px}.muted{opacity:.85;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;padding:24px;background:#f7f7f5}
.card{background:#fff;border:1px solid #eee;border-radius:12px;padding:14px;font-weight:600}
footer{padding:24px;border-top:1px solid #eee;font-size:13px;color:#666;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
.note{background:#fff7e6;color:#8a5a00;font-size:12px;padding:6px 24px}
</style></head><body>
<div class="note">Website concept for discussion — not a live site.</div>
<header><span class="brand">${name}</span><button class="cta">${escapeHtml(f.ctaText)}</button></header>
<section class="hero">
${rating ? `<p class="muted">★ ${rating.value}${rating.count ? ` (${rating.count} reviews)` : ""}</p>` : ""}
<h1>${escapeHtml(f.tagline || f.businessName || "")}</h1>
${f.address ? `<p class="muted">${escapeHtml(f.address)}</p>` : ""}
</section>
${highlights.length ? `<section class="grid">${highlights.map((h) => `<div class="card">${escapeHtml(h)}</div>`).join("")}</section>` : ""}
<footer>${f.phone ? `<span>${escapeHtml(f.phone)}</span>` : "<span></span>"}<span>© ${name}</span></footer>
</body></html>`;
}

function fileName(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
  return `${slug}-concept.html`;
}

export default function WebsiteBuilderPage() {
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateTheme>(TEMPLATES[0]);
  const [deviceView, setDeviceView] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadId, setLeadId] = useState("");
  const [leadsError, setLeadsError] = useState<string | null>(null);

  const lead = useMemo(() => leads.find((l) => l.leadId === leadId), [leads, leadId]);
  // A rating is shown only when it is stored on the chosen lead; nothing is made up.
  const rating = lead?.rating != null ? { value: lead.rating, count: lead.reviewCount } : undefined;

  useEffect(() => {
    fetch("/api/leads", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json();
        setLeads(Array.isArray(data?.leads) ? data.leads : []);
      })
      .catch(() => setLeadsError("Could not load your leads; you can still fill the fields by hand."));
  }, []);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));

  const pickLead = (id: string) => {
    setLeadId(id);
    const l = leads.find((x) => x.leadId === id);
    if (!l) return;
    setFields((f) => ({
      ...f,
      businessName: l.businessName,
      phone: l.phone ?? "",
      address: l.address ?? l.city ?? "",
    }));
    const match = TEMPLATES.find((t) => l.category?.toLowerCase().includes(t.category.toLowerCase()));
    if (match) setSelectedTemplate(match);
  };

  const download = () => {
    const blob = new Blob([standaloneHtml(fields, selectedTemplate, rating)], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName(fields.businessName);
    a.click();
    URL.revokeObjectURL(url);
  };

  const input =
    "w-full h-8 px-2.5 rounded-lg border border-gray-200 dark:border-[#2B3532] bg-white dark:bg-[#121816] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-black dark:focus:ring-white";
  const label = "block text-gray-700 dark:text-gray-300 font-semibold mb-1";
  const highlights = fields.highlights.filter((h) => h.trim());

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold mb-1">
            Concept preview — not a live site
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171918] dark:text-white tracking-tight">Pitch Mockup Preview</h1>
          <p className="text-xs text-[#68717D] dark:text-[#9AA29E] mt-0.5">
            Sketch a website concept for a prospect from their lead details, then download it to attach to your message.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={download}
            disabled={!fields.businessName.trim()}
            className="h-8 px-3 rounded-lg border border-gray-200 dark:border-[#2B3532] bg-white dark:bg-[#121816] hover:bg-gray-50 text-xs font-semibold text-gray-700 dark:text-gray-300 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download size={12} />
            <span>Download HTML</span>
          </button>
          {lead && (
            <Link
              href={`/outreach?leadId=${encodeURIComponent(lead.leadId)}`}
              className="h-8 px-3.5 rounded-lg bg-[#171918] dark:bg-white text-white dark:text-[#171918] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <Send size={12} />
              <span>Draft message</span>
            </Link>
          )}
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {TEMPLATES.map((tmpl) => (
            <button
              key={tmpl.id}
              onClick={() => setSelectedTemplate(tmpl)}
              aria-pressed={selectedTemplate.id === tmpl.id}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                selectedTemplate.id === tmpl.id
                  ? "bg-[#171918] dark:bg-white text-white dark:text-[#171918]"
                  : "bg-[#FAF9F6] dark:bg-[#121816] text-gray-600 dark:text-gray-400 hover:text-black dark:hover:text-white border border-gray-100 dark:border-[#22302B]"
              }`}
            >
              {tmpl.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-gray-100 dark:bg-[#121816] border border-gray-200 dark:border-[#22302B]">
          {([
            ["desktop", Monitor, "Desktop"],
            ["tablet", Tablet, "Tablet"],
            ["mobile", Smartphone, "Mobile"],
          ] as const).map(([view, Icon, title]) => (
            <button
              key={view}
              onClick={() => setDeviceView(view)}
              aria-label={`${title} view`}
              aria-pressed={deviceView === view}
              className={`p-1.5 rounded-md transition-colors ${
                deviceView === view ? "bg-white dark:bg-[#151D1A] text-black dark:text-white" : "text-gray-400"
              }`}
            >
              <Icon size={14} />
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 flex flex-col items-center justify-center">
          <div
            className={`w-full transition-all duration-300 rounded-2xl overflow-hidden shadow-2xl border border-gray-300 dark:border-[#2B3532] bg-white dark:bg-black ${
              deviceView === "mobile" ? "max-w-[390px]" : deviceView === "tablet" ? "max-w-[768px]" : "max-w-full"
            }`}
          >
            <div className="h-9 bg-gray-100 dark:bg-[#151D1A] border-b border-gray-200 dark:border-[#22302B] px-3 flex items-center gap-1.5 text-xs text-gray-500">
              <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <span className="ml-3 text-[10px]">Concept preview</span>
            </div>

            <div className="overflow-y-auto max-h-[640px] text-gray-900 dark:text-gray-100 font-sans">
              <div className="px-6 py-4 flex items-center justify-between border-b border-gray-100 dark:border-gray-900 bg-white dark:bg-black">
                <div className="font-extrabold text-base tracking-tight text-[#171918] dark:text-white">
                  {fields.businessName || "Business name"}
                </div>
                <span
                  style={{ backgroundColor: selectedTemplate.primaryColor }}
                  className="px-3.5 py-1.5 rounded-lg text-white font-bold text-xs"
                >
                  {fields.ctaText || "Contact us"}
                </span>
              </div>

              <div className="relative h-72 sm:h-80 w-full overflow-hidden bg-gray-900">
                <Image src={selectedTemplate.heroImage} alt="" fill className="object-cover opacity-60" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex flex-col justify-end p-6 text-white space-y-2">
                  {rating && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/20 backdrop-blur-md text-[11px] font-bold w-fit">
                      <Star size={12} className="text-amber-400 fill-amber-400" />
                      <span>{rating.value}</span>
                      {rating.count != null && <span className="text-gray-300">({rating.count} reviews)</span>}
                    </div>
                  )}
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight max-w-lg leading-tight">
                    {fields.tagline || fields.businessName || "Your headline"}
                  </h2>
                  {fields.address && (
                    <p className="text-xs text-gray-200 flex items-center gap-1.5 pt-1">
                      <MapPin size={12} />
                      <span>{fields.address}</span>
                    </p>
                  )}
                </div>
              </div>

              {highlights.length > 0 && (
                <div className="p-6 bg-gray-50 dark:bg-[#0E1312] grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  {highlights.map((h, i) => (
                    <div key={i} className="p-3.5 rounded-xl bg-white dark:bg-[#151D1A] border border-gray-100 dark:border-[#22302B] font-bold">
                      {h}
                    </div>
                  ))}
                </div>
              )}

              <div className="p-6 border-t border-gray-100 dark:border-gray-900 bg-white dark:bg-black text-xs text-gray-500 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {fields.phone && (
                    <>
                      <Phone size={13} />
                      <span>{fields.phone}</span>
                    </>
                  )}
                </div>
                <div>© {fields.businessName || "Business name"}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-[#151D1A] rounded-xl border border-[#E7E7E2] dark:border-[#22302B] p-4.5 space-y-3 text-xs">
          <h3 className="font-bold text-[#171918] dark:text-white pb-2 border-b border-gray-100 dark:border-[#22302B]">Details</h3>

          <div>
            <label htmlFor="wb-lead" className={label}>Start from a lead</label>
            <select id="wb-lead" value={leadId} onChange={(e) => pickLead(e.target.value)} className={input}>
              <option value="">— None, fill in by hand —</option>
              {leads.map((l) => (
                <option key={l.leadId} value={l.leadId}>
                  {l.businessName}
                  {l.city ? ` (${l.city})` : ""}
                </option>
              ))}
            </select>
            {leadsError && <p className="mt-1 text-red-700">{leadsError}</p>}
          </div>

          <div>
            <label htmlFor="wb-name" className={label}>Business name</label>
            <input id="wb-name" type="text" value={fields.businessName} onChange={(e) => set("businessName", e.target.value)} className={input} />
          </div>

          <div>
            <label htmlFor="wb-tagline" className={label}>Headline</label>
            <textarea
              id="wb-tagline"
              rows={2}
              value={fields.tagline}
              onChange={(e) => set("tagline", e.target.value)}
              className="w-full p-2.5 rounded-lg border border-gray-200 dark:border-[#2B3532] bg-white dark:bg-[#121816] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="wb-phone" className={label}>Phone</label>
              <input id="wb-phone" type="text" value={fields.phone} onChange={(e) => set("phone", e.target.value)} className={input} />
            </div>
            <div>
              <label htmlFor="wb-cta" className={label}>Button text</label>
              <input id="wb-cta" type="text" value={fields.ctaText} onChange={(e) => set("ctaText", e.target.value)} className={input} />
            </div>
          </div>

          <div>
            <label htmlFor="wb-address" className={label}>Address</label>
            <input id="wb-address" type="text" value={fields.address} onChange={(e) => set("address", e.target.value)} className={input} />
          </div>

          <fieldset className="space-y-1.5">
            <legend className={label}>Highlights (only what is true for this business)</legend>
            {fields.highlights.map((h, i) => (
              <input
                key={i}
                aria-label={`Highlight ${i + 1}`}
                type="text"
                value={h}
                onChange={(e) => {
                  const next = [...fields.highlights] as Fields["highlights"];
                  next[i] = e.target.value;
                  set("highlights", next);
                }}
                className={input}
              />
            ))}
          </fieldset>
        </div>
      </div>
    </div>
  );
}
