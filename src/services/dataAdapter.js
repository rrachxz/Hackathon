/**
 * dataAdapter.js - the ONLY place that knows where supplier/listing data lives.
 *
 * Today it reads local JSON from data/. To switch to Member 3's Supabase tables,
 * reimplement these three functions with the same signatures returning the same
 * shapes (contracts/supplier.schema.json, contracts/listing.schema.json) and
 * nothing else in Member 4's scope changes.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', '..', 'data');

function readJSON(file) {
  return JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
}

let suppliersCache = null;
let listingsCache = null;

/** @returns {Array<object>} all suppliers */
export async function loadSuppliers() {
  if (!suppliersCache) suppliersCache = readJSON('suppliers.json');
  return suppliersCache;
}

/** @returns {Array<object>} all listings */
export async function loadListings() {
  if (!listingsCache) listingsCache = readJSON('listings.json');
  return listingsCache;
}

/** @returns {Promise<object|undefined>} one supplier by id */
export async function loadSupplierById(supplierId) {
  const suppliers = await loadSuppliers();
  return suppliers.find((s) => s.supplier_id === supplierId);
}

/** @returns {Promise<object|undefined>} one listing by id */
export async function loadListingById(listingId) {
  const listings = await loadListings();
  return listings.find((l) => l.listing_id === listingId);
}
