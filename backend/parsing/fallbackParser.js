/**
 * fallbackParser.js - rule-based extraction with NO network, NO model.
 *
 * Runs when there is no LLM key, the LLM times out, or its output is unusable.
 * It produces exactly the same parsedSpec shape as the LLM path. Anything the
 * regexes cannot find is returned as null / status "missing" / confidence "none".
 * It never fills a gap with a "sensible" default.
 */

import { PORT_TO_COUNTRY } from '../../src/config/scoringWeights.js';
import { detectCategory, detectMaterial } from './taxonomy.js';

const NUMBER_WORDS = {
  satu: 1, one: 1, dua: 2, two: 2, tiga: 3, three: 3, empat: 4, four: 4,
  lima: 5, five: 5, enam: 6, six: 6, tujuh: 7, seven: 7, lapan: 8, delapan: 8, eight: 8,
  sembilan: 9, nine: 9, sepuluh: 10, ten: 10, sebelas: 11, eleven: 11, dua_belas: 12, twelve: 12,
};

const PORT_DISPLAY = {
  'port klang': 'Port Klang',
  penang: 'Penang',
  'johor port': 'Johor Port',
  'pasir gudang': 'Pasir Gudang',
  'tanjung pelepas': 'Tanjung Pelepas',
  'kota kinabalu': 'Kota Kinabalu',
  chittagong: 'Chittagong',
  mongla: 'Mongla',
  dhaka: 'Dhaka',
  singapore: 'Singapore',
  'tanjung priok': 'Tanjung Priok',
  'laem chabang': 'Laem Chabang',
};

const COUNTRY_WORDS = {
  malaysia: 'Malaysia',
  bangladesh: 'Bangladesh',
  singapore: 'Singapore',
  indonesia: 'Indonesia',
  thailand: 'Thailand',
  china: 'China',
  india: 'India',
  vietnam: 'Vietnam',
  // Outside the corridor: recognised so the matcher can reject them cleanly
  // instead of pretending the destination was never mentioned.
  germany: 'Germany',
  netherlands: 'Netherlands',
  'united states': 'United States',
  usa: 'United States',
  'united kingdom': 'United Kingdom',
  uk: 'United Kingdom',
  australia: 'Australia',
  japan: 'Japan',
  'south korea': 'South Korea',
  uae: 'United Arab Emirates',
};

