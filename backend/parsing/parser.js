/**
 * parser.js - the one entry point: parseRequest(rawText).
 *
 * 1. Try the LLM (only if LLM_API_KEY is set); on any failure/timeout use the
 *    rule-based fallback so the demo never breaks.
 * 2. Validate against contracts/parsedSpec.schema.json. Invalid fields are
 *    downgraded to null / missing rather than repaired with a guess.
 * 3. Compute overall_confidence and missing_fields.
 * 4. Set source to "llm" or "fallback".
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import callLlm from './llmClient.js';
import parseWithRules from './fallbackParser.js';
import { validate } from '../../src/services/schemaValidator.js';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(
  readFileSync(join(here, '..', '..', 'contracts', 'parsedSpec.schema.json'), 'utf8'),
);

export const SPEC_FIELDS = [
  'product',
  'specification',
  'customisation',
  'quantity',
  'target_unit_price',
  'currency',
  'destination_port',
  'destination_country',
  'lead_time_days',
];

const NUMERIC_FIELDS = new Set(['quantity', 'target_unit_price', 'lead_time_days']);

const CONFIDENCE_WEIGHTS = { high: 1, medium: 0.6, low: 0.3, none: 0 };

function missingField() {
  return { value: null, confidence: 'none', status: 'missing' };
}

/** Coerce one raw field (from LLM or fallback) into a valid wrapper or missing. */
function normalizeField(name, raw) {
  if (raw === null || raw === undefined) return missingField();

  // Allow the LLM to return a bare value instead of a wrapper.
  const wrapped =
    typeof raw === 'object' && raw !== null && 'value' in raw
      ? raw
      : { value: raw, confidence: 'medium', status: 'ok' };

  let value = wrapped.value;
  if (value === null || value === undefined || value === '') return missingField();

  if (NUMERIC_FIELDS.has(name)) {
    const n = Number(String(value).replace(/,/g, ''));
    if (!Number.isFinite(n)) return missingField();
    value = n;
  } else if (typeof value !== 'string') {
    value = String(value);
  } else {
    value = value.trim();
    if (!value) return missingField();
  }

  if (name === 'currency') {
    value = value.toUpperCase();
    if (!['MYR', 'USD', 'CNY', 'INR', 'BDT'].includes(value)) return missingField();
  }

  const confidence = ['high', 'medium', 'low', 'none'].includes(wrapped.confidence)
    ? wrapped.confidence
    : 'low';
  const status = confidence === 'low' ? 'uncertain' : 'ok';

  return { value, confidence, status };
}

/** Rebuild a candidate spec from whatever the extractor returned. */
function buildSpec(raw, source, rawText) {
  const spec = {};
  for (const name of SPEC_FIELDS) spec[name] = normalizeField(name, raw?.[name]);

  spec.raw_text = rawText;
  spec.overall_confidence = 'none';
  spec.missing_fields = [];
  spec.source = source;
  return spec;
}

/**
 * Validate and downgrade only the offending fields. Error paths look like
 * "$.quantity.value: ..." so we can map them back to a single field.
 */
function enforceSchema(spec) {
  for (let pass = 0; pass < 3; pass++) {
    const errors = validate(schema, spec);
    if (!errors.length) return spec;
    let changed = false;
    for (const error of errors) {
      const match = error.match(/^\$\.([A-Za-z_]+)(?:\.|\[|:)/);
      if (match && SPEC_FIELDS.includes(match[1])) {
        spec[match[1]] = missingField();
        changed = true;
      }
    }
    if (!changed) break; // non-field error (e.g. raw_text): leave as is
  }
  return spec;
}

function computeConfidenceAndMissing(spec) {
  const missing = [];
  let score = 0;
  for (const name of SPEC_FIELDS) {
    const f = spec[name];
    if (f.status === 'missing' || f.value === null) {
      missing.push(name);
      continue;
    }
    score += CONFIDENCE_WEIGHTS[f.confidence] ?? 0;
  }
  spec.missing_fields = missing;

  const maxScore = SPEC_FIELDS.length;
  const ratio = score / maxScore;
  if (ratio === 0) spec.overall_confidence = 'none';
  else if (ratio >= 0.8) spec.overall_confidence = 'high';
  else if (ratio >= 0.5) spec.overall_confidence = 'medium';
  else spec.overall_confidence = 'low';
  return spec;
}

/**
 * Parse a free-text buyer request into a validated parsedSpec.
 * Never throws: any LLM problem degrades to the rule-based parser.
 */
export async function parseRequest(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text) {
    return computeConfidenceAndMissing(
      buildSpec({}, 'fallback', ''),
    );
  }

  let raw = null;
  let source = 'fallback';

  try {
    raw = await callLlm(text);
    source = 'llm';
  } catch {
    raw = parseWithRules(text);
    source = 'fallback';
  }

  // If the LLM produced something unusable (not an object), fall back cleanly.
  if (!raw || typeof raw !== 'object') {
    raw = parseWithRules(text);
    source = 'fallback';
  }

  const spec = buildSpec(raw, source, text);
  enforceSchema(spec);
  return computeConfidenceAndMissing(spec);
}

export default parseRequest;
