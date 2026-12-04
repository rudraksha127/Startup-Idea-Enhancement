/** Ground rules of the product. Statements about how it works, not performance claims. */
const RULES = [
  { value: "Google", label: "Businesses come from the official Places API; no scraping" },
  { value: "You", label: "approve every message and send it yourself" },
  { value: "Opt-outs", label: "are checked before every message moves forward" },
  { value: "₹", label: "Invoices, payments and revenue in your own records" },
];

export function LandingMetrics() {
  return (
    <section id="principles" className="border-y border-[#E7E7E2] dark:border-[#22302b] bg-[#F3F1EB] dark:bg-[#111715] transition-colors py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
          {RULES.map((r) => (
            <div key={r.value}>
              <div className="font-serif text-2xl sm:text-3xl font-bold text-[#171918] dark:text-white">{r.value}</div>
              <div className="text-xs text-[#68717D] dark:text-[#9aa29e] font-medium mt-1 max-w-[16rem] mx-auto">{r.label}</div>
            </div>
          ))}
        </div>
        <p className="text-center text-[11px] text-[#828a84] dark:text-gray-400 mt-8">
          Built with Next.js, Express and Supabase Postgres. Business data from Google Places API (New).
        </p>
      </div>
    </section>
  );
}
