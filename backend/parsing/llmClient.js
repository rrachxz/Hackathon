/**
 * llmClient.js - calls ONE OpenAI-compatible LLM endpoint for structured extraction
 * of a parsedSpec.
 *
 * Config comes from the environment ONLY (LLM_BASE_URL, LLM_MODEL, LLM_API_KEY),
 * loaded from the project root .env when missing. No key -> callLlm() rejects
 * immediately and parser.js falls back to the rule-based parser. 8s timeout,
 * 1 retry.
 *
 * Never log or return the API key. Never throw on missing config at import time.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export const TIMEOUT_MS = 8000;
export const MAX_RETRIES = 1;

// If the configured model has been retired by the provider (404 model_not_found),
// try these OpenAI-compatible models on the same endpoint before falling back to
// the rule parser. This only reacts to an unknown model, never to bad input.
export const MODEL_FALLBACKS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];

/** Tiny .env parser: fills process.env only for keys that are not already set. */
function loadDotEnv() {
  if (process.env.LLM_API_KEY && process.env.LLM_BASE_URL) return;
  try {
    const content = readFileSync(join(here, '..', '..', '.env'), 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match) continue;
      if (process.env[match[1]]) continue;
      let value = match[2];
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  } catch {
    // No .env file: caller simply gets "LLM_API_KEY not set" and falls back.
  }
}

const SYSTEM_PROMPT = `You extract structured sourcing requirements from a buyer message for a B2B import platform.

Rules:
- Extract ONLY what is written in the text. Never guess or invent a value.
- If a field is not present, return {"value": null, "confidence": "none", "status": "missing"}.
- Convert "sen" to MYR: 40 sen = 0.40 MYR. Convert "taka"/"tk" to BDT.
- Convert weeks to days: 6 weeks = 42 days.
- Expand shorthand like "5k" to 5000.
- currency is an uppercase ISO code (MYR, USD, CNY, INR, BDT) only when stated by a price unit.
- destination_country may come from a stated country OR from the country of a stated known port (e.g. Port Klang -> Malaysia).
- Numbers must be JSON numbers, not strings.
- Give each field a confidence of "high", "medium", "low" or "none"; status is "ok" unless the field is missing.
- product is a short singular noun phrase, e.g. "Kraft paper coffee cup".
- specification holds size/material/wall/finish only, e.g. "12oz, double wall"; do not repeat printing or customisation there.
- customisation holds printing/branding as a short label, e.g. "Two-colour logo print" (spell the count as a word).
- Return ONLY the JSON object. No prose, no markdown.

JSON shape:
{
  "product": {"value": string|null, "confidence": string, "status": string},
  "specification": {"value": string|null, "confidence": string, "status": string},
  "customisation": {"value": string|null, "confidence": string, "status": string},
  "quantity": {"value": number|null, "confidence": string, "status": string},
  "target_unit_price": {"value": number|null, "confidence": string, "status": string},
  "currency": {"value": string|null, "confidence": string, "status": string},
  "destination_port": {"value": string|null, "confidence": string, "status": string},
  "destination_country": {"value": string|null, "confidence": string, "status": string},
  "lead_time_days": {"value": number|null, "confidence": string, "status": string}
}`;

function abortAfter(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function callChatCompletions({ baseUrl, model, apiKey, userContent }) {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const { signal, done } = abortAfter(TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Buyer message:\n"""${userContent}"""` },
        ],
      }),
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const error = new Error(`LLM provider responded ${res.status}: ${text.slice(0, 200)}`);
      error.modelUnavailable = res.status === 404 && /model|not found|not_found/i.test(text);
      throw error;
    }
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) throw new Error('LLM response had no message content');
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object') throw new Error('LLM returned non-object JSON');
    return parsed;
  } finally {
    done();
  }
}

/**
 * Call the configured LLM once (with 1 retry) and return the raw object.
 * Rejects when there is no key, a timeout or an invalid/unusable response.
 */
export async function callLlm(rawText) {
  loadDotEnv();

  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = process.env.LLM_BASE_URL;
  if (!apiKey) throw new Error('LLM_API_KEY not set - using fallback parser');
  if (!baseUrl) throw new Error('LLM_BASE_URL not set - using fallback parser');
  const configured = process.env.LLM_MODEL;
  const models = configured ? [configured, ...MODEL_FALLBACKS.filter((m) => m !== configured)] : MODEL_FALLBACKS;

  let lastError;
  for (const model of models) {
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await callChatCompletions({ baseUrl, model, apiKey, userContent: rawText });
      } catch (err) {
        lastError = err;
        if (err.modelUnavailable) break; // this model does not exist: try the next one
      }
    }
    if (!lastError?.modelUnavailable) break;
  }
  throw lastError;
}

export default callLlm;
