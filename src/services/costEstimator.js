/**
 * costEstimator.js - DEMO freight / duty / tax estimates.
 *
 * The supplier & listing contracts carry tooling_cost and unit_weight_grams but
 * no freight, duty or tax, and the project forbids live freight/duty APIs. This
 * file derives estimates from the data we do have (order weight, origin country)
 * so costService.calculateLandedCost has every input it expects.
 * All rates are MYR and are deliberately simple, flat, and editable here.
 */
export const LOGISTICS = Object.freeze({
  baseFee: { domestic: 80, international: 250 }, // docs, port handling, last mile
  perKg: { China: 2.2, India: 2.6, Vietnam: 2.0, Bangladesh: 2.4, Malaysia: 2.4, domestic: 0.4 },
  dutyRate: 0.05, // flat demo duty on imported goods value
  taxRate: 0, // SST/GST ignored in the demo, same as the prototype
});

const round2 = (n) => Number(n.toFixed(2));

/**
 * @param {{unit_weight_grams:number}} listing
 * @param {{country:string}} supplier
 * @param {number} quantity
 * @param {number} unitMYR  unit price already converted to MYR
 * @param {string} destinationCountry
 */
export function estimateLogistics(listing, supplier, quantity, unitMYR, destinationCountry = 'Malaysia') {
  const domestic = supplier.country === destinationCountry;
  const kg = (Number(listing.unit_weight_grams) * quantity) / 1000;
  const rate = domestic ? LOGISTICS.perKg.domestic : LOGISTICS.perKg[supplier.country] ?? 2.5;
  const base = domestic ? LOGISTICS.baseFee.domestic : LOGISTICS.baseFee.international;
  const goods = unitMYR * quantity;
  return {
    freight: round2(base + kg * rate),
    duty: domestic ? 0 : round2(goods * LOGISTICS.dutyRate),
    tax: round2(goods * LOGISTICS.taxRate),
  };
}
