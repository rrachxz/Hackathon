#!/usr/bin/env node
/**
 * tests/run.js - the one command the team runs: `npm run test:m4`.
 *
 * 1. Runs the unit suite (risk scorer, scorers, dataset, contracts).
 * 2. Runs each of the 10 plain-language requests through parseSpec -> runMatch.
 * 3. Checks parsed fields, missing fields, ranking constraints and schema shape.
 * 4. Prints a summary table and PASS/FAIL per expectation.
 *
 * Exits non-zero if anything fails.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseSpec } from '../src/services/parseService.js';
import { runMatch } from '../src/services/matchingService.js';
import { validate } from '../src/services/schemaValidator.js';
import { testRequests } from './testRequests.js';
import { runUnitTests } from './unit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const matchSchema = JSON.parse(readFileSync(join(root, 'contracts/matchResult.schema.json'), 'utf8'));

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

const ok = (s) => `${GREEN}${s}${RESET}`;
const bad = (s) => `${RED}${s}${RESET}`;

const pad = (s, n) => String(s).padEnd(n);
const padStart = (s, n) => String(s).padStart(n);

function show(spec) {
  const v = (f) => (spec[f]?.value === null ? '—' : JSON.stringify(spec[f].value));
  return `product=${v('product')} qty=${v('quantity')} price=${v('target_unit_price')} ${v('currency')} lead=${v('lead_time_days')} port=${v('destination_port')} country=${v('destination_country')} confidence=${spec.overall_confidence} source=${spec.source}`;
}

/** Scan a JSON-serialisable object for NaN / undefined leaking into output. */
function findBadValues(value, path = '$', hits = []) {
  if (typeof value === 'number' && Number.isNaN(value)) hits.push(`${path} is NaN`);
  else if (value === undefined) hits.push(`${path} is undefined`);
  else if (typeof value === 'string' && /undefined|NaN/.test(value)) hits.push(`${path} contains "${value.match(/undefined|NaN/)[0]}"`);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) findBadValues(v, `${path}.${k}`, hits);
  }
  return hits;
}