/** Build the canonical {value, confidence, status} wrapper. */
function field(value, confidence = 'high') {
  if (value === null || value === undefined || value === '') {
    return { value: null, confidence: 'none', status: 'missing' };
  }
  return { value, confidence, status: 'ok' };
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function toNumber(value) {
  if (value === null || value === undefined) return null;
  const n = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

// ---------------------------------------------------------------- quantity
const QUANTITY_UNIT_EXCLUDE = new Set([
  'oz', 'ml', 'cl', 'cm', 'mm', 'g', 'gram', 'grams', 'kg',
  'sen', 'rm', 'myr', 'usd', 'ringgit', 'dollar', 'dollars', '$',
  'day', 'days', 'week', 'weeks', 'hari', 'minggu', 'bulan', 'month', 'months',
  'colour', 'colour:', 'colors', 'colors:', 'color', 'warna', '%',
]);

export function extractQuantity(text) {
  const t = String(text ?? '').toLowerCase();

  const re = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([a-z%$]*)/g;
  let match;
  while ((match = re.exec(t)) !== null) {
    const raw = match[1];
    const unit = (match[2] ?? '').toLowerCase();
    const value = toNumber(raw);
    if (value === null) continue;
    if (unit === 'k' || unit === 'ribu') return Math.round(value * 1000);
    if (QUANTITY_UNIT_EXCLUDE.has(unit)) continue;
    // A bare decimal like "0.35" is almost always a price, not a quantity.
    if (!raw.includes(',') && raw.includes('.') && value < 100) continue;
    // Ignore short numbers that are part of a dimension string (30x20x15).
    const after = t.slice(match.index + match[0].length, match.index + match[0].length + 3);
    if (/^x\d/.test(after)) continue;
    return Math.round(value);
  }

  const wordMatch = t.match(/(satu|dua|tiga|empat|lima|enam|tujuh|lapan|delapan|sembilan|sepuluh)\s*ribu/);
  if (wordMatch) return NUMBER_WORDS[wordMatch[1]] * 1000;

  const kMatch = t.match(/(\d+(?:\.\d+)?)\s*k\b/);
  if (kMatch) return Math.round(Number(kMatch[1]) * 1000);

  return null;
}

// ---------------------------------------------------------------- lead time
export function extractLeadTimeDays(text) {
  const t = String(text ?? '').toLowerCase();
  const re = /(\d+(?:\.\d+)?|satu|dua|tiga|empat|lima|enam|tujuh|lapan|delapan|sembilan|sepuluh|sebelas|dua belas|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(weeks?|minggu|months?|bulan|days?|hari)\b/;
  const m = t.match(re);
  if (!m) return null;
  const raw = m[1];
  const n = Number.isFinite(Number(raw)) ? Number(raw) : NUMBER_WORDS[raw] ?? NUMBER_WORDS[raw.replace(/\s+/g, '_')];
  if (!Number.isFinite(n)) return null;
  const unit = m[2];
  if (/^(weeks?|minggu)$/.test(unit)) return Math.round(n * 7);
  if (/^(months?|bulan)$/.test(unit)) return Math.round(n * 30);
  return Math.round(n);
}

// ---------------------------------------------------------------- price
export function extractPrice(text) {
  const t = String(text ?? '').toLowerCase();

  // "40 sen a cup" -> MYR 0.40
  const sen = t.match(/(\d+(?:\.\d+)?)\s*sen\b/);
  if (sen) return { value: Number((Number(sen[1]) / 100).toFixed(4)), currency: 'MYR', confidence: 'high' };

  // "RM 0.90" / "MYR0.90" / "ringgit 2.50"
  const prefixed = t.match(/(rm|myr|ringgit|usd|us\$|\$|bdt|taka|cny|rmb|yuan|inr|rs)\s*(\d+(?:\.\d+)?)/);
  if (prefixed) {
    const map = { rm: 'MYR', myr: 'MYR', ringgit: 'MYR', usd: 'USD', 'us$': 'USD', $: 'USD', bdt: 'BDT', taka: 'BDT', cny: 'CNY', rmb: 'CNY', yuan: 'CNY', inr: 'INR', rs: 'INR' };
    return { value: Number(prefixed[2]), currency: map[prefixed[1]] ?? null, confidence: 'high' };
  }

  // "0.90 RM" / "1.20 usd per bag"
  const suffixed = t.match(/(\d+(?:\.\d+)?)\s*(rm|myr|ringgit|usd|dollars?|bdt|taka|cny|rmb|yuan|inr|rupees?)\b/);
  if (suffixed) {
    const map = { rm: 'MYR', myr: 'MYR', ringgit: 'MYR', usd: 'USD', dollar: 'USD', dollars: 'USD', bdt: 'BDT', taka: 'BDT', cny: 'CNY', rmb: 'CNY', yuan: 'CNY', inr: 'INR', rupee: 'INR', rupees: 'INR' };
    return { value: Number(suffixed[1]), currency: map[suffixed[2]] ?? null, confidence: 'high' };
  }

  // A bare number after a budget word cannot be interpreted without a currency,
  // so we report the currency (if named) and leave the price missing.
  return { value: null, currency: null, confidence: 'none' };
}

export function extractCurrency(text) {
  const t = String(text ?? '').toLowerCase();
  if (/\b(rm|myr|ringgit)\b|sen\b/.test(t)) return 'MYR';
  if (/\b(usd|us\$|dollars?)\b|\$\s*\d/.test(t)) return 'USD';
  if (/\b(bdt|taka)\b/.test(t)) return 'BDT';
  if (/\b(cny|rmb|yuan)\b/.test(t)) return 'CNY';
  if (/\b(inr|rupees?)\b/.test(t)) return 'INR';
  return null;
}

// ---------------------------------------------------------------- product
export function extractProduct(text) {
  const category = detectCategory(text);
  if (!category) return { value: null, category: null, confidence: 'none' };

  const t = String(text ?? '').toLowerCase();
  const material = detectMaterial(text);
  let noun;
  switch (category) {
    case 'paper cups':
      noun = /\b(coffee|kopi)\b/.test(t) ? 'coffee cup' : 'paper cup';
      break;
    case 'paper packaging':
      noun = /\bmailer\b/.test(t) ? 'mailer box' : /\bcarton\b|\bcorrugated\b/.test(t) ? 'carton box' : 'packaging box';
      break;
    case 'paper bags':
      noun = 'paper bag';
      break;
    case 'garments':
      noun = /\bpolo\b/.test(t) ? 'polo shirt' : /\bt-?shirt\b/.test(t) ? 't-shirt' : 'garment';
      break;
    case 'plastic containers':
      noun = 'plastic container';
      break;
    default:
      noun = category;
  }

  const materialTokens = material ? material.split(' ') : [];
  const nounHasMaterial = materialTokens.some((token) => token.length >= 3 && noun.includes(token));
  const value = cap(material && !nounHasMaterial ? `${material} ${noun}` : noun);

  return { value, category, confidence: 'high' };
}

// ---------------------------------------------------------------- size / wall / finish
export function extractSize(text) {
  const t = String(text ?? '').toLowerCase();
  const vol = t.match(/(\d+(?:\.\d+)?)\s*(oz|ml|cl)\b/);
  if (vol) return `${vol[1]}${vol[2]}`;
  const dim = t.match(/(\d+\s*x\s*\d+(?:\s*x\s*\d+)?\s*(?:cm|mm|inch|in)\b)/);
  if (dim) return dim[1].replace(/\s+/g, '');
  return null;
}

export function extractWallType(text) {
  const t = String(text ?? '').toLowerCase();
  if (/double[\s-]?wall|dinding berganda/.test(t)) return 'double wall';
  if (/single[\s-]?wall|dinding tunggal/.test(t)) return 'single wall';
  if (/ripple/.test(t)) return 'ripple wall';
  return null;
}

export function extractFinish(text) {
  const t = String(text ?? '').toLowerCase();
  if (/glossy|kilat/.test(t)) return 'glossy';
  if (/matte/.test(t)) return 'matte';
  if (/uncoated/.test(t)) return 'uncoated';
  if (/foil/.test(t)) return 'foil stamped';
  return null;
}

// ---------------------------------------------------------------- customisation
const COLOUR_WORDS = {
  one: 1, single: 1, satu: 1, two: 2, dua: 2, three: 3, tiga: 3,
  four: 4, empat: 4, five: 5, lima: 5, six: 6, enam: 6,
};

const COLOUR_LABEL = { 1: 'Single', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six' };

function colourPrintLabel(n) {
  if (!n) return 'Logo print';
  const label = COLOUR_LABEL[n] ?? String(n);
  return `${label}-colour logo print`;
}

export function extractCustomisation(text) {
  const t = String(text ?? '').toLowerCase();
  const prints = /print|cetak|logo|brand|embroid|sulam/.test(t);
  if (!prints) return { value: null, colours: null };

  const colourMatch = t.match(/(\d+|one|single|satu|two|dua|three|tiga|four|empat|five|lima|six|enam)\s*[-\s]?(colours?|colors?|warna)/);
  let colours = null;
  if (colourMatch) {
    colours = Number.isFinite(Number(colourMatch[1])) ? Number(colourMatch[1]) : COLOUR_WORDS[colourMatch[1]] ?? null;
  }

  let value = colourPrintLabel(colours);

  // "two-colour" spelled with a word before the hyphen also counts.
  if (!colours) {
    const hyphen = t.match(/(one|single|two|dua|three|tiga|four|empat|five|lima|six|enam)[-\s](colou?r)\b/);
    if (hyphen) {
      const n = COLOUR_WORDS[hyphen[1]];
      colours = n;
      value = colourPrintLabel(n);
    }
  }

  return { value, colours };
}

// ---------------------------------------------------------------- destination
export function extractDestination(text) {
  const t = String(text ?? '').toLowerCase();

  for (const portKey of Object.keys(PORT_TO_COUNTRY)) {
    if (t.includes(portKey)) {
      return { port: PORT_DISPLAY[portKey] ?? cap(portKey), country: PORT_TO_COUNTRY[portKey] };
    }
  }
  // Malay spelling "pelabuhan klang" is the same port as Port Klang.
  if (/pelabuhan\s*klang/.test(t)) return { port: 'Port Klang', country: 'Malaysia' };

  for (const [word, country] of Object.entries(COUNTRY_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(t)) return { port: null, country };
  }
  return { port: null, country: null };
}

/** Extract everything the rule parser can find. */
export function parseWithRules(rawText) {
  const text = String(rawText ?? '');
  const product = extractProduct(text);
  const quantity = extractQuantity(text);
  const price = extractPrice(text);
  const currency = price.currency ?? extractCurrency(text);
  const lead = extractLeadTimeDays(text);
  const size = extractSize(text);
  const wall = extractWallType(text);
  const finish = extractFinish(text);
  const custom = extractCustomisation(text);
  const destination = extractDestination(text);

  const specParts = [size, wall];
  if (!size && !wall && finish) specParts.push(finish);

  return {
    product: product.value ? field(product.value, 'high') : field(null),
    specification: specParts.length
      ? field(specParts.join(', '), size ? 'high' : 'medium')
      : field(null),
    customisation: custom.value ? field(custom.value, custom.colours ? 'high' : 'medium') : field(null),
    quantity: field(quantity, 'high'),
    target_unit_price: field(price.value, price.value !== null ? 'high' : 'none'),
    currency: field(currency, 'high'),
    destination_port: field(destination.port, destination.port ? 'high' : 'none'),
    destination_country: field(destination.country, destination.country ? 'high' : 'none'),
    lead_time_days: field(lead, 'high'),
    raw_text: text,
    overall_confidence: 'none', // computed by parser.js
    missing_fields: [], // computed by parser.js
    source: 'fallback',
  };
}

export default parseWithRules;
