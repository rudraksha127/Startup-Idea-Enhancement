/**
 * Compliance facts about this codebase, stated only where the code makes them true.
 * Each entry says what is in place and what is not, so the UI never shows a blanket "compliant".
 */
export interface ComplianceFact {
  id: string;
  label: string;
  inPlace: boolean;
  detail: string;
}

export function complianceFacts(): ComplianceFact[] {
  return [
    {
      id: "no_maps_scraping",
      label: "Google business data only via the official Places API",
      inPlace: true,
      detail: "Discovery calls Places API (New) with your key. Nothing scrapes Google Maps pages.",
    },
    {
      id: "no_outbound_sending",
      label: "No message can be sent from AgencyOS",
      inPlace: true,
      detail: "There is no email or WhatsApp send path yet, so nothing reaches a prospect without you.",
    },
    {
      id: "suppression_list",
      label: "Opt-out / suppression list (DPDP Act, TRAI TCCCPR)",
      inPlace: false,
      detail: "Not built yet. It must exist, and be checked before every send, before outreach is enabled.",
    },
    {
      id: "human_approval",
      label: "Human approval before outreach",
      inPlace: false,
      detail: "The approval queue for drafted messages is not built yet.",
    },
  ];
}
