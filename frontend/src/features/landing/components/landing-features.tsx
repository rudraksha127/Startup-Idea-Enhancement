import { Search, Send, MessageSquare, Briefcase, FileCode, BarChart3 } from "lucide-react";

const FEATURES = [
  {
    icon: Search,
    title: "Find Businesses",
    description: "Search Google Maps by business type and city. See ratings, websites and who has none, then add the promising ones as leads.",
  },
  {
    icon: Send,
    title: "Outreach You Approve",
    description: "Draft emails and WhatsApp messages from a lead's details. Nothing goes out until it is approved, and you send it yourself.",
  },
  {
    icon: MessageSquare,
    title: "Track Replies",
    description: "Log replies against each message. Opt-out wording puts the contact on your do-not-contact list automatically.",
  },
  {
    icon: Briefcase,
    title: "Convert to Clients",
    description: "Move leads through eight stages to Won, then turn them into a client and a project in one step, without duplicates.",
  },
  {
    icon: FileCode,
    title: "Projects and Packages",
    description: "Define your service packages and prices once, and start projects from them for each client.",
  },
  {
    icon: BarChart3,
    title: "Know Your Numbers",
    description: "Win rate, reply rate, revenue paid and outstanding, computed from your own records. Empty until you have data.",
  },
];

export function LandingFeatures() {
  return (
    <section id="solutions" className="py-20 bg-[#F8F6F0] dark:bg-[#0b0f0e] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EAE8E1] dark:bg-[#1a2420] border border-transparent dark:border-[#232f2a] text-xs font-bold text-[#171918] dark:text-[#e2e8f0] mb-3">
            What it does
          </div>
          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#171918] dark:text-white">
            From first search to paid invoice
          </h2>
          <p className="text-sm sm:text-base text-[#68717D] dark:text-[#94a3b8] mt-3">
            Everything a freelancer needs to find local clients and run the work, without a CRM, a spreadsheet and three other tools.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="p-6 rounded-xl bg-white dark:bg-[#151d1a] border border-[#E7E7E2] dark:border-[#22302b] shadow-2xs hover:shadow-xs hover:-translate-y-1 transition-all duration-200"
              >
                <div className="w-10 h-10 rounded-xl bg-[#F3F1EB] dark:bg-[#1a2420] text-[#151B1A] dark:text-emerald-400 flex items-center justify-center mb-4 border border-[#E7E7E2] dark:border-[#22302b]">
                  <Icon size={20} />
                </div>
                <h3 className="text-base font-bold text-[#171918] dark:text-white mb-2">{feat.title}</h3>
                <p className="text-xs sm:text-sm text-[#68717D] dark:text-[#94a3b8] leading-relaxed">{feat.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
