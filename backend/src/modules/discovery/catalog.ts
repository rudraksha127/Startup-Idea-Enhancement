import type { TemplateRecord } from "../../infrastructure/persistence/records.js";

export interface IndustryCategorySpec {
  slug: string;
  label: string;
  defaultQuery: string;
  subcategories: readonly string[];
  keywords: readonly string[];
  pinColor: string;
  fallbackServices: readonly string[];
}

export const INDUSTRY_CATALOG: readonly IndustryCategorySpec[] = [
  {
    slug: "gyms",
    label: "Gyms & Fitness",
    defaultQuery: "gym",
    subcategories: ["Gyms", "Fitness centres", "CrossFit studios", "Yoga studios", "Personal training studios", "Sports academies"],
    keywords: ["gym", "fitness", "crossfit", "yoga", "personal training", "sports academy", "fitness_centre", "sports_centre"],
    pinColor: "#10B981",
    fallbackServices: [
      "Gym management website",
      "Membership management system",
      "Appointment & trial class booking",
      "CRM implementation",
      "Payment integration",
      "WhatsApp renewal automation",
    ],
  },
  {
    slug: "food",
    label: "Food & Hospitality",
    defaultQuery: "restaurant",
    subcategories: ["Restaurants", "Cafes", "Coffee shops", "Bakeries", "Cloud kitchens", "Fast-food outlets", "Sweet shops", "Hotels", "Resorts"],
    keywords: ["restaurant", "cafe", "coffee", "bakery", "cloud kitchen", "fast food", "fast_food", "sweet", "hotel", "resort", "dhaba", "pastry", "confectionery"],
    pinColor: "#F97316",
    fallbackServices: [
      "Restaurant & cafe website",
      "Digital QR menu",
      "Online ordering workflow",
      "Table reservations",
      "Customer loyalty system",
    ],
  },
  {
    slug: "healthcare",
    label: "Healthcare",
    defaultQuery: "clinic",
    subcategories: ["Clinics", "Dental clinics", "Hospitals", "Diagnostic laboratories", "Physiotherapy centres", "Eye clinics", "Skin clinics", "Wellness centres"],
    keywords: ["clinic", "dental", "dentist", "hospital", "diagnostic", "laboratory", "physiotherapy", "physiotherapist", "eye clinic", "skin clinic", "wellness", "doctor", "pharmacy", "healthcare"],
    pinColor: "#3B82F6",
    fallbackServices: [
      "Clinic & practice website",
      "Online appointment booking",
      "Patient enquiry workflow",
      "Clinic CRM & follow-up reminders",
    ],
  },
  {
    slug: "beauty",
    label: "Beauty & Personal Care",
    defaultQuery: "salon",
    subcategories: ["Salons", "Beauty parlours", "Spas", "Nail studios", "Hair studios", "Makeup artists"],
    keywords: ["salon", "beauty", "parlour", "parlor", "spa", "nail studio", "hair studio", "hairdresser", "barber", "makeup", "massage"],
    pinColor: "#EC4899",
    fallbackServices: [
      "Salon booking website",
      "Appointment scheduling",
      "Service catalogue & packages",
      "WhatsApp booking reminders",
    ],
  },
  {
    slug: "jewellery",
    label: "Jewellery & Luxury",
    defaultQuery: "jewellery",
    subcategories: ["Jewellery shops", "Gold retailers", "Diamond retailers", "Watch shops", "Luxury boutiques"],
    keywords: ["jewellery", "jewelry", "jeweller", "gold", "diamond", "watch", "luxury", "boutique"],
    pinColor: "#EAB308",
    fallbackServices: [
      "Ecommerce storefront",
      "Digital product catalogue",
      "Bridal consultation booking",
      "High-value lead CRM",
    ],
  },
  {
    slug: "retail",
    label: "Retail & Electronics",
    defaultQuery: "electronics",
    subcategories: ["Electronics retailers", "Mobile shops", "Computer retailers", "Furniture stores", "Fashion outlets", "Clothing stores", "Home decor stores", "Appliance retailers"],
    keywords: ["electronics", "mobile", "computer", "laptop", "furniture", "fashion", "clothing", "clothes", "home decor", "appliance", "shoes", "supermarket", "optician"],
    pinColor: "#6366F1",
    fallbackServices: [
      "Ecommerce website",
      "Searchable product catalogue",
      "Enquiry & repair tracking",
      "Customer support automation",
    ],
  },
  {
    slug: "real-estate",
    label: "Real Estate",
    defaultQuery: "real estate",
    subcategories: ["Property dealers", "Real estate agencies", "Builders", "Developers", "Commercial property consultants", "Rental agencies"],
    keywords: ["real estate", "property", "estate_agent", "builder", "developer", "commercial property", "rental"],
    pinColor: "#0EA5E9",
    fallbackServices: [
      "Property listing portal",
      "Lead management CRM",
      "Site visit scheduling",
      "WhatsApp enquiry automation",
    ],
  },
  {
    slug: "education",
    label: "Education",
    defaultQuery: "coaching",
    subcategories: ["Coaching institutes", "Schools", "Colleges", "Training centres", "Skill development institutes"],
    keywords: ["coaching", "school", "college", "training", "skill development", "institute", "academy", "tuition", "kindergarten"],
    pinColor: "#8B5CF6",
    fallbackServices: [
      "Institute admissions portal",
      "Course catalogue & enquiry forms",
      "Student lead follow-up CRM",
      "Counseling slot booking",
    ],
  },
  {
    slug: "industrial",
    label: "Industrial & B2B",
    defaultQuery: "manufacturer",
    subcategories: ["Manufacturers", "Distributors", "Wholesalers", "Industrial suppliers", "Engineering companies", "Logistics companies"],
    keywords: ["manufacturer", "distributor", "wholesaler", "industrial", "engineering", "logistics", "factory", "company"],
    pinColor: "#64748B",
    fallbackServices: [
      "B2B corporate website",
      "Product specification catalogue",
      "RFQ & dealer enquiry portal",
      "B2B pipeline CRM",
    ],
  },
];

