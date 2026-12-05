/**
 * llmClient.js - calls ONE LLM API for structured extraction of a parsedSpec.
 *
 * Provider and key come from the environment ONLY (LLM_PROVIDER, LLM_API_KEY,
 * optional LLM_MODEL). No key -> callLlm() rejects immediately and the parser
 * silently falls back to the rule-based parser. 8s timeout, 1 retry.
 *
 * Never log or return the API key. Never throw on missing config at import time.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, '..', '..', 'contracts', 'parsedSpec.schema.json');

export const TIMEOUT_MS = 8000;
export const MAX_RETRIES = 1;

const OPENAI_STYLE_ENDPOINTS = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
  together: { url: 'https://api.together.xyz/v1/chat/completions', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' },
  mistral: { url: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
};

const SYSTEM_PROMPT = `You extract structured sourcing requirements from a buyer message for a B2B import platform.

Rules:
- Extract ONLY what is written in the text. Never guess or invent a value.
- If a field is not present, return value null, confidence "none", status "missing".
- Convert "sen" to MYR: 40 sen = 0.40 MYR.
- Convert weeks to days: 6 weeks = 42 days.
- Expand shorthand like "5k" to 5000.
- Currency must be an uppercase ISO code (MYR, USD, CNY, INR, BDT) only when the text states or implies it via a price unit.
- destination_country must come from a stated country or a stated known port.
- Give each field a confidence of "high", "medium", "low" or "none".
- Return ONLY the JSON object matching the schema. No prose.`;

function loadSchema() {
  return JSON.parse(readFileSync(schemaPath, 'utf8'));
}

function abortAfter(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function callOpenAiStyle({ url, model, apiKey, userContent }) {
  const schema = loadSchema();
  const body = {
    model,
    temperature: 0,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `Buyer message:\n"""${userContent}"""` },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'parsed_spec', strict: false, schema },
    },
  };

  const { signal, done } = abortAfter(TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM provider responded ${res.status}: ${text.slice(0, 200)}`);
    }
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) throw new Error('LLM response had no message content');
    return JSON.parse(content);
  } finally {
    done();
  }
}

async function callAnthropic({ apiKey, model, userContent }) {
  const schema = loadSchema();
  const { signal, done } = abortAfter(TIMEOUT_MS);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0,
        system: SYSTEM_PROMPT,
        tools: [
          {
            name: 'emit_parsed_spec',
            description: 'Return the extracted specification.',
            input_schema: schema,
          },
        ],
        tool_choice: { type: 'tool', name: 'emit_parsed_spec' },
        messages: [{ role: 'user', content: `Buyer message:\n"""${userContent}"""` }],
      }),
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LLM provider responded ${res.status}: ${text.slice(0, 200)}`);
    }
    const json = await res.json();
    const toolUse = json?.content?.find?.((part) => part.type === 'tool_use');
    if (!toolUse?.input) throw new Error('Anthropic response had no tool_use payload');
    return toolUse.input;
  } finally {
    done();
  }
}

/**
 * Call the configured LLM once (with 1 retry) and return the raw object.
 * Rejects when there is no key, an unknown provider, a timeout or a bad response.
 */
export async function callLlm(rawText) {
  const provider = (process.env.LLM_PROVIDER ?? 'openai').toLowerCase();
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('LLM_API_KEY not set - using fallback parser');

  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (provider === 'anthropic') {
        return await callAnthropic({
          apiKey,
          model: process.env.LLM_MODEL ?? 'claude-3-5-haiku-latest',
          userContent: rawText,
        });
      }
      const endpoint = OPENAI_STYLE_ENDPOINTS[provider];
      if (!endpoint) throw new Error(`Unsupported LLM_PROVIDER "${provider}"`);
      return await callOpenAiStyle({
        url: endpoint.url,
        model: process.env.LLM_MODEL ?? endpoint.model,
        apiKey,
        userContent: rawText,
      });
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export default callLlm;
