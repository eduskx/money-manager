// A small built-in list of well-known German merchants and the kind of
// budget column they belong to. Free, local, no data leaves the app: the
// fallback after rules and the plan (see autoCategorize).
//
// Columns are named freely ("Essen", "Lebensmittel", "Einkauf" …), so each
// category lists column-name stems in order of preference. A merchant is
// only assigned when exactly one column fits the first stem that fits at
// all. Client-safe: no Prisma.

import { normalizeMerchant } from "@/lib/transaction-rules";

type Category = {
  /** Merchant keys (see merchantKey) or their first word. */
  merchants: readonly string[];
  /** Column-name word starts, most specific first. */
  columns: readonly string[];
};

// Order matters where merchants overlap: the first list that names a key wins.
const CATEGORIES: readonly Category[] = [
  {
    merchants: ["amazon prime", "netflix", "spotify", "disney", "dazn", "audible", "youtube", "apple com", "icloud", "wow", "rtl", "joyn", "chatgpt", "openai", "adobe"],
    columns: ["abo", "streaming", "subscription", "vertrag"],
  },
  {
    merchants: ["rewe", "edeka", "lidl", "aldi", "penny", "netto", "kaufland", "norma", "tegut", "globus", "denns", "alnatura", "hit", "marktkauf", "nahkauf", "bio company", "basic", "famila", "combi"],
    columns: ["lebensmittel", "supermarkt", "essen", "einkauf", "groceries", "food", "haushalt"],
  },
  {
    merchants: ["dm drogerie", "dm", "rossmann", "muller", "budni"],
    columns: ["drogerie", "hygiene", "haushalt", "einkauf"],
  },
  {
    merchants: ["apotheke", "docmorris", "shop apotheke"],
    columns: ["gesundheit", "apotheke", "drogerie"],
  },
  {
    merchants: ["lieferando", "wolt", "uber eats", "mcdonalds", "burger king", "starbucks", "kfc", "subway", "dean david", "vapiano", "backwerk"],
    columns: ["restaurant", "essen gehen", "gastro", "ausgehen", "lieferdienst", "freizeit"],
  },
  {
    merchants: ["db", "deutsche bahn", "bvg", "mvg", "hvv", "vgn", "kvb", "rmv", "vrr", "flixbus", "flixtrain", "uber", "bolt", "free now", "tier", "lime", "voi", "share now", "miles", "sixt", "aral", "shell", "esso", "jet", "totalenergies", "total", "avia", "star", "agip", "parkhaus", "easypark", "park now"],
    columns: ["mobilitat", "verkehr", "transport", "auto", "tanken", "fahrt", "opnv", "bahn"],
  },
  {
    merchants: ["vodafone", "telekom", "telefonica", "o2", "congstar", "fraenk", "aldi talk", "1und1", "drillisch", "freenet", "klarmobil", "simyo", "blau"],
    columns: ["handy", "telefon", "internet", "vertrag", "fixkosten"],
  },
  {
    merchants: ["stadtwerke", "eon", "vattenfall", "enbw", "eprimo", "tibber", "octopus", "lichtblick", "rundfunk", "ard zdf"],
    columns: ["strom", "energie", "nebenkosten", "wohnen", "fixkosten"],
  },
  {
    merchants: ["allianz", "huk", "ergo", "axa", "debeka", "generali", "signal iduna", "devk", "check24", "barmenia", "gothaer", "wgv", "cosmos"],
    columns: ["versicherung", "vertrag", "fixkosten"],
  },
  {
    merchants: ["mcfit", "fitx", "urban sports", "john reed", "clever fit", "fitness first", "eggert", "gym"],
    columns: ["sport", "fitness", "freizeit", "abo"],
  },
  {
    merchants: ["zalando", "h m", "hm", "primark", "about you", "c a", "uniqlo", "deichmann", "zara", "tk maxx"],
    columns: ["kleidung", "shopping", "einkauf"],
  },
  // Marketplaces (Amazon, eBay, Otto, Temu, AliExpress) are left out on
  // purpose: they sell everything, from a Prime subscription to a gift, so
  // their name says nothing about the category (Edu's November, 2026-12-18).
  {
    merchants: ["ikea", "mediamarkt", "saturn", "obi", "hornbach", "bauhaus", "toom", "thalia"],
    columns: ["shopping", "einkauf", "haushalt"],
  },
];

function columnWords(name: string): string[] {
  return normalizeMerchant(name, Infinity)?.split(" ") ?? [];
}

/** Does the merchant key belong to this list entry? Whole key, or its first words. */
function keyMatches(key: string, merchant: string): boolean {
  return key === merchant || key.startsWith(`${merchant} `);
}

/**
 * The column a well-known merchant belongs to, or null (unknown merchant,
 * no fitting column, or two columns fit equally).
 */
export function columnForMerchant<T extends { name: string }>(
  key: string | null,
  columns: readonly T[],
): T | null {
  if (!key) return null;
  const category = CATEGORIES.find((c) => c.merchants.some((m) => keyMatches(key, m)));
  if (!category) return null;
  for (const stem of category.columns) {
    const stemWords = stem.split(" ");
    const fitting = columns.filter((col) => {
      const words = columnWords(col.name);
      return stemWords.every((s) => words.some((w) => w.startsWith(s)));
    });
    if (fitting.length === 1) return fitting[0];
    if (fitting.length > 1) return null;
  }
  return null;
}
