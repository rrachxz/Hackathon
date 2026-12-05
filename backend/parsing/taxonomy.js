/**
 * taxonomy.js - keyword -> canonical category mapping shared by the fallback
 * parser and the matcher. Pure string work, no model, no network.
 *
 * The parsedSpec contract intentionally has no `category` field, so the matcher
 * derives the category from the free-text product whenever it needs one.
 */

export const CATEGORIES = Object.freeze([
  'paper cups',
  'paper packaging',
  'paper bags',
  'garments',
  'plastic containers',
]);

// Order matters: more specific phrases are tested first.
const RULES = [
  { category: 'plastic containers', re: /\b(plastic|plastik|pp|pet)\b.*\b(container|containers|bekas|box|kotak|cup|food)\b|\b(food container|bekas makanan|container plastik)\b/ },
  { category: 'garments', re: /\b(t-?shirts?|tshirts?|shirts?|polos?|apparel|garments?|clothing|baju|kemeja|uniform|seragam)\b/ },
  { category: 'paper bags', re: /\b(paper bag|paper bags|kraft bag|shopping bag|gift bag|beg kertas|beg kertas|paper carrier)\b/ },
  { category: 'paper packaging', re: /\b(box|boxes|carton|cartons|mailer|packaging|kotak|corrugated|rigid box)\b/ },
  { category: 'paper cups', re: /\b(cup|cups|papercup|cawan|gelas|cawan kertas|kopi)\b/ },
];

/**
 * Detect the listing category mentioned in a free-text product/spec.
 * @returns {string|null} canonical category or null (never guessed)
 */
export function detectCategory(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  for (const rule of RULES) {
    if (rule.re.test(t)) return rule.category;
  }
  return null;
}

// Material extraction, used to build a readable canonical product name.
const MATERIALS = [
  { re: /\b(kraft|brown)\b/, label: 'kraft paper' },
  { re: /\bwhite (paper|card)\b|\bwhite cup\b/, label: 'white paper' },
  { re: /\b(corrugated)\b/, label: 'corrugated' },
  { re: /\b(art paper|art card|coated)\b/, label: 'art paper' },
  { re: /\b(cotton|kapas)\b/, label: 'cotton' },
  { re: /\b(pp|polypropylene)\b/, label: 'PP plastic' },
];

export function detectMaterial(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  for (const m of MATERIALS) {
    if (m.re.test(t)) return m.label;
  }
  return /\bpaper\b|\bkertas\b/.test(t) ? 'paper' : null;
}

export function normalizeCategory(value) {
  if (!value) return null;
  const t = String(value).toLowerCase().trim();
  if (CATEGORIES.includes(t)) return t;
  return detectCategory(t);
}
