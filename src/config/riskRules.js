/**
 * riskRules.js - editable risk rules. Everything the risk scorer applies lives
 * here so the rules can be tuned live without touching scorer code.
 *
 * Effects are added to `base`, then clamped to [clamp.min, clamp.max].
 * Every rule that fires is reported in the score's `signals[]` with a reason.
 */

const riskRules = {
  base: 50,
  clamp: { min: 0, max: 100 },

  // Supplier tenure.
  yearsActive: [
    { min: 8, effect: -20, label: 'years active' },
    { min: 3, max: 7, effect: -10, label: 'years active' },
    { max: 2, effect: 15, label: 'years active' },
  ],

  verified: {
    true: { effect: -15, reason: 'Verified by marketplace' },
    false: { effect: 10, reason: 'Not verified by marketplace' },
  },

  // Response rate (0-1). Checked in order; first matching band applies.
  responseRate: [
    { below: 0.5, effect: 15 },
    { atLeast: 0.8, effect: -10 },
  ],

  certifications: {
    relevant: ['FDA', 'ISO', 'BRC', 'FSC', 'HACCP'],
    anyEffect: -10,
    noneEffect: 5,
  },

  priceAnomaly: {
    // price < 60% of the category median is treated as suspiciously cheap.
    thresholdPct: 0.6,
    effect: 25,
  },

  dealHistory: {
    perFailed: 15,
    perDisputed: 10,
    // Completed deals reduce risk, but the whole bonus is capped.
    perCompleted: -3,
    completedCap: -15,
  },

  bands: [
    { max: 35, band: 'Low', guidance: 'Proceed, order a sample' },
    { max: 65, band: 'Medium', guidance: 'Order a sample, use escrow' },
    { max: 100, band: 'High', guidance: 'Request documents before paying' },
  ],

  guidance: {
    Low: 'Proceed, order a sample',
    Medium: 'Order a sample, use escrow',
    High: 'Request documents before paying',
  },

  // Suppliers with this many failed deals (or more) are removed from recommendations.
  failedDealsExclusion: 3,
};

export default riskRules;
