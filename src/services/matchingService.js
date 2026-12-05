/**
 * matchingService.js - service-layer entry point for ranking.
 *
 * Data access goes through dataAdapter.js only, so swapping local JSON for
 * Member 3's Supabase queries is a one-file change.
 */

import { matchListings } from '../../backend/matching/matcher.js';
import { loadListings, loadSuppliers } from './dataAdapter.js';
import weights from '../config/scoringWeights.js';

/**
 * @param {object} parsedSpec - output of parseSpec()
 * @returns {Promise<{ results: Array<object>, message: string|null }>}
 */
export async function runMatch(parsedSpec, options = {}) {
  const [listings, suppliers] = await Promise.all([loadListings(), loadSuppliers()]);
  return matchListings(parsedSpec, listings, suppliers, options.weights ?? weights);
}

export default runMatch;
