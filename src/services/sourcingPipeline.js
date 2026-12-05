/**
 * sourcingPipeline.js - joins the pieces:
 *   parseService -> matchingService (+risk) -> costService -> negotiationService
 * and adapts engine records (contract shapes, mixed currencies) to the flat
 * supplier view the UI and costService expect (unit/tooling/freight/duty/tax in MYR).
 */
import { parseSpec } from './parseService.js';
import { runMatch } from './matchingService.js';
import { loadListings, loadSuppliers } from './dataAdapter.js';
import { calculateLandedCost, compareShortlistCosts } from './costService.js';
import { generateNegotiationBundle } from './negotiationService.js';
import { estimateLogistics } from './costEstimator.js';
import { listingUnitPriceUSD } from '../../backend/risk/riskScorer.js';
import riskRules from '../config/riskRules.js';
import { fromUSD, toUSD, PORT_TO_COUNTRY, SUPPORTED_DESTINATION_COUNTRIES } from '../config/scoringWeights.js';
import { localiseSpec } from './bengali.js';

const round2 = (n) => Number(Number(n).toFixed(2));
const toMYR = (amount, currency) => fromUSD(toUSD(amount, currency), 'MYR');
const field = (value, num = false) => {
  const empty = value === null || value === undefined || value === '' || (num && !Number.isFinite(Number(value)));
  return empty
    ? { value: null, confidence: 'none', status: 'missing' }
    : { value: num ? Number(value) : String(value).trim(), confidence: 'high', status: 'ok' };
};

export { parseSpec };

/** "Port Klang, Malaysia" -> { port, country } using only known ports/countries. */
export function splitDestination(text) {
  const parts = String(text || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { port: null, country: null };
  const last = parts[parts.length - 1];
  const country =
    SUPPORTED_DESTINATION_COUNTRIES.find((c) => c.toLowerCase() === last.toLowerCase()) ??
    PORT_TO_COUNTRY[parts[0].toLowerCase()] ??
    null;
  return { port: parts[0], country };
}

/** Overlay the buyer-edited form on the parsed spec so the matcher sees the confirmed values. */
export function formToSpec(form, rawText = '') {
  const { port, country } = splitDestination(form.destination);
  const spec = {
    product: field(form.product),
    specification: field(form.specification),
    customisation: field(form.customisation),
    quantity: field(form.quantity, true),
    target_unit_price: field(form.targetPrice, true),
    currency: field(form.targetPrice ? 'MYR' : null),
    destination_port: field(port),
    destination_country: field(country),
    lead_time_days: field(form.leadTime, true),
    raw_text: rawText || 'Confirmed in form',
    source: 'fallback',
  };
  spec.missing_fields = Object.keys(spec).filter((k) => spec[k]?.status === 'missing');
  spec.overall_confidence = spec.missing_fields.length ? 'medium' : 'high';
  return spec;
}

/** Spec in the plain-string shape negotiationService expects. */
export function toNegotiationSpec(spec) {
  const port = spec.destination_port?.value;
  const country = spec.destination_country?.value;
  const out = {
    product: spec.product?.value ?? 'product',
    specification: spec.specification?.value ?? 'as specified',
    customisation: spec.customisation?.value ?? 'standard finish',
    quantity: spec.quantity?.value ?? 0,
    destination: [port, country].filter(Boolean).join(', ') || 'our warehouse',
    leadTime: spec.lead_time_days?.value ?? 42,
  };
  out.bn = localiseSpec(out);
  return out;
}

function toView(r, listing, supplier, spec, quantity) {
  const unit = round2(toMYR((listing.unit_price_min + listing.unit_price_max) / 2, listing.currency));
  const tooling = round2(toMYR(listing.tooling_cost, listing.currency));
  const logistics = estimateLogistics(listing, supplier, quantity, unit, spec.destination_country?.value ?? 'Malaysia');
  return {
    id: Number(listing.listing_id.replace(/\D/g, '')),
    supplierId: supplier.supplier_id,
    listingId: listing.listing_id,
    rank: r.rank,
    name: supplier.company_name,
    country: supplier.country,
    region: supplier.region,
    source: `${supplier.source_marketplace}, seeded listing`,
    title: listing.product_title,
    unit,
    moq: listing.moq,
    lead: listing.lead_time_days,
    risk: r.risk_score,
    band: r.risk_band,
    guidance: riskRules.guidance[r.risk_band],
    years: supplier.years_active,
    verified: supplier.verified_status,
    response: Math.round(supplier.response_rate * 100),
    cert: supplier.certifications.length ? supplier.certifications.join(', ') : 'None on file',
    tooling,
    ...logistics,
    score: r.match_score,
    reason: r.explanation,
    riskText: r.risk_reasons.join('; '),
    flags: r.flags,
  };
}

/** Rank listings, then price every shortlisted supplier through costService. */
export async function buildShortlist(spec) {
  const { results, message } = await runMatch(spec);
  const [listings, suppliers] = await Promise.all([loadListings(), loadSuppliers()]);
  const quantity = spec.quantity?.value ?? 0;
  const views = results.map((r) =>
    toView(
      r,
      listings.find((l) => l.listing_id === r.listing_id),
      suppliers.find((s) => s.supplier_id === r.supplier_id),
      spec,
      quantity,
    ),
  );
  return { spec, message, suppliers: views, comparison: compareCosts(views, quantity, spec.target_unit_price?.value) };
}

/** costService wrapper that tolerates an empty shortlist. */
export function compareCosts(views, quantity, targetPrice) {
  if (!views.length || !quantity) return null;
  const out = compareShortlistCosts(views, quantity, targetPrice);
  return {
    quantity,
    rows: out.calculated.map(({ supplier, ...cost }) => ({ id: supplier.id, name: supplier.name, ...cost })),
    lowestUnitId: out.lowestUnit.supplier.id,
    lowestLandedId: out.lowestLanded.supplier.id,
    lowestUnit: { name: out.lowestUnit.supplier.name, unit: out.lowestUnit.supplier.unit, landedPerUnit: out.lowestUnit.landedCostPerUnit },
    lowestLanded: { name: out.lowestLanded.supplier.name, unit: out.lowestLanded.supplier.unit, landedPerUnit: out.lowestLanded.landedCostPerUnit, total: out.lowestLanded.totalLandedCost },
    hasCostFlip: out.hasCostFlip,
    insightMessage: out.insightMessage,
  };
}

export function negotiationDrafts(form, supplierView, targetPrice) {
  const spec = formToSpec(form);
  return generateNegotiationBundle(toNegotiationSpec(spec), supplierView, targetPrice || undefined);
}

/** One row per supplier (cheapest listing) for the dashboard table. */
export async function datasetOverview() {
  const [listings, suppliers] = await Promise.all([loadListings(), loadSuppliers()]);
  return suppliers.map((s) => {
    const own = listings.filter((l) => l.supplier_id === s.supplier_id);
    const cheapest = [...own].sort((a, b) => (listingUnitPriceUSD(a) ?? 0) - (listingUnitPriceUSD(b) ?? 0))[0];
    return {
      name: s.company_name,
      country: s.country,
      moq: cheapest?.moq ?? 0,
      unit: cheapest ? round2(toMYR((cheapest.unit_price_min + cheapest.unit_price_max) / 2, cheapest.currency)) : 0,
      band: s.risk_band,
    };
  });
}

export { calculateLandedCost };
