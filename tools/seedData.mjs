/**
 * seedData.mjs - one-off, reproducible generator for data/suppliers.json and
 * data/listings.json. Run `node tools/seedData.mjs`.
 *
 * The dataset is seeded (not scraped) so Member 4 never blocks on Member 3.
 * risk_score / risk_band / risk_reasons are computed with the REAL risk scorer,
 * so the seed can never disagree with src/config/riskRules.js.
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fromUSD } from '../src/config/scoringWeights.js';
import riskRules from '../src/config/riskRules.js';
import { computeRisk, computeCategoryMedians, listingUnitPriceUSD } from '../backend/risk/riskScorer.js';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'data');

// ---------------------------------------------------------------- suppliers
// [id, name, country, region, marketplace, categories, years, verified, response, certs, {c,f,d}]
const SUPPLIERS = [
  ['SUP-001', 'GreenPack Manufacturing Sdn Bhd', 'Malaysia', 'Selangor', 'Alibaba', ['paper cups', 'paper packaging'], 11, true, 0.94, ['FDA', 'ISO9001', 'FSC'], { completed: 30, failed: 1, disputed: 1 }],
  ['SUP-002', 'Penang Paper Cup Industries', 'Malaysia', 'Penang', 'Alibaba', ['paper cups'], 8, true, 0.9, ['FDA', 'FSC'], { completed: 64, failed: 0, disputed: 0 }],
  ['SUP-003', 'Southern Cup Works', 'Malaysia', 'Johor', 'Global Sources', ['paper cups'], 5, true, 0.82, ['ISO9001'], { completed: 22, failed: 0, disputed: 1 }],
  ['SUP-004', 'Yiwu Bright Cup Co Ltd', 'China', 'Zhejiang', 'Alibaba', ['paper cups', 'paper packaging'], 7, true, 0.88, ['FDA', 'ISO9001'], { completed: 140, failed: 2, disputed: 1 }],
  ['SUP-005', 'Guangdong FastCup Industrial', 'China', 'Guangdong', 'Alibaba', ['paper cups'], 4, true, 0.7, ['ISO9001'], { completed: 35, failed: 1, disputed: 2 }],
  ['SUP-006', 'Fujian EcoCup Packaging', 'China', 'Fujian', 'Alibaba', ['paper cups'], 6, true, 0.85, ['FDA', 'ISO9001', 'FSC'], { completed: 52, failed: 0, disputed: 0 }],
  ['SUP-007', 'Gujarat Paper Converters', 'India', 'Gujarat', 'IndiaMART', ['paper cups'], 9, false, 0.66, ['ISO9001'], { completed: 28, failed: 1, disputed: 0 }],
  ['SUP-008', 'Chennai Cup & Carton', 'India', 'Tamil Nadu', 'IndiaMART', ['paper cups', 'paper packaging'], 3, false, 0.58, [], { completed: 12, failed: 1, disputed: 1 }],
  ['SUP-009', 'Saigon Cup JSC', 'Vietnam', 'Binh Duong', 'Alibaba', ['paper cups'], 6, true, 0.8, ['FDA'], { completed: 40, failed: 3, disputed: 2 }],
  ['SUP-010', 'Hanoi Paper Products', 'Vietnam', 'Hanoi', 'Alibaba', ['paper cups'], 4, false, 0.62, ['ISO9001'], { completed: 18, failed: 0, disputed: 1 }],
  ['SUP-011', 'Dhaka Paper Mills', 'Bangladesh', 'Dhaka', 'Direct', ['paper cups', 'paper bags'], 7, true, 0.76, ['ISO9001', 'HACCP'], { completed: 31, failed: 1, disputed: 0 }],
  ['SUP-012', 'Chittagong Packaging Ltd', 'Bangladesh', 'Chittagong', 'Alibaba', ['paper cups'], 2, false, 0.38, [], { completed: 5, failed: 1, disputed: 1 }],
  ['SUP-013', 'Shenzhen BoxPro Packaging', 'China', 'Guangdong', 'Alibaba', ['paper packaging'], 10, true, 0.92, ['ISO9001', 'FSC'], { completed: 210, failed: 1, disputed: 0 }],
  ['SUP-014', 'Ningbo Carton Group', 'China', 'Ningbo', 'Made-in-China', ['paper packaging'], 8, true, 0.87, ['ISO9001'], { completed: 96, failed: 0, disputed: 1 }],
  ['SUP-015', 'Mumbai Corrugated Industries', 'India', 'Maharashtra', 'IndiaMART', ['paper packaging'], 6, false, 0.71, ['ISO9001'], { completed: 44, failed: 1, disputed: 1 }],
  ['SUP-016', 'KL Box & Board Sdn Bhd', 'Malaysia', 'Selangor', 'Alibaba', ['paper packaging'], 9, true, 0.89, ['FSC', 'ISO9001'], { completed: 73, failed: 0, disputed: 0 }],
  ['SUP-017', 'Northern Packaging Penang', 'Malaysia', 'Penang', 'Global Sources', ['paper packaging', 'paper bags'], 9, true, 0.88, ['FSC', 'ISO9001'], { completed: 60, failed: 0, disputed: 0 }],
  ['SUP-018', 'Vietnam Box Factory', 'Vietnam', 'Ho Chi Minh City', 'Alibaba', ['paper packaging'], 3, true, 0.74, ['ISO9001'], { completed: 15, failed: 0, disputed: 1 }],
  ['SUP-019', 'Bengal Carton Industries', 'Bangladesh', 'Dhaka', 'Direct', ['paper packaging'], 5, false, 0.55, [], { completed: 9, failed: 1, disputed: 0 }],
  ['SUP-020', 'Zhejiang Gift Box Co', 'China', 'Zhejiang', 'Alibaba', ['paper packaging'], 12, true, 0.81, ['FSC'], { completed: 88, failed: 2, disputed: 2 }],
  ['SUP-021', 'Hebei Paper Bag Works', 'China', 'Hebei', 'Alibaba', ['paper bags'], 7, true, 0.83, ['ISO9001'], { completed: 60, failed: 1, disputed: 0 }],
  ['SUP-022', 'Delhi Kraft Bags', 'India', 'Delhi', 'IndiaMART', ['paper bags'], 5, false, 0.64, [], { completed: 20, failed: 1, disputed: 1 }],
  ['SUP-023', 'Ipoh Paper Bag Sdn Bhd', 'Malaysia', 'Perak', 'Direct', ['paper bags'], 4, true, 0.79, ['FSC'], { completed: 26, failed: 0, disputed: 0 }],
  ['SUP-024', 'Padma Bag Manufacturing', 'Bangladesh', 'Dhaka', 'Alibaba', ['paper bags'], 6, false, 0.52, ['HACCP'], { completed: 14, failed: 2, disputed: 1 }],
  ['SUP-025', 'Dhaka Apparel Export', 'Bangladesh', 'Dhaka', 'Direct', ['garments'], 8, true, 0.86, ['ISO9001', 'OEKO-TEX'], { completed: 120, failed: 1, disputed: 0 }],
  ['SUP-026', 'Tirupur Knitwear', 'India', 'Tamil Nadu', 'IndiaMART', ['garments'], 10, true, 0.91, ['OEKO-TEX', 'ISO9001'], { completed: 180, failed: 0, disputed: 1 }],
  ['SUP-027', 'Saigon Garment Co', 'Vietnam', 'Ho Chi Minh City', 'Alibaba', ['garments'], 4, false, 0.68, [], { completed: 22, failed: 1, disputed: 0 }],
  ['SUP-028', 'Taizhou Plastics Manufacturing', 'China', 'Zhejiang', 'Alibaba', ['plastic containers'], 9, true, 0.9, ['FDA', 'ISO9001'], { completed: 150, failed: 0, disputed: 0 }],
  ['SUP-029', 'Selangor Plastic Moulding', 'Malaysia', 'Selangor', 'Direct', ['plastic containers'], 6, true, 0.84, ['FDA'], { completed: 48, failed: 0, disputed: 0 }],
  ['SUP-030', 'Ahmedabad Polymers', 'India', 'Gujarat', 'IndiaMART', ['plastic containers'], 3, false, 0.6, [], { completed: 11, failed: 1, disputed: 0 }],
];

// ---------------------------------------------------------------- listings
// [id, supplier, title, category, material, size, finish, wallType, printMax,
//  usdMin, usdMax, currency, moq, leadDays, customisation, toolingUSD, weightG]
const LISTINGS = [
  // paper cups - 24
  ['LST-001', 'SUP-001', '12oz Double Wall Kraft Paper Coffee Cup with Logo Print', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 6, 0.072, 0.083, 'MYR', 3000, 30, true, 0, 14.5],
  ['LST-002', 'SUP-001', '16oz Double Wall Kraft Coffee Cup', 'paper cups', 'kraft paper', '16oz', 'matte', 'double wall', 6, 0.095, 0.11, 'MYR', 3000, 32, true, 0, 17],
  ['LST-003', 'SUP-002', '12oz Double Wall White Paper Cup', 'paper cups', 'white paper', '12oz', 'glossy', 'double wall', 4, 0.07, 0.078, 'MYR', 2000, 25, true, 0, 14],
  ['LST-004', 'SUP-002', '8oz Single Wall Hot Cup', 'paper cups', 'white paper', '8oz', 'glossy', 'single wall', 2, 0.042, 0.048, 'MYR', 2000, 22, true, 0, 10.5],
  ['LST-005', 'SUP-003', '12oz Double Wall Custom Print Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 5, 0.075, 0.085, 'MYR', 5000, 35, true, 0, 14.8],
  ['LST-006', 'SUP-003', '12oz Ripple Wall Coffee Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'ripple wall', 4, 0.09, 0.1, 'MYR', 5000, 40, true, 0, 16.2],
  ['LST-007', 'SUP-004', '12oz Double Wall Paper Cup Bulk', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 6, 0.06, 0.068, 'CNY', 5000, 28, true, 0, 14],
  ['LST-008', 'SUP-004', '16oz Double Wall Paper Cup', 'paper cups', 'kraft paper', '16oz', 'matte', 'double wall', 6, 0.08, 0.09, 'CNY', 5000, 30, true, 0, 16.8],
  ['LST-009', 'SUP-005', '12oz Double Wall Coffee Cup Factory Direct', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 2, 0.036, 0.041, 'CNY', 8000, 55, true, 1100, 13],
  ['LST-010', 'SUP-005', '12oz Double Wall Cup Low Price', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 2, 0.038, 0.043, 'CNY', 8000, 55, true, 1100, 13.2],
  ['LST-011', 'SUP-006', '12oz Double Wall Eco Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 6, 0.062, 0.07, 'CNY', 3000, 26, true, 0, 14.2],
  ['LST-012', 'SUP-006', '8oz Double Wall Eco Cup', 'paper cups', 'kraft paper', '8oz', 'matte', 'double wall', 4, 0.045, 0.05, 'CNY', 3000, 24, true, 0, 10.8],
  ['LST-013', 'SUP-007', '12oz Double Wall Paper Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 4, 0.064, 0.072, 'INR', 5000, 30, true, 0, 14.1],
  ['LST-014', 'SUP-007', '16oz Double Wall Paper Cup', 'paper cups', 'kraft paper', '16oz', 'matte', 'double wall', 4, 0.085, 0.095, 'INR', 5000, 32, true, 0, 16.5],
  ['LST-015', 'SUP-008', '12oz Double Wall Hot Cup', 'paper cups', 'white paper', '12oz', 'glossy', 'double wall', 6, 0.066, 0.074, 'INR', 4000, 34, true, 0, 14.3],
  ['LST-016', 'SUP-008', '12oz Single Wall Hot Cup', 'paper cups', 'white paper', '12oz', 'glossy', 'single wall', 2, 0.048, 0.055, 'INR', 4000, 30, true, 0, 12],
  ['LST-017', 'SUP-009', '12oz Double Wall Cup Vietnam', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 6, 0.058, 0.064, 'USD', 3000, 25, true, 0, 14],
  ['LST-018', 'SUP-009', '16oz Double Wall Cup', 'paper cups', 'kraft paper', '16oz', 'matte', 'double wall', 6, 0.075, 0.082, 'USD', 3000, 27, true, 0, 16.4],
  ['LST-019', 'SUP-010', '12oz Double Wall Coffee Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 4, 0.068, 0.076, 'USD', 5000, 33, true, 0, 14.2],
  ['LST-020', 'SUP-010', '8oz Single Wall Coffee Cup', 'paper cups', 'kraft paper', '8oz', 'matte', 'single wall', 2, 0.04, 0.046, 'USD', 5000, 28, true, 0, 10.6],
  ['LST-021', 'SUP-011', '12oz Double Wall Cup Bangladesh', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 4, 0.06, 0.068, 'BDT', 5000, 40, true, 0, 14.1],
  ['LST-022', 'SUP-011', '12oz Double Wall Bulk Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 4, 0.058, 0.064, 'BDT', 10000, 45, true, 0, 13.9],
  ['LST-023', 'SUP-012', '12oz Double Wall Paper Cup', 'paper cups', 'kraft paper', '12oz', 'matte', 'double wall', 3, 0.052, 0.06, 'BDT', 3000, 38, true, 0, 13.8],
  ['LST-024', 'SUP-012', '16oz Double Wall Paper Cup', 'paper cups', 'kraft paper', '16oz', 'matte', 'double wall', 3, 0.07, 0.078, 'BDT', 3000, 40, true, 0, 16],

  // paper packaging - 20
  ['LST-025', 'SUP-013', 'Corrugated Shipping Box 30x20x15cm', 'paper packaging', 'corrugated board', '30x20x15cm', 'uncoated', 'single wall', 4, 0.28, 0.34, 'CNY', 1000, 25, true, 300, 180],
  ['LST-026', 'SUP-013', 'Kraft Mailer Box with Logo', 'paper packaging', 'kraft board', '20x15x8cm', 'matte', 'single wall', 6, 0.42, 0.52, 'CNY', 1000, 28, true, 450, 150],
  ['LST-027', 'SUP-013', 'Printed Corrugated Box', 'paper packaging', 'corrugated board', '40x30x25cm', 'uncoated', 'double wall', 4, 0.55, 0.68, 'CNY', 500, 30, true, 500, 320],
  ['LST-028', 'SUP-014', 'RSC Carton Box 25x25x20cm', 'paper packaging', 'corrugated board', '25x25x20cm', 'uncoated', 'single wall', 2, 0.24, 0.3, 'CNY', 2000, 30, false, 0, 160],
  ['LST-029', 'SUP-014', 'Heavy Duty Double Wall Carton', 'paper packaging', 'corrugated board', '50x40x30cm', 'uncoated', 'double wall', 2, 0.62, 0.75, 'CNY', 1000, 34, false, 0, 420],
  ['LST-030', 'SUP-015', 'Printed Shipping Box', 'paper packaging', 'corrugated board', '30x20x15cm', 'printed', 'single wall', 6, 0.3, 0.38, 'INR', 1000, 28, true, 350, 175],
  ['LST-031', 'SUP-015', 'Ecommerce Mailer Box', 'paper packaging', 'kraft board', '22x16x8cm', 'matte', 'single wall', 6, 0.4, 0.48, 'INR', 1500, 26, true, 400, 140],
  ['LST-032', 'SUP-015', 'Bulk Carton Box', 'paper packaging', 'corrugated board', '45x35x30cm', 'uncoated', 'double wall', 2, 0.5, 0.6, 'INR', 2000, 32, false, 0, 360],
  ['LST-033', 'SUP-016', 'Kraft Mailer Box Malaysia', 'paper packaging', 'kraft board', '20x15x8cm', 'matte', 'single wall', 6, 0.45, 0.55, 'MYR', 1000, 22, true, 400, 150],
  ['LST-034', 'SUP-016', 'Corrugated Shipping Box 30x20x15cm', 'paper packaging', 'corrugated board', '30x20x15cm', 'uncoated', 'single wall', 2, 0.32, 0.38, 'MYR', 1500, 20, false, 0, 180],
  ['LST-035', 'SUP-016', 'Double Wall Export Carton', 'paper packaging', 'corrugated board', '50x40x30cm', 'uncoated', 'double wall', 2, 0.68, 0.82, 'MYR', 800, 25, false, 0, 430],
  ['LST-036', 'SUP-017', 'Custom Printed Mailer Box', 'paper packaging', 'kraft board', '22x16x8cm', 'matte', 'single wall', 6, 0.44, 0.53, 'MYR', 2000, 25, true, 380, 145],
  ['LST-037', 'SUP-017', 'Corrugated Box 30x20x15cm Penang', 'paper packaging', 'corrugated board', '30x20x15cm', 'uncoated', 'single wall', 2, 0.31, 0.37, 'MYR', 2000, 24, false, 0, 178],
  ['LST-038', 'SUP-018', 'Printed Mailer Box Vietnam', 'paper packaging', 'kraft board', '20x15x8cm', 'matte', 'single wall', 6, 0.41, 0.49, 'USD', 1000, 30, true, 380, 148],
  ['LST-039', 'SUP-018', 'Export Carton Box', 'paper packaging', 'corrugated board', '45x35x30cm', 'uncoated', 'double wall', 2, 0.56, 0.66, 'USD', 1000, 32, false, 0, 370],
  ['LST-040', 'SUP-019', 'Kraft Mailer Box Dhaka', 'paper packaging', 'kraft board', '20x15x8cm', 'matte', 'single wall', 4, 0.36, 0.44, 'BDT', 2000, 42, true, 320, 150],
  ['LST-041', 'SUP-019', 'Corrugated Shipping Carton', 'paper packaging', 'corrugated board', '30x20x15cm', 'uncoated', 'single wall', 2, 0.27, 0.33, 'BDT', 3000, 40, false, 0, 172],
  ['LST-042', 'SUP-019', 'Double Wall Export Carton', 'paper packaging', 'corrugated board', '50x40x30cm', 'uncoated', 'double wall', 2, 0.58, 0.7, 'BDT', 1000, 45, false, 0, 425],
  ['LST-043', 'SUP-020', 'Rigid Gift Box with Foil Logo', 'paper packaging', 'rigid greyboard', '25x20x8cm', 'foil stamped', 'rigid', 4, 1.1, 1.4, 'CNY', 500, 45, true, 1500, 260],
  ['LST-044', 'SUP-020', 'Premium Rigid Box', 'paper packaging', 'rigid greyboard', '30x25x10cm', 'matte laminate', 'rigid', 3, 1.3, 1.65, 'CNY', 500, 48, true, 1800, 340],

  // paper bags - 8
  ['LST-045', 'SUP-021', 'Kraft Paper Bag with Twisted Handle', 'paper bags', 'kraft paper', '25x35cm', 'matte', 'single wall', 4, 0.13, 0.17, 'CNY', 5000, 28, true, 200, 22],
  ['LST-046', 'SUP-021', 'Printed Paper Shopping Bag', 'paper bags', 'art paper', '30x40cm', 'glossy', 'single wall', 6, 0.2, 0.26, 'CNY', 3000, 30, true, 300, 30],
  ['LST-047', 'SUP-022', 'Brown Kraft Bag Medium', 'paper bags', 'kraft paper', '25x35cm', 'matte', 'single wall', 2, 0.12, 0.16, 'INR', 5000, 26, false, 0, 20],
  ['LST-048', 'SUP-022', 'Custom Printed Paper Bag', 'paper bags', 'art paper', '30x40cm', 'glossy', 'double wall', 6, 0.22, 0.28, 'INR', 3000, 30, true, 280, 32],
  ['LST-049', 'SUP-023', 'Kraft Paper Bag Perak', 'paper bags', 'kraft paper', '25x35cm', 'matte', 'single wall', 4, 0.16, 0.21, 'MYR', 3000, 20, true, 180, 21],
  ['LST-050', 'SUP-023', 'Luxury Printed Gift Bag', 'paper bags', 'art paper', '30x40cm', 'glossy', 'double wall', 6, 0.3, 0.38, 'MYR', 2000, 24, true, 320, 33],
  ['LST-051', 'SUP-024', 'Paper Carry Bag', 'paper bags', 'kraft paper', '25x35cm', 'matte', 'single wall', 3, 0.11, 0.15, 'BDT', 5000, 38, false, 0, 20],
  ['LST-052', 'SUP-024', 'Printed Paper Bag Bulk', 'paper bags', 'art paper', '30x40cm', 'glossy', 'single wall', 4, 0.19, 0.25, 'BDT', 5000, 42, true, 250, 28],

  // garments - 4 (distractor category)
  ['LST-053', 'SUP-025', 'Cotton T-Shirt 180gsm', 'garments', 'cotton', 'M-L', 'printed', null, 4, 3.2, 3.9, 'BDT', 1000, 35, true, 0, 200],
  ['LST-054', 'SUP-025', 'Polo Shirt 220gsm', 'garments', 'cotton pique', 'M-XL', 'embroidered', null, 3, 5.5, 6.8, 'BDT', 500, 38, true, 0, 240],
  ['LST-055', 'SUP-026', 'Cotton T-Shirt Tirupur', 'garments', 'cotton', 'M-L', 'printed', null, 4, 3.4, 4.1, 'INR', 1000, 32, true, 0, 195],
  ['LST-056', 'SUP-027', 'Cotton T-Shirt Vietnam', 'garments', 'cotton', 'S-XL', 'printed', null, 5, 3.6, 4.4, 'USD', 800, 30, true, 0, 205],

  // plastic containers - 4 (distractor category)
  ['LST-057', 'SUP-028', '500ml PP Food Container', 'plastic containers', 'PP plastic', '500ml', 'clear', null, 0, 0.16, 0.21, 'CNY', 5000, 25, false, 0, 35],
  ['LST-058', 'SUP-028', '1000ml PP Food Container', 'plastic containers', 'PP plastic', '1000ml', 'clear', null, 0, 0.24, 0.3, 'CNY', 5000, 26, false, 0, 58],
  ['LST-059', 'SUP-029', '500ml PP Container Klang', 'plastic containers', 'PP plastic', '500ml', 'clear', null, 2, 0.19, 0.24, 'MYR', 3000, 18, true, 300, 36],
  ['LST-060', 'SUP-030', '500ml Food Container India', 'plastic containers', 'PP plastic', '500ml', 'clear', null, 0, 0.15, 0.2, 'INR', 5000, 30, false, 0, 34],
];

// ---------------------------------------------------------------- conversion
function money(usd, currency) {
  const v = fromUSD(usd, currency);
  if (v >= 10) return Math.round(v * 100) / 100;
  if (v >= 1) return Math.round(v * 1000) / 1000;
  return Math.round(v * 10000) / 10000;
}

const listings = LISTINGS.map(
  ([id, supplier_id, title, category, material, size, finish, wall, printMax, usdMin, usdMax, currency, moq, lead, custom, toolingUSD, weight]) => ({
    listing_id: id,
    supplier_id,
    product_title: title,
    category,
    attributes: {
      material,
      size,
      finish,
      wall_type: wall,
      print_colours_max: printMax,
    },
    unit_price_min: money(usdMin, currency),
    unit_price_max: money(usdMax, currency),
    currency,
    moq,
    lead_time_days: lead,
    customisation_available: custom,
    tooling_cost: toolingUSD === 0 ? 0 : Math.round(fromUSD(toolingUSD, currency)),
    unit_weight_grams: weight,
  }),
);

const medians = computeCategoryMedians(listings);

const suppliers = SUPPLIERS.map(
  ([supplier_id, company_name, country, region, source_marketplace, categories, years_active, verified_status, response_rate, certifications, deal_history]) => {
    const own = listings.filter((l) => l.supplier_id === supplier_id);
    // representative listing = cheapest one (worst-case price anomaly exposure)
    const rep = [...own].sort((a, b) => (listingUnitPriceUSD(a) ?? 0) - (listingUnitPriceUSD(b) ?? 0))[0] ?? null;
    const { risk_score, risk_band, signals } = computeRisk(
      { years_active, verified_status, response_rate, certifications, deal_history },
      rep,
      rep ? medians[rep.category] : null,
      riskRules,
    );
    return {
      supplier_id,
      company_name,
      country,
      region,
      source_marketplace,
      categories,
      years_active,
      verified_status,
      response_rate,
      certifications,
      deal_history,
      risk_score,
      risk_band,
      risk_reasons: signals.map((s) => s.reason),
    };
  },
);

writeFileSync(join(dataDir, 'listings.json'), JSON.stringify(listings, null, 2) + '\n');
writeFileSync(join(dataDir, 'suppliers.json'), JSON.stringify(suppliers, null, 2) + '\n');

console.log(`wrote ${suppliers.length} suppliers, ${listings.length} listings`);
console.log('category medians (USD):', medians);
console.log('risk bands:', suppliers.reduce((acc, s) => ((acc[s.risk_band] = (acc[s.risk_band] ?? 0) + 1), acc), {}));
