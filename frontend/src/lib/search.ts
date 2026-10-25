import type { SearchQuery } from "../ambient/types";

const ALIASES: Record<string, string> = {
  mobile: "phone", "mobile phone": "phone", cellphone: "phone", "cell phone": "phone",
  smartphone: "phone", iphone: "phone", phones: "phone",
  key: "keys", keychain: "keys", "key chain": "keys", "car keys": "keys",
  spectacles: "glasses", eyeglasses: "glasses", specs: "glasses",
  earphones: "earbuds", airpods: "earbuds", "ear buds": "earbuds",
  "tv remote": "remote", "remote control": "remote", remotes: "remote",
  rucksack: "backpack", "school bag": "backpack",
  wallets: "wallet", chargers: "charger", books: "book", bottles: "bottle",
  "asthma pump": "inhaler", "asthma inhaler": "inhaler",
};

export function canonicalLabel(value: string): string {
  const text = value.toLowerCase().trim().replace(/\s+/g, " ");
  return ALIASES[text] ?? text;
}

export interface ParsedSearch {
  query: SearchQuery;
  dateLabel: string | null;
  alias: string | null;
  error: string | null;
}

const utc = (date: Date) => date.toISOString().slice(0, 19).replace("T", " ");
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Deliberately small grammar. Unrecognized words remain literal search text. */
export function parseSearch(input: string, zoneNames: string[] = [], now = new Date()): ParsedSearch {
  let text = input.toLowerCase().trim().replace(/[?!.,]+$/g, "").replace(/\s+/g, " ");
  const query: SearchQuery = {};
  let dateLabel: string | null = null;
  let error: string | null = null;
  const dates = [...text.matchAll(/\b(day before yesterday|yesterday|today|this week|last week|\d{4}-\d{2}-\d{2})\b/g)];
  if (dates.length > 1) error = "Use one date at a time, such as yesterday or 2026-10-25.";
  if (dates.length === 1) {
    dateLabel = dates[0][0];
    let start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let days = 1;
    if (dateLabel === "yesterday") start.setDate(start.getDate() - 1);
    else if (dateLabel === "day before yesterday") start.setDate(start.getDate() - 2);
    else if (dateLabel === "this week" || dateLabel === "last week") {
      start.setDate(start.getDate() - (start.getDay() + 6) % 7 - (dateLabel === "last week" ? 7 : 0));
      days = 7;
    } else if (/^\d/.test(dateLabel)) {
      const [y, m, d] = dateLabel.split("-").map(Number);
      start = new Date(y, m - 1, d);
      if (start.getFullYear() !== y || start.getMonth() !== m - 1 || start.getDate() !== d) {
        error = "That date does not exist. Use YYYY-MM-DD.";
      }
    }
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    query.since = utc(start);
    query.until = utc(end);
    text = text.replace(dates[0][0], "").trim().replace(/\b(on|during|from)\s*$/, "").trim();
  }

  text = text
    .replace(/^(?:please\s+)?(?:where (?:is|are|was|were)|where did i (?:leave|put)|when (?:did i last see|was|were)|find|search for|show me)\s+/, "")
    .replace(/\s+last seen$/, "")
    .replace(/^what(?:'s| is| was| were)?\s+/, "");

  // Location prepositions keep "desk" (the object) distinct from "on my desk".
  const place = /\b(?:on|at|in|near)\s+(.+)$/.exec(text);
  if (place) {
    const requested = place[1].trim();
    const bare = requested.replace(/^(?:my|the|a)\s+/, "");
    const exact = zoneNames.filter((z) => z.toLowerCase() === requested);
    const matches = exact.length ? exact : zoneNames.filter((z) => z.toLowerCase().replace(/^(?:my|the|a)\s+/, "") === bare);
    if (matches.length > 1) error = `More than one place matches “${bare}”. Use its full zone name.`;
    query.zone = matches[0] ?? bare;
    text = text.slice(0, place.index).trim();
  } else {
    // A full saved zone name can be searched on its own.
    const named = zoneNames.find((z) => new RegExp(`^${escapeRegex(z.toLowerCase())}$`).test(text));
    if (named) { query.zone = named; text = ""; }
  }
  text = text.replace(/^(?:my|the|a|an)\s+/, "").trim();
  if (/^(?:everything|anything|objects|items|things|seen)?$/.test(text)) text = "";
  const label = canonicalLabel(text);
  if (label) query.label = label;
  if (!query.label && !query.zone && !dateLabel) error = "Enter an object, a named place, or a date.";
  return { query, dateLabel, alias: text && label !== text ? text : null, error };
}
