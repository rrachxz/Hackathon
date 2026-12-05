/**
 * unit.mjs - unit tests for the risk scorer, the per-criterion scorers and the
 * seeded dataset. No test framework: a tiny harness keeps `npm run test:m4`
 * dependency-free for the hackathon.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { computeRisk, computeCategoryMedians, listingUnitPriceUSD } from '../backend/risk/riskScorer.js';
import riskRules from '../src/config/riskRules.js';
import weights, { SUPPORTED_DESTINATION_COUNTRIES } from '../src/config/scoringWeights.js';
import {
  specScore,
  priceScore,
  moqScore,
  leadTimeScore,
  riskComponent,
} from '../backend/matching/scorers.js';
import { parseWithRules } from '../backend/parsing/fallbackParser.js';
import { validate } from '../src/services/schemaValidator.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

const read = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

const suppliers = read('data/suppliers.json');
const listings = read('data/listings.json');
const supplierSchema = read('contracts/supplier.schema.json');
const listingSchema = read('contracts/listing.schema.json');
const matchSchema = read('contracts/matchResult.schema.json');
const specSchema = read('contracts/parsedSpec.schema.json');

const clamp = (n) => Math.max(riskRules.clamp.min, Math.min(riskRules.clamp.max, Math.round(n)));

export async function runUnitTests() {
  const results = [];
  const test = (name, fn) => {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
    }
  };

  // ------------------------------------------------------------ risk scoring
  const medians = computeCategoryMedians(listings);
  const byId = (id) => suppliers.find((s) => s.supplier_id === id);
  const listingOf = (id) => listings.find((l) => l.listing_id === id);

  const riskCases = [
    { id: 'SUP-001', listing: 'LST-001', band: 'Low', label: 'low risk supplier' },
    { id: 'SUP-019', listing: 'LST-040', band: 'Medium', label: 'medium risk supplier' },
    { id: 'SUP-012', listing: 'LST-023', band: 'High', label: 'high risk supplier' },
    { id: 'SUP-005', listing: 'LST-009', band: 'Medium', label: 'price-anomaly supplier' },
  ];

  for (const c of riskCases) {
    test(`risk band: ${c.label} (${c.id})`, () => {
      const listing = listingOf(c.listing);
      const result = computeRisk(byId(c.id), listing, medians[listing.category], riskRules);
      assert.equal(result.risk_band, c.band);
      assert.ok(result.signals.length > 0, 'expected traceable signals');
      assert.ok(result.guidance.length > 0, 'expected guidance text');
      // base + every listed effect must equal the final (clamped) score
      const sum = result.signals.reduce((acc, s) => acc + s.effect, 0);
      assert.equal(clamp(riskRules.base + sum), result.risk_score);
      // every reason is human readable
      for (const s of result.signals) assert.match(s.reason, /risk [+-]\d+$/);
    });
  }

  test('risk: price anomaly produces an explicit signal', () => {
    const listing = listingOf('LST-009');
    const result = computeRisk(byId('SUP-005'), listing, medians[listing.category], riskRules);
    assert.ok(result.signals.some((s) => s.signal === 'price_anomaly'));
  });

  test('risk: completed-deal bonus is capped', () => {
    const supplier = {
      years_active: 1, verified_status: false, response_rate: 0.3,
      certifications: [], deal_history: { completed: 500, failed: 0, disputed: 0 },
    };
    const result = computeRisk(supplier, null, null, riskRules);
    const completed = result.signals.find((s) => s.signal === 'deal_history_completed');
    assert.equal(completed.effect, riskRules.dealHistory.completedCap);
  });

  test('risk: score is clamped to 0-100', () => {
    const awful = {
      years_active: 1, verified_status: false, response_rate: 0.1,
      certifications: [], deal_history: { completed: 0, failed: 2, disputed: 2 },
    };
    const result = computeRisk(awful, null, null, riskRules);
    assert.ok(result.risk_score <= 100 && result.risk_score >= 0);
  });

  // ------------------------------------------------------------ spec score
  const cupSpec = parseWithRules(
    'I need 5,000 kraft paper coffee cups, 12oz, double wall, printed with my logo in two colours. Delivered to Port Klang within six weeks. Budget around 40 sen a cup.',
  );
  const cupListing = listingOf('LST-001');

  test('specScore: exact match scores 100', () => {
    assert.equal(specScore(cupSpec, cupListing).score, 100);
  });

  test('specScore: wrong size loses only the size weight (renormalised)', () => {
    const small = parseWithRules('5,000 kraft paper coffee cups, 8oz, double wall, printed, Port Klang, 6 weeks, 40 sen');
    const result = specScore(small, cupListing);
    assert.ok(result.score < 100 && result.score > 50, `expected partial score, got ${result.score}`);
  });

  test('specScore: missing customisation is excluded, not counted as a match', () => {
    const plain = parseWithRules('5,000 kraft paper coffee cups, 12oz, double wall');
    assert.equal(specScore(plain, cupListing).score, 100);
    const noPrint = { ...cupListing, customisation_available: false };
    assert.ok(specScore(cupSpec, noPrint).score < 100);
  });

  test('specScore: wrong category scores 0 on the product component', () => {
    const garmentListing = listingOf('LST-053');
    const result = specScore(cupSpec, garmentListing);
    assert.equal(result.detail.components.find((c) => c.key === 'product').value, 0);
  });

  // ------------------------------------------------------------ price score
  const priceSpec = (target, currency = 'MYR') => ({
    target_unit_price: { value: target, confidence: 'high', status: 'ok' },
    currency: { value: currency, confidence: 'high', status: 'ok' },
  });
  const listingAt = (price, currency = 'MYR') => ({
    unit_price_min: price, unit_price_max: price, currency,
  });

  test('priceScore: at or below target -> 100', () => {
    assert.equal(priceScore(priceSpec(0.4), listingAt(0.4)).score, 100);
    assert.equal(priceScore(priceSpec(0.4), listingAt(0.3)).score, 100);
  });

  test('priceScore: 50% above target -> 0', () => {
    assert.equal(priceScore(priceSpec(0.4), listingAt(0.6)).score, 0);
  });

  test('priceScore: 25% above target -> 50', () => {
    const { score } = priceScore(priceSpec(0.4), listingAt(0.5));
    assert.ok(Math.abs(score - 50) < 0.001, `expected 50, got ${score}`);
  });

  test('priceScore: converts across currencies via the static FX table', () => {
    // 0.40 MYR == 0.40 / 4.7 USD
    const targetUSD = 0.4 / 4.7;
    assert.equal(priceScore(priceSpec(0.4), listingAt(Number(targetUSD.toFixed(6)), 'USD')).score, 100);
  });

  test('priceScore: missing target -> neutral 50 with a flag', () => {
    const result = priceScore({ target_unit_price: { value: null }, currency: { value: null } }, listingAt(0.4));
    assert.equal(result.score, 50);
    assert.ok(result.flags.some((f) => /target price missing/.test(f)));
  });

  // ------------------------------------------------------------ moq score
  test('moqScore: moq <= quantity -> 100', () => {
    assert.equal(moqScore({ quantity: { value: 5000 } }, { moq: 3000 }).score, 100);
    assert.equal(moqScore({ quantity: { value: 5000 } }, { moq: 5000 }).score, 100);
  });

  test('moqScore: moq at 2x quantity -> 0', () => {
    assert.equal(moqScore({ quantity: { value: 5000 } }, { moq: 10000 }).score, 0);
  });

  test('moqScore: missing quantity -> neutral 50 with a flag', () => {
    const result = moqScore({ quantity: { value: null } }, { moq: 3000 });
    assert.equal(result.score, 50);
    assert.ok(result.flags.length > 0);
  });

  // ------------------------------------------------------------ lead time
  test('leadTimeScore: buffer >= 7 days -> 100', () => {
    assert.equal(leadTimeScore({ lead_time_days: { value: 42 } }, { lead_time_days: 35 }).score, 100);
    assert.equal(leadTimeScore({ lead_time_days: { value: 42 } }, { lead_time_days: 30 }).score, 100);
  });

  test('leadTimeScore: buffer 0 -> 70, -7 -> 35, -14 -> 0', () => {
    assert.equal(leadTimeScore({ lead_time_days: { value: 30 } }, { lead_time_days: 30 }).score, 70);
    assert.ok(Math.abs(leadTimeScore({ lead_time_days: { value: 30 } }, { lead_time_days: 37 }).score - 35) < 0.001);
    assert.equal(leadTimeScore({ lead_time_days: { value: 30 } }, { lead_time_days: 44 }).score, 0);
  });

  test('leadTimeScore: missing deadline -> neutral 50 with a flag', () => {
    const result = leadTimeScore({ lead_time_days: { value: null } }, { lead_time_days: 30 });
    assert.equal(result.score, 50);
    assert.ok(result.flags.some((f) => /deadline missing/.test(f)));
  });

  test('riskComponent: inverts the risk score', () => {
    assert.equal(riskComponent(80).score, 20);
    assert.equal(riskComponent(0).score, 100);
  });

  // ------------------------------------------------------------ config
  test('config: weights sum to 1.0', () => {
    const sum = weights.spec + weights.price + weights.moq + weights.leadTime + weights.risk;
    assert.ok(Math.abs(sum - 1) < 1e-9);
  });

  test('config: corridor destination list is non-empty', () => {
    assert.ok(SUPPORTED_DESTINATION_COUNTRIES.includes('Malaysia'));
    assert.ok(SUPPORTED_DESTINATION_COUNTRIES.includes('Bangladesh'));
  });

  // ------------------------------------------------------------ dataset
  test('dataset: 30 suppliers, all valid against supplier schema', () => {
    assert.equal(suppliers.length, 30);
    for (const s of suppliers) {
      const errors = validate(supplierSchema, s);
      assert.deepEqual(errors, [], `${s.supplier_id}: ${errors.join('; ')}`);
    }
  });

  test('dataset: 60 listings, all valid against listing schema', () => {
    assert.equal(listings.length, 60);
    for (const l of listings) {
      const errors = validate(listingSchema, l);
      assert.deepEqual(errors, [], `${l.listing_id}: ${errors.join('; ')}`);
    }
  });

  test('dataset: every listing.supplier_id exists in suppliers', () => {
    const ids = new Set(suppliers.map((s) => s.supplier_id));
    const orphans = listings.filter((l) => !ids.has(l.supplier_id));
    assert.deepEqual(orphans.map((l) => l.listing_id), []);
  });

  test('dataset: at least 8 x 12oz double-wall cup listings', () => {
    const cups = listings.filter(
      (l) => l.category === 'paper cups' && l.attributes.size === '12oz' && l.attributes.wall_type === 'double wall',
    );
    assert.ok(cups.length >= 8, `only ${cups.length}`);
  });

  test('dataset: includes a supplier with >= 3 failed deals', () => {
    assert.ok(suppliers.some((s) => s.deal_history.failed >= 3));
  });

  test('dataset: has the lowest-price-but-bad-MOQ trap listing', () => {
    const cups = listings.filter((l) => l.category === 'paper cups' && l.attributes.size === '12oz');
    const cheapest = [...cups].sort((a, b) => listingUnitPriceUSD(a) - listingUnitPriceUSD(b))[0];
    assert.ok(cheapest.moq >= 5000, 'trap listing should have a high MOQ');
    assert.ok(cheapest.tooling_cost > 0, 'trap listing should carry tooling cost');
    assert.ok(cheapest.lead_time_days >= 50, 'trap listing should have a long lead time');
  });

  test('dataset: distinct currencies used', () => {
    const currencies = new Set(listings.map((l) => l.currency));
    for (const c of ['USD', 'MYR', 'CNY']) assert.ok(currencies.has(c), `missing ${c}`);
  });

  test('dataset: risk fields agree with the risk scorer', () => {
    for (const s of suppliers) {
      const own = listings.filter((l) => l.supplier_id === s.supplier_id);
      const rep = [...own].sort((a, b) => (listingUnitPriceUSD(a) ?? 0) - (listingUnitPriceUSD(b) ?? 0))[0] ?? null;
      const risk = computeRisk(s, rep, rep ? medians[rep.category] : null, riskRules);
      assert.equal(s.risk_band, risk.risk_band, `${s.supplier_id} band drift`);
    }
  });

  // ------------------------------------------------------------ contracts
  test('contracts: example payloads validate against their schemas', () => {
    assert.deepEqual(validate(specSchema, specSchema.examples[0]), []);
    assert.deepEqual(validate(supplierSchema, supplierSchema.examples[0]), []);
    assert.deepEqual(validate(listingSchema, listingSchema.examples[0]), []);
    assert.deepEqual(validate(matchSchema, matchSchema.examples[0]), []);
  });

  return results;
}

export default runUnitTests;
