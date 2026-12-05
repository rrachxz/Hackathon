/**
 * testRequests.js - ten varied, plain-language buyer requests with explicit
 * expectations. Mixed English / casual Malay. Each expectation is either about
 * the parsed fields (must parse / must stay missing) or about the ranking.
 *
 * These are assertions about the ENGINE, not per-test hacks: when one fails we
 * fix the scorer logic or the seeded dataset and rerun.
 */

export const testRequests = [
  {
    id: 'R01',
    label: 'Coffee cups (English, full spec)',
    text: 'I need 5,000 kraft paper coffee cups, 12oz, double wall, printed with my logo in two colours. Delivered to Port Klang within six weeks. Budget around 40 sen a cup.',
    expect: {
      fields: {
        product: 'Kraft paper coffee cup',
        specification: '12oz, double wall',
        customisation: 'Two-colour logo print',
        quantity: 5000,
        target_unit_price: 0.4,
        currency: 'MYR',
        destination_port: 'Port Klang',
        destination_country: 'Malaysia',
        lead_time_days: 42,
      },
      missing: [],
      rank1In: ['SUP-006', 'SUP-001', 'SUP-003'],
      rank1NotIn: ['SUP-005', 'SUP-009'],
    },
  },
  {
    id: 'R02',
    label: 'Mailer boxes, no price given',
    text: 'We need 2,000 printed mailer boxes in kraft board, delivered to Penang in eight weeks. One colour logo printing is enough.',
    expect: {
      fields: { quantity: 2000, destination_country: 'Malaysia', lead_time_days: 56 },
      missing: ['target_unit_price', 'currency'],
      priceNeutral: true,
      rank1In: ['SUP-013', 'SUP-016', 'SUP-017'],
    },
  },
  {
    id: 'R03',
    label: 'Paper bags (Malay, target price spelled with RM)',
    text: 'Saya perlukan 8,000 beg kertas untuk kedai saya, 25x35cm, cetak logo satu warna. Hantar ke Pelabuhan Klang. Bajet 0.90 RM seunit, dalam 3 minggu.',
    expect: {
      fields: {
        quantity: 8000,
        target_unit_price: 0.9,
        currency: 'MYR',
        destination_country: 'Malaysia',
        lead_time_days: 21,
      },
      missing: [],
      rank1In: ['SUP-023'],
    },
  },
  {
    id: 'R04',
    label: 'Plastic containers (distractor category, USD budget)',
    text: '3,000 pieces of 500ml PP food containers, delivered to Chittagong within 5 weeks. Budget USD 0.30 per piece.',
    expect: {
      fields: { quantity: 3000, target_unit_price: 0.3, currency: 'USD', destination_country: 'Bangladesh', lead_time_days: 35 },
      missing: [],
      rank1In: ['SUP-029'],
    },
  },
  {
    id: 'R05',
    label: 'Cups (casual Malay, 35 sen, tight deadline)',
    text: 'Saya nak 3,000 cawan kertas 12oz double wall, cetak logo 2 warna. Hantar ke Port Klang dalam 4 minggu. Harga 35 sen satu.',
    expect: {
      fields: { quantity: 3000, target_unit_price: 0.35, currency: 'MYR', lead_time_days: 28 },
      missing: [],
      rank1In: ['SUP-002'],
    },
  },
  {
    id: 'R06',
    label: 'Bulk cups with NO price (must stay unknown)',
    text: 'Need 12,000 double wall paper cups 12oz for a cafe chain, deliver to Chittagong in 6 weeks.',
    expect: {
      fields: { quantity: 12000, destination_country: 'Bangladesh', lead_time_days: 42 },
      missing: ['target_unit_price', 'currency'],
      priceNeutral: true,
      rank1NotIn: ['SUP-005', 'SUP-009'],
    },
  },
  {
    id: 'R07',
    label: 'Boxes with NO deadline (neutral lead time)',
    text: '1,000 kraft mailer boxes to Penang. Budget RM 0.35 per box.',
    expect: {
      fields: { quantity: 1000, destination_country: 'Malaysia', currency: 'MYR' },
      missing: ['lead_time_days'],
      leadNeutral: true,
      rank1In: ['SUP-013', 'SUP-016', 'SUP-017'],
    },
  },
  {
    id: 'R08',
    label: 'Destination outside the corridor (no results)',
    text: '5,000 12oz double wall paper cups delivered to Hamburg, Germany within 30 days. Budget 0.08 USD each.',
    expect: {
      fields: { destination_country: 'Germany' },
      noResults: true,
    },
  },
  {
    id: 'R09',
    label: 'Tiny order vs huge supplier MOQ (no results)',
    text: '200 pieces of 12oz double wall paper cups, printed with one colour, Port Klang.',
    expect: {
      fields: { quantity: 200 },
      noResults: true,
    },
  },
  {
    id: 'R10',
    label: 'Garments (distractor must not rank paper products)',
    text: 'I need 1,000 cotton t-shirts, M-L, printed in 3 colours, delivered to Chittagong in 4 weeks. Budget USD 4.50 each.',
    expect: {
      fields: { quantity: 1000, currency: 'USD', destination_country: 'Bangladesh', lead_time_days: 28 },
      rank1In: ['SUP-025', 'SUP-026', 'SUP-027'],
    },
  },
];

export default testRequests;
