"use client";

import Link from "next/link";
import { ArrowRight, Play, ShieldCheck, Search, FileText, MapPin, Gauge, Send } from "lucide-react";

interface LandingHeroProps {
  onOpenDemo: () => void;
}

const STAGES = ["Prospect", "Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation", "Won"];

export function LandingHero({ onOpenDemo }: LandingHeroProps) {
  return (
    <section id="product" className="relative overflow-hidden pt-10 pb-16 lg:py-20 bg-[#F8F6F0] dark:bg-[#0b0f0e] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left copy */}
          <div className="lg:col-span-7 z-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EAE8E1] dark:bg-[#1a2420] border border-transparent dark:border-[#232f2a] text-[12px] font-semibold text-[#171918] dark:text-[#e2e8f0] mb-6 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-[#25835B] shadow-[0_0_0_3px_rgba(37,131,91,0.2)]" />
              <span>For freelance web developers and small studios</span>
            </div>

            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] tracking-tight text-[#171918] dark:text-white leading-[1.08] font-bold mb-6">
              <span>Find Clients.</span>
              <br />
              <span>Close Projects.</span>
              <br />
              <span className="text-[#151B1A] dark:text-emerald-400 font-normal italic">One place from lead to invoice.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#68717D] dark:text-[#94a3b8] max-w-xl leading-relaxed mb-8">
              Find local businesses on Google Maps, check their websites for problems you can fix, and keep every lead in one pipeline. Draft outreach,
              approve it, send it yourself, then turn the yes into a client, a project and an invoice.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-10">
              <Link
                href="/dashboard"
                className="h-12 px-7 inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B1A] hover:bg-[#222a29] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5"
              >
                <span>Open your workspace</span>
                <ArrowRight size={16} />
              </Link>
              <button
                onClick={onOpenDemo}
                className="h-12 px-6 inline-flex items-center justify-center gap-2.5 rounded-lg border border-[#E7E7E2] dark:border-[#22302b] bg-white dark:bg-[#151d1a] hover:bg-gray-50 dark:hover:bg-[#1c2723] text-sm font-semibold text-[#171918] dark:text-white shadow-2xs transition-all hover:-translate-y-0.5"
              >
                <span className="w-5 h-5 rounded-full bg-[#151B1A] dark:bg-white text-white dark:text-[#151B1A] flex items-center justify-center text-[10px] pl-0.5">
                  <Play size={10} fill="currentColor" />
                </span>
                <span>How it works</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-[#E7E7E2] dark:border-[#22302b]">
              {[
                { icon: Search, title: "Real businesses", body: "From Google Maps, not bought lists" },
                { icon: ShieldCheck, title: "You approve every message", body: "Nothing is sent for you" },
                { icon: FileText, title: "Lead to invoice", body: "Clients, projects and billing included" },
              ].map(({ icon: Icon, title, body }) => (
                <div key={title} className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-full bg-[#EAE8E1] dark:bg-[#1a2420] text-[#151B1A] dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon size={14} />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-[#171918] dark:text-white">{title}</h4>
                    <p className="text-[11px] text-[#68717D] dark:text-[#9aa29e]">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: what the pipeline looks like (no numbers to invent) */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-[#E7E7E2] dark:border-[#22302b] bg-white dark:bg-[#151d1a] shadow-xl p-5 space-y-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#68717D] dark:text-[#9aa29e]">Your sales pipeline</p>
              <ol className="flex flex-wrap gap-2">
                {STAGES.map((s, i) => (
                  <li
                    key={s}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[#E7E7E2] dark:border-[#22302b] text-[#171918] dark:text-white bg-[#F8F6F0] dark:bg-[#0f1513]"
                  >
                    {i + 1}. {s}
                  </li>
                ))}
              </ol>
              <ul className="space-y-3 pt-2 border-t border-[#E7E7E2] dark:border-[#22302b]">
                {[
                  { icon: MapPin, title: "Discover", body: "Search a business type in a city; see who has no website." },
                  { icon: Gauge, title: "Audit", body: "Check HTTPS, the mobile tag and search basics on their live site." },
                  { icon: Send, title: "Reach out", body: "Draft, get it approved, send from your own email or WhatsApp." },
                ].map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-3 text-xs">
                    <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#25835B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Icon size={15} />
                    </span>
                    <span>
                      <span className="font-bold text-[#171918] dark:text-white block">{title}</span>
                      <span className="text-[#68717D] dark:text-[#9aa29e]">{body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
