/**
 * riskService.js - service-layer entry point for supplier risk.
 */

import riskRules from '../config/riskRules.js';
import { computeRisk, computeCategoryMedians, listingUnitPriceUSD } from '../../backend/risk/riskScorer.js';
import { loadListings, loadSuppliers } from './dataAdapter.js';

/**
 * Full, traceable risk picture for one supplier.
 * The "representative listing" is the supplier's cheapest one, which is where a
 * price anomaly would most likely be hiding.
 *
 * @param {string} supplierId
 * @returns {Promise<object|null>} null when the supplier does not exist
 */
export async function getSupplierRisk(supplierId) {
  const [suppliers, listings] = await Promise.all([loadSuppliers(), loadListings()]);
  const supplier = suppliers.find((s) => s.supplier_id === supplierId);
  if (!supplier) return null;

  const own = listings.filter((l) => l.supplier_id === supplierId);
  const representative =
    [...own].sort((a, b) => (listingUnitPriceUSD(a) ?? 0) - (listingUnitPriceUSD(b) ?? 0))[0] ?? null;

  const medians = computeCategoryMedians(listings);
  const risk = computeRisk(
    supplier,
    representative,
    representative ? medians[representative.category] ?? null : null,
    riskRules,
  );

  return {
    supplier_id: supplier.supplier_id,
    company_name: supplier.company_name,
    country: supplier.country,
    evaluated_listing_id: representative?.listing_id ?? null,
    risk_score: risk.risk_score,
    risk_band: risk.risk_band,
    guidance: risk.guidance,
    risk_reasons: risk.signals.map((s) => s.reason),
    signals: risk.signals,
  };
}

export default getSupplierRisk;
