import { downloadCsv } from "@/features/business/csv";

export interface IndustryOption {
  slug: string;
  label: string;
  defaultQuery: string;
  subcategories: readonly string[];
  pinColor: string;
}

export const INDUSTRIES: readonly IndustryOption[] = [
  {
    slug: "gyms",
    label: "Gyms & Fitness",
    defaultQuery: "gym",
    subcategories: ["Gyms", "Fitness centres", "CrossFit studios", "Yoga studios", "Personal training", "Sports academies"],
    pinColor: "#10B981",
  },
  {
    slug: "food",
    label: "Food & Hospitality",
    defaultQuery: "restaurant",
    subcategories: ["Restaurants", "Cafes", "Coffee shops", "Bakeries", "Cloud kitchens", "Fast-food", "Hotels", "Resorts"],
    pinColor: "#F97316",
  },
  {
    slug: "healthcare",
    label: "Healthcare",
    defaultQuery: "clinic",
    subcategories: ["Clinics", "Dental clinics", "Hospitals", "Diagnostic labs", "Physiotherapy", "Eye clinics", "Skin clinics"],
    pinColor: "#3B82F6",
  },
  {
    slug: "beauty",
    label: "Beauty & Personal Care",
    defaultQuery: "salon",
    subcategories: ["Salons", "Beauty parlours", "Spas", "Nail studios", "Hair studios", "Makeup artists"],
    pinColor: "#EC4899",
  },
  {
    slug: "jewellery",
    label: "Jewellery & Luxury",
    defaultQuery: "jewellery",
    subcategories: ["Jewellery shops", "Gold retailers", "Diamond retailers", "Watch shops", "Luxury boutiques"],
    pinColor: "#EAB308",
  },
  {
    slug: "retail",
    label: "Retail & Electronics",
    defaultQuery: "electronics",
    subcategories: ["Electronics", "Mobile shops", "Computers", "Furniture", "Fashion", "Clothing", "Home decor"],
    pinColor: "#6366F1",
  },
  {
    slug: "real-estate",
    label: "Real Estate",
    defaultQuery: "real estate",
    subcategories: ["Property dealers", "Real estate agencies", "Builders", "Developers", "Rental agencies"],
    pinColor: "#0EA5E9",
  },
  {
    slug: "education",
    label: "Education",
    defaultQuery: "coaching",
    subcategories: ["Coaching institutes", "Schools", "Colleges", "Training centres", "Skill development"],
    pinColor: "#8B5CF6",
  },
  {
    slug: "industrial",
    label: "Industrial & B2B",
    defaultQuery: "manufacturer",
    subcategories: ["Manufacturers", "Distributors", "Wholesalers", "Industrial suppliers", "Engineering", "Logistics"],
    pinColor: "#64748B",
  },
];

export interface ExploredBusinessDto {
  id: string;
  source: "OpenStreetMap" | "Google Places";
  osmId: string | null;
  googlePlaceId: string | null;
  name: string;
  categorySlug: string | null;
  categoryLabel: string;
  typeLabel: string | null;
  address: string | null;
  city: string;
  location: { lat: number; lng: number } | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  googleMapsUrl: string | null;
  businessStatus: string | null;
  openingHours?: string | null;
  alreadyLead: boolean;
  leadId: string | null;
  qualification: {
    score: number;
    priority: "High Priority" | "Medium Priority" | "Low Priority" | "Needs Review";
    breakdown: {
      industryRelevance: number;
      serviceFit: number;
      digitalOpportunity: number;
      infoCompleteness: number;
      contactAccessibility: number;
      evidenceConfidence: number;
    };
    verifiedObservations: string[];
    missingInfo: string[];
    aiHypotheses: string[];
    requiresManualVerification: string[];
  };
  icp?: {
    isExcludedChain: boolean;
    matchedBrand: string | null;
    chainReason: string | null;
    contactable: boolean;
    conversionFitScore: number;
    conversionTier: "High-Convert SMB" | "Reachable SMB" | "Research Needed" | "Excluded Chain";
  };
  serviceRecommendations: Array<{
    id: string | null;
    name: string;
    category: string;
    basePrice: number | null;
    inCatalog: boolean;
    reason: string;
  }>;
  checkedAt: string;
}

export interface EnrichPreviewDto {
  website: string;
  audit: {
    performanceScore: number;
    seoScore: number;
    accessibilityScore: number;
    mobileScore: number;
    overallScore: number;
    opportunityScore: number;
    detectedTech: string;
    dataMode: "live_html" | "no_website" | "unreachable";
    issues: Array<{ type: "critical" | "warning" | "passed"; title: string; detail: string }>;
  };
  contacts: Array<{
    kind: "email" | "phone";
    value: string;
    display: string;
    whatsapp: boolean;
    roleAddress: boolean;
  }>;
  aiPitch: string;
  aiMetrics: {
    mode: string;
    provider: string;
    model: string;
    tokensUsed: number;
    durationMs: number;
  };
  checkedAt: string;
}

export function downloadProspectsCsv(filename: string, items: ExploredBusinessDto[]) {
  const headers = ["Name", "Category", "City", "Address", "Phone", "Email", "Website", "Rating", "Reviews", "Score", "Priority", "Source", "Status"];
  const rows = items.map((p) => [
    p.name,
    p.categoryLabel,
    p.city,
    p.address ?? "",
    p.phone ?? "",
    p.email ?? "",
    p.website ?? "",
    p.rating !== null ? p.rating.toFixed(1) : "",
    p.reviewCount ?? "",
    p.qualification.score,
    p.qualification.priority,
    p.source,
    p.alreadyLead ? "In CRM" : "Discovered",
  ]);
  downloadCsv(filename, headers, rows);
}