async function main() {
  let allPass = true;

  // ---------------------------------------------------------------- unit suite
  console.log(`${BOLD}Foundersfees - Member 4 test run${RESET}\n`);
  console.log(`${BOLD}Unit tests${RESET}`);
  const unit = await runUnitTests();
  for (const t of unit) {
    if (!t.ok) {
      allPass = false;
      console.log(`  ${bad('FAIL')} ${t.name}`);
      console.log(`       ${DIM}${t.error}${RESET}`);
    }
  }
  const unitPassed = unit.filter((t) => t.ok).length;
  console.log(`  ${unitPassed === unit.length ? ok('PASS') : bad('FAIL')} ${unitPassed}/${unit.length} unit tests\n`);

  // ---------------------------------------------------------------- requests
  console.log(`${BOLD}Test requests${RESET}`);
  let requestPasses = 0;
  const failedRequests = [];

  for (const req of testRequests) {
    const spec = await parseSpec(req.text);
    const match = await runMatch(spec);
    const results = match.results;
    const checks = [];

    const add = (desc, pass, detail = '') => checks.push({ desc, pass, detail });

    // parsed fields
    for (const [field, expected] of Object.entries(req.expect.fields ?? {})) {
      const actual = spec[field]?.value;
      add(`parses ${field} = ${JSON.stringify(expected)}`, actual === expected, `got ${JSON.stringify(actual)}`);
    }

    // must stay missing (never guessed)
    for (const field of req.expect.missing ?? []) {
      const f = spec[field];
      add(
        `leaves ${field} missing (not guessed)`,
        f?.value === null && f?.status === 'missing' && f?.confidence === 'none',
        `got ${JSON.stringify(f)}`,
      );
    }

    // results present / absent
    if (req.expect.noResults) {
      add('returns no results', results.length === 0, `${results.length} results`);
      add('returns the empty-state message', typeof match.message === 'string' && match.message.length > 0, String(match.message));
    } else {
      add('returns at least one result', results.length > 0, `${results.length} results`);
    }

    // ranking constraints
    const rank1 = results[0]?.supplier_id;
    if (req.expect.rank1In) {
      add(`rank 1 is one of ${req.expect.rank1In.join('/')}`, req.expect.rank1In.includes(rank1), `got ${rank1}`);
    }
    if (req.expect.rank1NotIn) {
      add(`rank 1 is not ${req.expect.rank1NotIn.join('/')}`, !req.expect.rank1NotIn.includes(rank1), `got ${rank1}`);
    }

    // neutral scoring when inputs are missing
    if (req.expect.priceNeutral) {
      add(
        'price scores are neutral 50 with null pct',
        results.every((r) => r.price_score === 50 && r.price_vs_target_pct === null),
        JSON.stringify(results.map((r) => [r.price_score, r.price_vs_target_pct])),
      );
    }
    if (req.expect.leadNeutral) {
      add(
        'lead time scores are neutral 50 with null buffer',
        results.every((r) => r.lead_time_score === 50 && r.lead_time_buffer_days === null),
        JSON.stringify(results.map((r) => [r.lead_time_score, r.lead_time_buffer_days])),
      );
    }

    // structural guarantees, always checked
    const schemaErrors = results.flatMap((r) => validate(matchSchema, r));
    add('every result matches matchResult.schema.json', schemaErrors.length === 0, schemaErrors.join('; '));
    const badValues = findBadValues({ results, message: match.message, spec });
    add('no NaN / undefined in output', badValues.length === 0, badValues.join('; '));

    const passed = checks.every((c) => c.pass);
    if (passed) requestPasses += 1;
    else {
      allPass = false;
      failedRequests.push(req.id);
    }

    // ---- print ----
    console.log(`\n${passed ? ok('PASS') : bad('FAIL')} ${BOLD}${req.id}${RESET} - ${req.label}`);
    console.log(`  ${DIM}${req.text}${RESET}`);
    console.log(`  ${DIM}parsed: ${show(spec)}${RESET}`);

    if (results.length) {
      console.log(`  ${DIM}${pad('rank', 5)}${pad('supplier', 34)}${pad('match', 7)}${pad('risk', 8)}price vs target${RESET}`);
      for (const r of results) {
        const pct = r.price_vs_target_pct === null ? 'n/a' : `${r.price_vs_target_pct > 0 ? '+' : ''}${r.price_vs_target_pct}%`;
        console.log(
          `  ${pad(r.rank, 5)}${pad(`${r.supplier_id}`, 34)}${pad(`${r.match_score}%`, 7)}${pad(r.risk_band, 8)}${pct}`,
        );
        console.log(`     ${DIM}${r.explanation}${RESET}`);
      }
    } else {
      console.log(`  ${DIM}${match.message}${RESET}`);
    }

    for (const c of checks) {
      console.log(`  ${c.pass ? ok('  ok') : bad(' FAIL')} ${c.desc}${c.pass ? '' : ` ${DIM}(${c.detail})${RESET}`}`);
    }
  }

  // ---------------------------------------------------------------- summary
  console.log(`\n${BOLD}Summary${RESET}`);
  console.log(`  unit tests:      ${unitPassed}/${unit.length}`);
  console.log(`  test requests:   ${requestPasses}/${testRequests.length}`);
  console.log(
    `  overall:         ${allPass && requestPasses === testRequests.length ? ok('PASS') : bad('FAIL')}` +
      (failedRequests.length ? `  failed: ${failedRequests.join(', ')}` : ''),
  );

  process.exitCode = allPass && requestPasses === testRequests.length ? 0 : 1;
}

main().catch((err) => {
  console.error(`${RED}Test run crashed:${RESET}`, err);
  process.exitCode = 1;
});
