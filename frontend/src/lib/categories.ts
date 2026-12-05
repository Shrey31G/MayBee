// The categories a market can carry, mirroring the API's list (the API is the
// source of truth for what's valid; this is for labels in the UI).
export const CATEGORY_LABELS: Record<string, string> = {
  elections: "Elections",
  politics: "Politics",
  sports: "Sports",
  culture: "Culture",
  crypto: "Crypto",
  commodities: "Commodities",
  weather: "Weather",
  economics: "Economics",
  mentions: "Mentions",
  finance: "Finance",
  companies: "Companies",
  "tech-science": "Tech & Science",
};

export const categoryLabel = (slug: string) => CATEGORY_LABELS[slug] ?? slug;

export const MAX_CATEGORIES = 3;
