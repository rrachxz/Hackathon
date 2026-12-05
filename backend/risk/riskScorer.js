/**
 * riskScorer.js - deterministic, fully traceable supplier risk scoring.
 *
 * No models, no guessing. Every rule that fires is emitted in `signals[]` with
 * its raw value, its signed effect on the score, and a human-readable reason.
 * Starting from rules.base, the effects are added and the result is clamped.
 */

import defaultRules from '../../src/config/riskRules.js';
import { toUSD } from '../../src/config/scoringWeights.js';

/** Midpoint unit price of a listing, in its own currency. */
export function listingUnitPrice(listing) {
  if (!listing) return null;
  const min = Number(listing.unit_price_min);
  const max = Number(listing.unit_price_max);
  if (!Number.isFinite(min) && !Number.isFinite(max)) return null;
  if (!Number.isFinite(min)) return max;
  if (!Number.isFinite(max)) return min;
  return (min + max) / 2;
}

/** Listing unit price converted to USD, using the static FX table only. */
export function listingUnitPriceUSD(listing) {
  const price = listingUnitPrice(listing);
  if (price === null) return null;
  return toUSD(price, listing.currency);
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Median unit price per category, in USD so mixed currencies are comparable.
 * @returns {Record<string, number>} e.g. { "paper cups": 0.0712 }
 */
export function computeCategoryMedians(listings) {
  const buckets = new Map();
  for (const listing of listings ?? []) {
    const usd = listingUnitPriceUSD(listing);
    if (usd === null) continue;
    const key = listing.category;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(usd);
  }
  const medians = {};
  for (const [category, values] of buckets) {
    const m = median(values);
    if (m !== null) medians[category] = Number(m.toFixed(6));
  }
  return medians;
}

function pickBand(years, tiers) {
  for (const tier of tiers) {
    const aboveMin = tier.min === undefined || years >= tier.min;
    const belowMax = tier.max === undefined || years <= tier.max;
    if (aboveMin && belowMax) return tier;
  }
  return null;
}

function signed(effect) {
  return `risk ${effect > 0 ? '+' : ''}${effect}`;
}

function pct(value) {
  return Math.round(value * 100);
}

/**
 * Score one supplier (optionally against one listing).
 *
 * @param {object} supplier - supplier record (contracts/supplier.schema.json)
 * @param {object|null} listing - the listing being evaluated, or null
 * @param {number|null} categoryMedianPrice - median unit price for the listing
 *        category in USD, or null when there is not enough data
 * @param {object} [rules] - riskRules object; defaults to src/config/riskRules.js
 * @returns {{ risk_score: number, risk_band: string, guidance: string,
 *   signals: Array<{ signal: string, value: any, effect: number, reason: string }> }}
 */
export function computeRisk(supplier, listing, categoryMedianPrice, rules = defaultRules) {
  const signals = [];

  // --- supplier tenure -----------------------------------------------------------
  const years = Number(supplier?.years_active ?? 0);
  const tier = pickBand(years, rules.yearsActive);
  if (tier) {
    signals.push({
      signal: 'years_active',
      value: years,
      effect: tier.effect,
      reason: `${years} year${years === 1 ? '' : 's'} active: ${signed(tier.effect)}`,
    });
  }

  // --- marketplace verification ---------------------------------------------------
  if (supplier?.verified_status === true || supplier?.verified_status === false) {
    const rule = rules.verified[String(supplier.verified_status)];
    if (rule) {
      signals.push({
        signal: 'verified',
        value: supplier.verified_status,
        effect: rule.effect,
        reason: `${rule.reason}: ${signed(rule.effect)}`,
      });
    }
  }

  // --- response rate --------------------------------------------------------------
  if (Number.isFinite(Number(supplier?.response_rate))) {
    const rate = Number(supplier.response_rate);
    const rule = rules.responseRate.find(
      (r) => (r.below !== undefined && rate < r.below) || (r.atLeast !== undefined && rate >= r.atLeast),
    );
    if (rule) {
      signals.push({
        signal: 'response_rate',
        value: rate,
        effect: rule.effect,
        reason: `Response rate ${pct(rate)}%: ${signed(rule.effect)}`,
      });
    }
  }

  // --- certifications -------------------------------------------------------------
  const certs = Array.isArray(supplier?.certifications) ? supplier.certifications : [];
  const relevant = certs.filter((c) =>
    rules.certifications.relevant.some((token) =>
      String(c).toUpperCase().includes(token.toUpperCase()),
    ),
  );
  if (relevant.length > 0) {
    signals.push({
      signal: 'certifications',
      value: relevant,
      effect: rules.certifications.anyEffect,
      reason: `Certifications on file (${relevant.join(', ')}): ${signed(
        rules.certifications.anyEffect,
      )}`,
    });
  } else {
    signals.push({
      signal: 'certifications',
      value: [],
      effect: rules.certifications.noneEffect,
      reason: `No relevant certifications on file: ${signed(rules.certifications.noneEffect)}`,
    });
  }

  // --- price anomaly (only when we actually have both numbers) ---------------------
  const usd = listing ? listingUnitPriceUSD(listing) : null;
  if (usd !== null && Number.isFinite(categoryMedianPrice) && categoryMedianPrice > 0) {
    const ratio = usd / categoryMedianPrice;
    if (ratio < rules.priceAnomaly.thresholdPct) {
      signals.push({
        signal: 'price_anomaly',
        value: Number(ratio.toFixed(3)),
        effect: rules.priceAnomaly.effect,
        reason: `Unit price is ${pct(1 - ratio)}% below the ${listing.category} median - unusually cheap: ${signed(
          rules.priceAnomaly.effect,
        )}`,
      });
    }
  }

  // --- deal history ---------------------------------------------------------------
  const history = supplier?.deal_history ?? {};
  const failed = Number(history.failed ?? 0);
  const disputed = Number(history.disputed ?? 0);
  const completed = Number(history.completed ?? 0);

  if (failed > 0) {
    const effect = failed * rules.dealHistory.perFailed;
    signals.push({
      signal: 'deal_history_failed',
      value: failed,
      effect,
      reason: `${failed} failed deal${failed === 1 ? '' : 's'}: ${signed(effect)}`,
    });
  }
  if (disputed > 0) {
    const effect = disputed * rules.dealHistory.perDisputed;
    signals.push({
      signal: 'deal_history_disputed',
      value: disputed,
      effect,
      reason: `${disputed} disputed deal${disputed === 1 ? '' : 's'}: ${signed(effect)}`,
    });
  }
  if (completed > 0) {
    const raw = completed * rules.dealHistory.perCompleted;
    const effect = Math.max(rules.dealHistory.completedCap, raw);
    signals.push({
      signal: 'deal_history_completed',
      value: completed,
      effect,
      reason: `${completed} completed deal${completed === 1 ? '' : 's'}: ${signed(effect)}`,
    });
  }

  // --- total, clamp, band ---------------------------------------------------------
  const unclamped = rules.base + signals.reduce((acc, s) => acc + s.effect, 0);
  const risk_score = Math.max(rules.clamp.min, Math.min(rules.clamp.max, Math.round(unclamped)));

  const bandRule =
    rules.bands.find((b) => risk_score <= b.max) ?? rules.bands[rules.bands.length - 1];
  const risk_band = bandRule.band;
  const guidance = rules.guidance?.[risk_band] ?? bandRule.guidance;

  return { risk_score, risk_band, guidance, signals };
}

export default computeRisk;