export function findIndustryBySlugOrQuery(input?: string | null): IndustryCategorySpec | null {
  if (!input) return null;
  const q = input.trim().toLowerCase();
  if (!q) return null;
  return (
    INDUSTRY_CATALOG.find((c) => c.slug === q || c.label.toLowerCase() === q) ??
    INDUSTRY_CATALOG.find((c) => c.keywords.some((k) => q.includes(k))) ??
    null
  );
}

export interface ScoreBreakdown {
  industryRelevance: number; // /20
  serviceFit: number; // /25
  digitalOpportunity: number; // /20
  infoCompleteness: number; // /15
  contactAccessibility: number; // /10
  evidenceConfidence: number; // /10
}

export type PriorityBucket = "High Priority" | "Medium Priority" | "Low Priority" | "Needs Review";

export interface ServiceRecommendationItem {
  id: string | null;
  name: string;
  category: string;
  basePrice: number | null;
  inCatalog: boolean;
  reason: string;
}

export interface ProspectQualification {
  score: number;
  priority: PriorityBucket;
  breakdown: ScoreBreakdown;
  verifiedObservations: string[];
  missingInfo: string[];
  aiHypotheses: string[];
  requiresManualVerification: string[];
}

export function matchServicePackages(
  industry: IndustryCategorySpec | null,
  rawType: string | null,
  orgPackages: TemplateRecord[],
  hasWebsite: boolean
): ServiceRecommendationItem[] {
  const tokens = [
    ...(industry ? [industry.slug, industry.label.toLowerCase(), ...industry.keywords] : []),
    ...(rawType ? rawType.toLowerCase().split(/\s+/) : []),
  ];

  const matchedCatalog = orgPackages
    .map((pkg) => {
      const hay = `${pkg.name} ${pkg.category} ${pkg.description ?? ""}`.toLowerCase();
      const hits = tokens.filter((t) => t.length >= 3 && hay.includes(t)).length;
      return { pkg, hits };
    })
    .sort((a, b) => b.hits - a.hits);

  const catalogHits = matchedCatalog.filter((m) => m.hits > 0).slice(0, 3);
  if (catalogHits.length > 0) {
    return catalogHits.map(({ pkg }) => ({
      id: pkg.templateId,
      name: pkg.name,
      category: pkg.category,
      basePrice: Number(pkg.basePrice ?? 0),
      inCatalog: true,
      reason: `Matched from AgencyOS service catalogue (${pkg.category})`,
    }));
  }

  // If the org has packages defined, include up to 2 general packages honestly rather than hiding them.
  if (orgPackages.length > 0) {
    return orgPackages.slice(0, 2).map((pkg) => ({
      id: pkg.templateId,
      name: pkg.name,
      category: pkg.category,
      basePrice: Number(pkg.basePrice ?? 0),
      inCatalog: true,
      reason: "Available in your AgencyOS service catalogue (verify fit)",
    }));
  }

  // Org has not configured service packages yet; mark clearly as suggested (not in catalog).
  const suggestions = industry?.fallbackServices ?? [
    hasWebsite ? "Website conversion & SEO optimization" : "Business website & enquiry capture",
    "Lead capture & CRM automation",
  ];
  return suggestions.slice(0, 3).map((name) => ({
    id: null,
    name,
    category: industry?.label ?? (rawType || "General"),
    basePrice: null,
    inCatalog: false,
    reason: "Suggested service angle (add to Service Packages to price & apply)",
  }));
}

