/**
 * scorers.js - one pure function per criterion. Every scorer returns 0-100 plus
 * the raw numbers used, so explanations can quote real values.
 *
 * Shape: { score, detail, flags[] }
 * Missing inputs are handled explicitly and never silently treated as a match.
 */

import { toUSD, fromUSD } from '../../src/config/scoringWeights.js';
import {
  detectCategory,
  detectMaterial,
  normalizeCategory,
} from '../parsing/taxonomy.js';
import { extractSize, extractWallType, extractCustomisation } from '../parsing/fallbackParser.js';
import { listingUnitPrice } from '../risk/riskScorer.js';

const clamp = (n, min = 0, max = 100) => Math.max(min, Math.min(max, n));

function specText(spec) {
  const values = [spec?.product?.value, spec?.specification?.value, spec?.customisation?.value];
  return values.filter(Boolean).join('. ');
}

/** Requested category derived from the free-text product (null = unknown). */
export function requestedCategory(spec) {
  return detectCategory(spec?.product?.value) ?? null;
}

// ---------------------------------------------------------------- spec
// Internal weights: product 40, size 20, wall/material 20, customisation 20.
// Criteria whose input is missing are dropped and the rest renormalised, so a
// partial request is never punished for a field the buyer did not mention.
const SPEC_WEIGHTS = { product: 40, size: 20, wallMaterial: 20, customisation: 20 };

export function specScore(spec, listing) {
  const text = specText(spec);
  const category = requestedCategory(spec);
  const requestedSize = extractSize(spec?.specification?.value ?? '') ?? extractSize(text);
  const requestedWall = extractWallType(spec?.specification?.value ?? '') ?? extractWallType(text);
  const requestedMaterial = detectMaterial(text);
  const custom = extractCustomisation(text);
  const requestedColours = custom.colours;

  const attrs = listing?.attributes ?? {};
  const components = [];
  const gaps = [];
  const flags = [];

  if (category) {
    const listingCategory = normalizeCategory(listing?.category) ?? detectCategory(listing?.product_title ?? '');
    const ok = listingCategory === category;
    components.push({ key: 'product', weight: SPEC_WEIGHTS.product, value: ok ? 100 : 0 });
    if (!ok) gaps.push('product category');
  } else {
    flags.push('product not recognised - product criterion excluded');
  }

  if (requestedSize && attrs.size) {
    const ok = String(attrs.size).toLowerCase().replace(/\s+/g, '') === requestedSize.toLowerCase().replace(/\s+/g, '');
    components.push({ key: 'size', weight: SPEC_WEIGHTS.size, value: ok ? 100 : 0 });
    if (!ok) gaps.push(`size (offers ${attrs.size}, you asked ${requestedSize})`);
  } else if (requestedSize) {
    flags.push('listing size unknown - size criterion excluded');
  }

  const wallValue = (() => {
    if (!requestedWall) return null;
    const offered = String(attrs.wall_type ?? '').toLowerCase();
    return offered === requestedWall.toLowerCase() ? 100 : 0;
  })();
  const materialValue = (() => {
    if (!requestedMaterial) return null;
    const offered = String(attrs.material ?? '').toLowerCase();
    if (!offered) return null;
    // Compare the distinctive words only: "kraft paper" vs "kraft board" share
    // "kraft", so they match; "white paper" vs "kraft paper" only share "paper"
    // and must not be treated as a match.
    const generic = new Set(['paper', 'board', 'card', 'plastic']);
    const tokens = requestedMaterial.toLowerCase().split(/\s+/).filter((t) => t.length >= 3 && !generic.has(t));
    const needles = tokens.length ? tokens : [requestedMaterial.toLowerCase()];
    return needles.some((n) => offered.includes(n)) ? 100 : 0;
  })();

  if (wallValue !== null || materialValue !== null) {
    const values = [wallValue, materialValue].filter((v) => v !== null);
    const value = values.reduce((a, b) => a + b, 0) / values.length;
    components.push({ key: 'wallMaterial', weight: SPEC_WEIGHTS.wallMaterial, value });
    if (wallValue === 0) gaps.push(`wall type (offers ${attrs.wall_type ?? 'unknown'})`);
    if (materialValue === 0) gaps.push(`material (offers ${attrs.material ?? 'unknown'})`);
  }

  if (spec?.customisation?.value) {
    let value;
    if (!listing?.customisation_available) {
      value = 0;
      gaps.push('customisation (supplier does not offer printing)');
    } else if (requestedColours && Number.isFinite(Number(attrs.print_colours_max))) {
      value = Number(attrs.print_colours_max) >= requestedColours ? 100 : 0;
      if (value === 0) gaps.push(`print colours (max ${attrs.print_colours_max}, you asked ${requestedColours})`);
    } else {
      value = 100;
    }
    components.push({ key: 'customisation', weight: SPEC_WEIGHTS.customisation, value });
  }

  const totalWeight = components.reduce((acc, c) => acc + c.weight, 0);
  const score = totalWeight === 0 ? 50 : components.reduce((acc, c) => acc + c.value * c.weight, 0) / totalWeight;

  return {
    score: clamp(score),
    detail: { components, gaps, requestedSize, requestedWall, requestedColours },
    flags,
  };
}

