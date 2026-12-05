/**
 * parseService.js - service-layer entry point used by the API/routes layer.
 */

import { parseRequest } from '../../backend/parsing/parser.js';

/**
 * Parse a free-text buyer request into a validated parsedSpec.
 * Never throws and never returns an unvalidated shape.
 * @param {string} rawText
 * @returns {Promise<object>} parsedSpec per contracts/parsedSpec.schema.json
 */
export async function parseSpec(rawText) {
  return parseRequest(rawText);
}

export default parseSpec;
