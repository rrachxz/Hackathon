/**
 * scoringWeights.js - SINGLE SOURCE OF TRUTH for ranking weights.
 *
 * edit here to tune live. Change a number, restart the process / rerun
 * `npm run test:m4`, and the whole ranking changes. Nothing else needs touching.
 *
 * The five criterion weights MUST sum to exactly 1.0. The module throws on import
 * if they do not, so a bad live-tune can never silently skew the demo.
 */

// ---- the one place weights live -------------------------------------------------
const weights = {
  spec: 0.35,
  price: 0.25,
  moq: 0.15,
  leadTime: 0.15,
  risk: 0.1,
  topN: 5,
  minScore: 0,
};

const CRITERIA = ['spec', 'price', 'moq', 'leadTime', 'risk'];
const EPSILON = 1e-9;

const sum = CRITERIA.reduce((acc, key) => acc + Number(weights[key] ?? 0), 0);

if (Math.abs(sum - 1) > EPSILON) {
  throw new Error(
    `scoringWeights: criterion weights must sum to 1.0 but summed to ${sum}. ` +
      `Check src/config/scoringWeights.js (spec/price/moq/leadTime/risk).`,
  );
}

// Guard the knobs that are not weights, so bad tuning fails loudly instead of
// producing an empty or absurd result list.
if (!Number.isInteger(weights.topN) || weights.topN < 1) {
  throw new Error('scoringWeights: topN must be a positive integer.');
}
if (typeof weights.minScore !== 'number' || weights.minScore < 0 || weights.minScore > 100) {
  throw new Error('scoringWeights: minScore must be a number between 0 and 100.');
}

/**
 * Static FX table, base USD. These are demo rates, not live rates - Member 4 is
 * forbidden from calling live FX/freight/duty APIs. `toUSD(amount, currency)`
 * converts any supported currency to USD so mixed-currency listings are comparable.
 */
export const FX_RATES_TO_USD = Object.freeze({
  USD: 1,
  MYR: 1 / 4.7,
  CNY: 1 / 7.2,
  INR: 1 / 83,
  BDT: 1 / 117,
});

/** Multipliers for converting *from* USD into a currency (the inverse of the above). */
export const FX_RATES_FROM_USD = Object.freeze(
  Object.fromEntries(Object.entries(FX_RATES_TO_USD).map(([code, rate]) => [code, 1 / rate])),
);

export const SUPPORTED_CURRENCIES = Object.freeze(Object.keys(FX_RATES_TO_USD));

/**
 * Destination countries this corridor serves. The matcher filters specs whose
 * destination is outside this list (it does not guess when destination is missing).
 */
export const SUPPORTED_DESTINATION_COUNTRIES = Object.freeze([
  'Malaysia',
  'Bangladesh',
  'Singapore',
  'Indonesia',
  'Thailand',
]);

/**
 * Destination port -> country. Used by the fallback parser to infer a destination
 * country only when the text actually names a known port.
 */
export const PORT_TO_COUNTRY = Object.freeze({
  'port klang': 'Malaysia',
  penang: 'Malaysia',
  'johor port': 'Malaysia',
  'pasir gudang': 'Malaysia',
  'tanjung pelepas': 'Malaysia',
  'kota kinabalu': 'Malaysia',
  'chittagong': 'Bangladesh',
  'mongla': 'Bangladesh',
  'dhaka': 'Bangladesh',
  'singapore': 'Singapore',
  'tanjung priok': 'Indonesia',
  'laem chabang': 'Thailand',
});

/** Convert an amount in `currency` to USD. Unknown currency -> treated as USD. */
export function toUSD(amount, currency) {
  const rate = FX_RATES_TO_USD[String(currency || 'USD').toUpperCase()];
  return Number(amount) * (rate ?? 1);
}

/** Convert a USD amount into `currency`. */
export function fromUSD(amountUSD, currency) {
  const inverse = FX_RATES_FROM_USD[String(currency || 'USD').toUpperCase()];
  return Number(amountUSD) * (inverse ?? 1);
}

export { weights, CRITERIA };
export default weights;