// ---------------------------------------------------------------- price
export function priceScore(spec, listing) {
  const target = spec?.target_unit_price?.value;
  const specCurrency = spec?.currency?.value;

  if (target === null || target === undefined || !specCurrency) {
    return {
      score: 50,
      detail: { target: target ?? null, targetCurrency: specCurrency ?? null, priceVsTargetPct: null },
      flags: ['target price missing - neutral price score'],
    };
  }

  const listPrice = listingUnitPrice(listing);
  if (listPrice === null || !listing?.currency) {
    return {
      score: 50,
      detail: { target, targetCurrency: specCurrency, priceVsTargetPct: null },
      flags: ['listing price unknown - neutral price score'],
    };
  }

  // Convert the buyer's target into the listing currency via the static FX table.
  const targetInListingCurrency = fromUSD(toUSD(target, specCurrency), listing.currency);
  const priceVsTargetPct = Number((((listPrice - targetInListingCurrency) / targetInListingCurrency) * 100).toFixed(1));

  let score;
  if (listPrice <= targetInListingCurrency) score = 100;
  else if (listPrice >= targetInListingCurrency * 1.5 - 1e-9) score = 0;
  else score = (100 * (targetInListingCurrency * 1.5 - listPrice)) / (targetInListingCurrency * 0.5);

  return {
    score: clamp(score),
    detail: {
      target,
      targetCurrency: specCurrency,
      targetInListingCurrency: Number(targetInListingCurrency.toFixed(4)),
      listPrice: Number(listPrice.toFixed(4)),
      listingCurrency: listing.currency,
      priceVsTargetPct,
    },
    flags: [],
  };
}

// ---------------------------------------------------------------- MOQ
export function moqScore(spec, listing) {
  const quantity = spec?.quantity?.value;
  const moq = Number(listing?.moq);

  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(moq)) {
    return {
      score: 50,
      detail: { moq: Number.isFinite(moq) ? moq : null, quantity: quantity ?? null, ratio: null },
      flags: ['quantity missing - neutral MOQ score'],
    };
  }

  // moq <= quantity -> 100; moq at 2x quantity -> 0 (linear in between).
  const ratio = moq / quantity;
  const score = ratio <= 1 ? 100 : clamp(100 * (2 - ratio));

  return {
    score: clamp(score),
    detail: { moq, quantity, ratio: Number(ratio.toFixed(2)) },
    flags: [],
  };
}

// ---------------------------------------------------------------- lead time
export function leadTimeScore(spec, listing) {
  const deadline = spec?.lead_time_days?.value;
  const lead = Number(listing?.lead_time_days);

  if (!Number.isFinite(deadline)) {
    return {
      score: 50,
      detail: { leadTimeDays: Number.isFinite(lead) ? lead : null, deadlineDays: null, bufferDays: null },
      flags: ['deadline missing - neutral lead time score'],
    };
  }
  if (!Number.isFinite(lead)) {
    return {
      score: 50,
      detail: { leadTimeDays: null, deadlineDays: deadline, bufferDays: null },
      flags: ['listing lead time unknown - neutral lead time score'],
    };
  }

  const buffer = deadline - lead;
  let score;
  if (buffer >= 7) score = 100;
  else if (buffer >= 0) score = 70 + (buffer / 7) * 30; // 70 at 0 days, 100 at 7 days
  else score = clamp(70 + buffer * (70 / 14)); // 70 at 0, 0 at -14 days

  return {
    score: clamp(score),
    detail: { leadTimeDays: lead, deadlineDays: deadline, bufferDays: buffer },
    flags: [],
  };
}

// ---------------------------------------------------------------- risk
export function riskComponent(riskScore) {
  const value = Number(riskScore);
  if (!Number.isFinite(value)) {
    return { score: 50, detail: { riskScore: null }, flags: ['supplier risk unknown - neutral risk score'] };
  }
  return { score: clamp(100 - value), detail: { riskScore: value }, flags: [] };
}

export default { specScore, priceScore, moqScore, leadTimeScore, riskComponent };