export function qualifyProspect(params: {
  name: string;
  category: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  hasCoordinates: boolean;
  source: "OpenStreetMap" | "Google Places";
  matchedServices: ServiceRecommendationItem[];
}): ProspectQualification {
  const industry = findIndustryBySlugOrQuery(params.category);
  const verifiedObservations: string[] = [];
  const missingInfo: string[] = [];
  const aiHypotheses: string[] = [];
  const requiresManualVerification: string[] = [];

  verifiedObservations.push(`Listed on ${params.source} as "${params.name}"${params.category ? ` (${params.category})` : ""}`);
  if (params.address) verifiedObservations.push(`Address listed: ${params.address}`);
  else missingInfo.push("Street address unavailable in source listing");

  if (params.website) verifiedObservations.push(`Website listed: ${params.website}`);
  else missingInfo.push("No official website listed on source");

  if (params.phone) verifiedObservations.push(`Public phone listed: ${params.phone}`);
  else missingInfo.push("Phone number unavailable on source listing");

  if (params.email) verifiedObservations.push(`Public email listed: ${params.email}`);
  else missingInfo.push("Email unavailable on source listing");

  if (params.rating !== null) {
    verifiedObservations.push(
      `Source rating ${params.rating.toFixed(1)}/5${params.reviewCount !== null ? ` (${params.reviewCount} reviews)` : ""}`
    );
  } else if (params.source === "OpenStreetMap") {
    missingInfo.push("Ratings and reviews are not provided by OpenStreetMap");
  } else {
    missingInfo.push("No rating listed on source");
  }

  // Hypotheses — explicitly labeled as potential opportunities, never confirmed internal issues.
  if (!params.website) {
    aiHypotheses.push("Potential opportunity: no public website listed — evaluate website & digital lead-capture fit.");
    requiresManualVerification.push("Confirm whether the business operates under another domain or social profile before pitching.");
  } else {
    aiHypotheses.push("Potential opportunity: website listed — run a live Website Audit to check mobile responsiveness, SEO, and enquiry forms.");
  }
  if (industry) {
    aiHypotheses.push(`Potential fit for ${industry.label} workflows (${params.matchedServices[0]?.name ?? "digital presence"}).`);
  }
  if (!params.phone && !params.email) {
    requiresManualVerification.push("Locate public contact details via website contact check or manual listing review.");
  }

  // Score breakdown (/100)
  const industryRelevance = industry ? 18 : params.category ? 12 : 6;
  const inCatalogHits = params.matchedServices.filter((s) => s.inCatalog).length;
  const serviceFit = inCatalogHits > 0 ? Math.min(25, 16 + inCatalogHits * 3) : industry ? 16 : 10;
  const digitalOpportunity = !params.website ? 18 : 11; // Higher digital gap signal when no website listed; website still needs audit
  const infoFields = [params.address, params.category, params.hasCoordinates ? "geo" : null].filter(Boolean).length;
  const infoCompleteness = Math.min(15, infoFields * 5);
  const contactAccessibility = (params.phone ? 5 : 0) + (params.email ? 3 : 0) + (params.website ? 2 : 0);
  const evidenceConfidence =
    (params.hasCoordinates ? 4 : 1) +
    (params.address ? 3 : 0) +
    (params.source === "Google Places" && params.rating !== null ? 3 : params.website || params.phone ? 3 : 1);

  const breakdown: ScoreBreakdown = {
    industryRelevance,
    serviceFit,
    digitalOpportunity,
    infoCompleteness,
    contactAccessibility,
    evidenceConfidence: Math.min(10, evidenceConfidence),
  };

  const score = Math.min(
    100,
    breakdown.industryRelevance +
      breakdown.serviceFit +
      breakdown.digitalOpportunity +
      breakdown.infoCompleteness +
      breakdown.contactAccessibility +
      breakdown.evidenceConfidence
  );

  const priority: PriorityBucket =
    score >= 80 ? "High Priority" : score >= 60 ? "Medium Priority" : score >= 40 ? "Low Priority" : "Needs Review";

  return {
    score,
    priority,
    breakdown,
    verifiedObservations,
    missingInfo,
    aiHypotheses,
    requiresManualVerification,
  };
}
