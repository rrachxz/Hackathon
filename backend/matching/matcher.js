/**
 * matcher.js - the ranking engine.
 *
 * Pipeline (in this exact order):
 *   1. filter by category / product match (zero product match is dropped)
 *   2. filter by destination feasibility (supported corridor countries)
 *   3. drop listings whose MOQ is more than 2x the requested quantity
 *   4. drop suppliers over the failed-deal exclusion threshold
 *   5. score spec / price / MOQ / lead time / risk for each survivor
 *   6. match_score = weighted sum from src/config/scoringWeights.js
 *   7. sort desc, tie-break lower risk then lower price
 *   8. return top N (from config)
 *   9. empty -> { results: [], message }
 */

import defaultWeights, { SUPPORTED_DESTINATION_COUNTRIES, toUSD } from '../../src/config/scoringWeights.js';
import riskRules from '../../src/config/riskRules.js';
import { computeRisk, computeCategoryMedians, listingUnitPriceUSD } from '../risk/riskScorer.js';
import { specScore, priceScore, moqScore, leadTimeScore, riskComponent, requestedCategory } from './scorers.js';
import { explainMatch } from './explain.js';

export const NO_MATCH_MESSAGE =
  'No suppliers match this specification. Try widening your quantity or lead time.';

const round1 = (n) => Math.round(n * 10) / 10;

function emptyResult(message = NO_MATCH_MESSAGE) {
  return { results: [], message };
}

/**
 * @param {object} spec - parsedSpec (contracts/parsedSpec.schema.json)
 * @param {Array<object>} listings - all listings
 * @param {Array<object>} suppliers - all suppliers
 * @param {object} [weights] - defaults to src/config/scoringWeights.js
 * @returns {{ results: Array<object>, message: string|null }}
 */
export function matchListings(spec, listings, suppliers, weights = defaultWeights) {
  if (!spec || !Array.isArray(listings) || !Array.isArray(suppliers)) {
    return emptyResult();
  }

  const category = requestedCategory(spec);
  if (!category) return emptyResult();

  // Step 2: destination feasibility. A missing destination is NOT guessed; we
  // simply do not filter on it in that case.
  const destinationCountry = spec?.destination_country?.value ?? null;
  if (destinationCountry && !SUPPORTED_DESTINATION_COUNTRIES.includes(destinationCountry)) {
    return emptyResult();
  }

  const supplierById = new Map(suppliers.map((s) => [s.supplier_id, s]));
  const medians = computeCategoryMedians(listings);
  const quantity = spec?.quantity?.value;

  const scored = [];

  for (const listing of listings) {
    // 1. category / product
    if (listing.category !== category) continue;

    const supplier = supplierById.get(listing.supplier_id);
    if (!supplier) continue;

    // 3. quantity range
    if (Number.isFinite(quantity) && Number.isFinite(Number(listing.moq))) {
      if (Number(listing.moq) > 2 * quantity) continue;
    }

    // 4. failed-deal exclusion
    const failed = Number(supplier?.deal_history?.failed ?? 0);
    if (failed >= riskRules.failedDealsExclusion) continue;

    // 5. per-criterion scores + risk
    const specR = specScore(spec, listing);
    if (specR.detail.components.every((c) => c.key !== 'product')) continue; // no product basis
    const priceR = priceScore(spec, listing);
    const moqR = moqScore(spec, listing);
    const leadR = leadTimeScore(spec, listing);
    const risk = computeRisk(supplier, listing, medians[listing.category] ?? null, riskRules);
    const riskR = riskComponent(risk.risk_score);

    // 6. weighted total
    const matchScore =
      specR.score * weights.spec +
      priceR.score * weights.price +
      moqR.score * weights.moq +
      leadR.score * weights.leadTime +
      riskR.score * weights.risk;

    scored.push({
      listing,
      supplier,
      specR,
      priceR,
      moqR,
      leadR,
      riskR,
      risk,
      matchScore,
      priceUSD: listingUnitPriceUSD(listing) ?? Number.POSITIVE_INFINITY,
    });
  }

  // 7. sort: score desc, then lower risk, then lower price
  scored.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (a.risk.risk_score !== b.risk.risk_score) return a.risk.risk_score - b.risk.risk_score;
    return a.priceUSD - b.priceUSD;
  });

  const top = scored
    .filter((s) => Math.round(s.matchScore) >= weights.minScore)
    .slice(0, weights.topN);

  if (!top.length) return emptyResult();

  const results = top.map((entry, index) => {
    const { listing, supplier, specR, priceR, moqR, leadR, risk } = entry;
    const scores = {
      matchScore: entry.matchScore,
      spec: specR,
      price: priceR,
      moq: moqR,
      leadTime: leadR,
    };

    return {
      listing_id: listing.listing_id,
      supplier_id: supplier.supplier_id,
      rank: index + 1,
      match_score: Math.round(entry.matchScore),
      spec_score: round1(specR.score),
      price_score: round1(priceR.score),
      moq_score: round1(moqR.score),
      lead_time_score: round1(leadR.score),
      risk_score: risk.risk_score,
      risk_band: risk.risk_band,
      risk_reasons: risk.signals.map((s) => s.reason),
      explanation: explainMatch(spec, listing, scores, risk),
      price_vs_target_pct: priceR.detail.priceVsTargetPct ?? null,
      lead_time_buffer_days: leadR.detail.bufferDays ?? null,
      flags: [...new Set([...specR.flags, ...priceR.flags, ...moqR.flags, ...leadR.flags, ...entry.riskR.flags])],
    };
  });

  return { results, message: null };
}

export default matchListings;
