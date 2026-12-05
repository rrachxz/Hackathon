# FoundersFees — Member 4: Specification Parsing, Matching & Risk Engine

Buyer-side B2B sourcing for Bangladesh and Malaysia SME importers. This package turns a
plain-language request ("5,000 kraft cups, 12oz double wall, Port Klang, six weeks, 40 sen")
into a structured spec, ranks real supplier listings against it, and explains every number.

**Scope:** Member 4 only. No React UI, no auth, no cost engine, no negotiation.
No embeddings, no trained models, no scrapers, no live freight/duty/FX APIs.

**Hard rules honoured**

- JavaScript ES Modules, no TypeScript.
- The engine never guesses: a field that is not in the text is `value: null, status: "missing", confidence: "none"`.
- All ranking weights live in one file (`src/config/scoringWeights.js`); all risk rules in one file (`src/config/riskRules.js`).
- Every risk signal that moves the score is returned with a human-readable reason.
- API keys come from environment variables only; any LLM failure degrades to a rule-based parser so the demo never breaks.

---

## 1. How to run

```bash
# Node 18+ (uses the built-in fetch). No runtime dependencies.
npm install          # nothing to install, but keeps the standard flow
npm run test:m4      # unit tests + 10 end-to-end requests, prints PASS/FAIL
```

Optional LLM extraction (the engine works fully without it):

```bash
# Windows PowerShell / cmd
set LLM_PROVIDER=openai
set LLM_API_KEY=sk-...

# bash / Git Bash
export LLM_PROVIDER=openai      # openai | groq | openrouter | together | deepseek | mistral | anthropic
export LLM_API_KEY=sk-...
export LLM_MODEL=gpt-4o-mini    # optional override
```

With no key, a timeout (8s, 1 retry) or a bad response, `parseSpec` silently returns the
rule-based result and sets `source: "fallback"`.

Regenerate the seeded dataset (risk fields are recomputed from the real scorer):

```bash
node tools/seedData.mjs
```

---

## 2. Public functions

### `parseSpec(rawText) -> Promise<parsedSpec>`

```js
import { parseSpec } from './src/services/parseService.js';

const spec = await parseSpec(
  'I need 5,000 kraft paper coffee cups, 12oz, double wall, printed with my logo in two colours. ' +
  'Delivered to Port Klang within six weeks. Budget around 40 sen a cup.'
);
```

```json
{
  "product":              { "value": "Kraft paper coffee cup", "confidence": "high", "status": "ok" },
  "specification":        { "value": "12oz, double wall",      "confidence": "high", "status": "ok" },
  "customisation":        { "value": "Two-colour logo print",  "confidence": "high", "status": "ok" },
  "quantity":             { "value": 5000,                     "confidence": "high", "status": "ok" },
  "target_unit_price":    { "value": 0.40,                     "confidence": "high", "status": "ok" },
  "currency":             { "value": "MYR",                    "confidence": "high", "status": "ok" },
  "destination_port":     { "value": "Port Klang",             "confidence": "high", "status": "ok" },
  "destination_country":  { "value": "Malaysia",               "confidence": "high", "status": "ok" },
  "lead_time_days":       { "value": 42,                       "confidence": "high", "status": "ok" },
  "raw_text": "I need 5,000 kraft paper coffee cups, ...",
  "overall_confidence": "high",
  "missing_fields": [],
  "source": "fallback"
}
```

A request without a price keeps it missing rather than inventing one:

```js
await parseSpec('Need 12,000 double wall paper cups 12oz, deliver to Chittagong in 6 weeks.');
// target_unit_price: { value: null, confidence: "none", status: "missing" }
// currency:          { value: null, confidence: "none", status: "missing" }
// missing_fields: ["target_unit_price", "currency"]
```

### `runMatch(parsedSpec) -> Promise<{ results, message }>`

```js
import { runMatch } from './src/services/matchingService.js';
const { results, message } = await runMatch(spec);
```

Rank 1 for the cup request:

```json
{
  "listing_id": "LST-011",
  "supplier_id": "SUP-006",
  "rank": 1,
  "match_score": 100,
  "spec_score": 100,
  "price_score": 100,
  "moq_score": 100,
  "lead_time_score": 100,
  "risk_score": 0,
  "risk_band": "Low",
  "risk_reasons": [
    "6 years active: risk -10",
    "Verified by marketplace: risk -15",
    "Response rate 85%: risk -10",
    "Certifications on file (FDA, ISO9001, FSC): risk -10",
    "52 completed deals: risk -15"
  ],
  "explanation": "100% Match - Meets your 12oz double-wall spec and prints up to 6 colours (you asked for 2). MOQ of 3,000 is inside your 5,000, a lead time of 26 days leaves 16 days of buffer and the unit price is 22% below your target. Low risk: verified by marketplace.",
  "price_vs_target_pct": -22.4,
  "lead_time_buffer_days": 16,
  "flags": []
}
```

No matches returns exactly:

```json
{ "results": [], "message": "No suppliers match this specification. Try widening your quantity or lead time." }
```

### `getSupplierRisk(supplierId) -> Promise<object|null>`

```js
import { getSupplierRisk } from './src/services/riskService.js';
await getSupplierRisk('SUP-005');
```

```json
{
  "supplier_id": "SUP-005",
  "company_name": "Guangdong FastCup Industrial",
  "country": "China",
  "evaluated_listing_id": "LST-009",
  "risk_score": 60,
  "risk_band": "Medium",
  "guidance": "Order a sample, use escrow",
  "risk_reasons": [
    "4 years active: risk -10",
    "Verified by marketplace: risk -15",
    "Certifications on file (ISO9001): risk -10",
    "Unit price is 43% below the paper cups median - unusually cheap: risk +25",
    "1 failed deal: risk +15",
    "2 disputed deals: risk +20",
    "35 completed deals: risk -15"
  ],
  "signals": [
    { "signal": "years_active", "value": 4, "effect": -10, "reason": "4 years active: risk -10" },
    { "signal": "price_anomaly", "value": 0.574, "effect": 25, "reason": "Unit price is 43% below the paper cups median - unusually cheap: risk +25" }
  ]
}
```

---

## 3. JSON contracts

These are copied verbatim from `contracts/`. Build against them; they are the interface
between Member 2 (API), Member 3 (data), Member 4 (this engine) and Member 5 (cost engine).

### parsedSpec

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://foundersfees.dev/contracts/parsedSpec.schema.json",
  "title": "ParsedSpec",
  "description": "Structured buyer request produced by the Member 4 parsing engine. Every field is wrapped in {value, confidence, status}. Fields absent from the source text MUST be value null / confidence none / status missing - the engine never guesses.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "product",
    "specification",
    "customisation",
    "quantity",
    "target_unit_price",
    "currency",
    "destination_port",
    "destination_country",
    "lead_time_days",
    "raw_text",
    "overall_confidence",
    "missing_fields",
    "source"
  ],
  "properties": {
    "product": { "$ref": "#/$defs/fieldText" },
    "specification": { "$ref": "#/$defs/fieldText" },
    "customisation": { "$ref": "#/$defs/fieldText" },
    "quantity": { "$ref": "#/$defs/fieldNumber" },
    "target_unit_price": { "$ref": "#/$defs/fieldNumber" },
    "currency": { "$ref": "#/$defs/fieldText" },
    "destination_port": { "$ref": "#/$defs/fieldText" },
    "destination_country": { "$ref": "#/$defs/fieldText" },
    "lead_time_days": { "$ref": "#/$defs/fieldNumber" },
    "raw_text": { "type": "string", "minLength": 1 },
    "overall_confidence": {
      "type": "string",
      "enum": ["high", "medium", "low", "none"]
    },
    "missing_fields": {
      "type": "array",
      "items": { "type": "string" },
      "uniqueItems": true
    },
    "source": { "type": "string", "enum": ["llm", "fallback"] }
  },
  "$defs": {
    "confidence": { "type": "string", "enum": ["high", "medium", "low", "none"] },
    "status": { "type": "string", "enum": ["ok", "missing", "uncertain"] },
    "fieldText": {
      "type": "object",
      "additionalProperties": false,
      "required": ["value", "confidence", "status"],
      "properties": {
        "value": { "type": ["string", "null"] },
        "confidence": { "$ref": "#/$defs/confidence" },
        "status": { "$ref": "#/$defs/status" }
      }
    },
    "fieldNumber": {
      "type": "object",
      "additionalProperties": false,
      "required": ["value", "confidence", "status"],
      "properties": {
        "value": { "type": ["number", "null"] },
        "confidence": { "$ref": "#/$defs/confidence" },
        "status": { "$ref": "#/$defs/status" }
      }
    }
  },
  "examples": [
    {
      "product": { "value": "Kraft paper coffee cup", "confidence": "high", "status": "ok" },
      "specification": { "value": "12oz, double wall", "confidence": "high", "status": "ok" },
      "customisation": { "value": "Two-colour logo print", "confidence": "high", "status": "ok" },
      "quantity": { "value": 5000, "confidence": "high", "status": "ok" },
      "target_unit_price": { "value": 0.4, "confidence": "high", "status": "ok" },
      "currency": { "value": "MYR", "confidence": "high", "status": "ok" },
      "destination_port": { "value": "Port Klang", "confidence": "high", "status": "ok" },
      "destination_country": { "value": "Malaysia", "confidence": "high", "status": "ok" },
      "lead_time_days": { "value": 42, "confidence": "high", "status": "ok" },
      "raw_text": "I need 5,000 kraft paper coffee cups, 12oz, double wall, printed with my logo in two colours. Delivered to Port Klang within six weeks. Budget around 40 sen a cup.",
      "overall_confidence": "high",
      "missing_fields": [],
      "source": "fallback"
    }
  ]
}
```

### supplier

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://foundersfees.dev/contracts/supplier.schema.json",
  "title": "Supplier",
  "description": "A marketplace supplier record used by the risk scorer and matcher.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "supplier_id",
    "company_name",
    "country",
    "region",
    "source_marketplace",
    "categories",
    "years_active",
    "verified_status",
    "response_rate",
    "certifications",
    "deal_history",
    "risk_score",
    "risk_band",
    "risk_reasons"
  ],
  "properties": {
    "supplier_id": { "type": "string", "pattern": "^SUP-[0-9]{3,}$" },
    "company_name": { "type": "string", "minLength": 1 },
    "country": {
      "type": "string",
      "enum": ["China", "India", "Vietnam", "Malaysia", "Bangladesh"]
    },
    "region": { "type": "string", "minLength": 1 },
    "source_marketplace": {
      "type": "string",
      "enum": ["Alibaba", "Made-in-China", "IndiaMART", "Global Sources", "Direct"]
    },
    "categories": {
      "type": "array",
      "minItems": 1,
      "items": { "type": "string" }
    },
    "years_active": { "type": "number", "minimum": 0, "maximum": 60 },
    "verified_status": { "type": "boolean" },
    "response_rate": { "type": "number", "minimum": 0, "maximum": 1 },
    "certifications": {
      "type": "array",
      "items": { "type": "string" }
    },
    "deal_history": {
      "type": "object",
      "additionalProperties": false,
      "required": ["completed", "failed", "disputed"],
      "properties": {
        "completed": { "type": "integer", "minimum": 0 },
        "failed": { "type": "integer", "minimum": 0 },
        "disputed": { "type": "integer", "minimum": 0 }
      }
    },
    "risk_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "risk_band": { "type": "string", "enum": ["Low", "Medium", "High"] },
    "risk_reasons": { "type": "array", "items": { "type": "string" } },
    "notes": { "type": "string" }
  },
  "examples": [
    {
      "supplier_id": "SUP-001",
      "company_name": "GreenPack Manufacturing Sdn Bhd",
      "country": "Malaysia",
      "region": "Selangor",
      "source_marketplace": "Alibaba",
      "categories": ["paper cups", "paper packaging"],
      "years_active": 11,
      "verified_status": true,
      "response_rate": 0.94,
      "certifications": ["FDA", "ISO9001", "FSC"],
      "deal_history": { "completed": 87, "failed": 1, "disputed": 1 },
      "risk_score": 5,
      "risk_band": "Low",
      "risk_reasons": [
        "11 years active: risk -20",
        "Verified by marketplace: risk -15",
        "Response rate 94%: risk -10",
        "Certifications on file (FDA, ISO9001, FSC): risk -10",
        "1 failed deal(s): risk +15",
        "1 disputed deal(s): risk +10",
        "21 completed deals: risk -15"
      ]
    }
  ]
}
```

### listing

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://foundersfees.dev/contracts/listing.schema.json",
  "title": "Listing",
  "description": "A supplier product listing offered on a marketplace. Prices are per unit in the listing currency.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "listing_id",
    "supplier_id",
    "product_title",
    "category",
    "attributes",
    "unit_price_min",
    "unit_price_max",
    "currency",
    "moq",
    "lead_time_days",
    "customisation_available",
    "tooling_cost",
    "unit_weight_grams"
  ],
  "properties": {
    "listing_id": { "type": "string", "pattern": "^LST-[0-9]{3,}$" },
    "supplier_id": { "type": "string", "pattern": "^SUP-[0-9]{3,}$" },
    "product_title": { "type": "string", "minLength": 1 },
    "category": {
      "type": "string",
      "enum": [
        "paper cups",
        "paper packaging",
        "paper bags",
        "garments",
        "plastic containers"
      ]
    },
    "attributes": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "material",
        "size",
        "finish",
        "wall_type",
        "print_colours_max"
      ],
      "properties": {
        "material": { "type": ["string", "null"] },
        "size": { "type": ["string", "null"] },
        "finish": { "type": ["string", "null"] },
        "wall_type": { "type": ["string", "null"] },
        "print_colours_max": { "type": "integer", "minimum": 0 }
      }
    },
    "unit_price_min": { "type": "number", "minimum": 0 },
    "unit_price_max": { "type": "number", "minimum": 0 },
    "currency": { "type": "string", "enum": ["USD", "MYR", "CNY", "INR", "BDT"] },
    "moq": { "type": "integer", "minimum": 1 },
    "lead_time_days": { "type": "integer", "minimum": 1 },
    "customisation_available": { "type": "boolean" },
    "tooling_cost": { "type": "number", "minimum": 0 },
    "unit_weight_grams": { "type": "number", "minimum": 0 }
  },
  "examples": [
    {
      "listing_id": "LST-001",
      "supplier_id": "SUP-001",
      "product_title": "12oz Double Wall Kraft Paper Coffee Cup with Logo Print",
      "category": "paper cups",
      "attributes": {
        "material": "kraft paper",
        "size": "12oz",
        "finish": "matte",
        "wall_type": "double wall",
        "print_colours_max": 6
      },
      "unit_price_min": 0.34,
      "unit_price_max": 0.39,
      "currency": "MYR",
      "moq": 3000,
      "lead_time_days": 30,
      "customisation_available": true,
      "tooling_cost": 0,
      "unit_weight_grams": 14.5
    }
  ]
}
```

### matchResult

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://foundersfees.dev/contracts/matchResult.schema.json",
  "title": "MatchResult",
  "description": "One ranked supplier/listing match returned by the Member 4 matching engine. All scores are 0-100.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "listing_id",
    "supplier_id",
    "rank",
    "match_score",
    "spec_score",
    "price_score",
    "moq_score",
    "lead_time_score",
    "risk_score",
    "risk_band",
    "risk_reasons",
    "explanation",
    "price_vs_target_pct",
    "lead_time_buffer_days",
    "flags"
  ],
  "properties": {
    "listing_id": { "type": "string" },
    "supplier_id": { "type": "string" },
    "rank": { "type": "integer", "minimum": 1 },
    "match_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "spec_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "price_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "moq_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "lead_time_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "risk_score": { "type": "number", "minimum": 0, "maximum": 100 },
    "risk_band": { "type": "string", "enum": ["Low", "Medium", "High"] },
    "risk_reasons": { "type": "array", "items": { "type": "string" } },
    "explanation": { "type": "string", "minLength": 1 },
    "price_vs_target_pct": { "type": ["number", "null"] },
    "lead_time_buffer_days": { "type": ["number", "null"] },
    "flags": {
      "type": "array",
      "items": { "type": "string" }
    }
  },
  "examples": [
    {
      "listing_id": "LST-001",
      "supplier_id": "SUP-001",
      "rank": 1,
      "match_score": 87,
      "spec_score": 100,
      "price_score": 75,
      "moq_score": 100,
      "lead_time_score": 100,
      "risk_score": 19,
      "risk_band": "Low",
      "risk_reasons": [
        "11 years active: risk -20",
        "Verified by marketplace: risk -15"
      ],
      "explanation": "87% Match - Meets your 12oz double-wall spec and prints two colours. MOQ of 3,000 is below your 5,000. Lead time of 30 days leaves you 12 days of buffer. Unit price is 8% above your target. Low risk: verified supplier with 11 years active.",
      "price_vs_target_pct": 8,
      "lead_time_buffer_days": 12,
      "flags": []
    }
  ]
}
```

---

## 4. Tuning

### Ranking weights — `src/config/scoringWeights.js`

```js
const weights = { spec: 0.35, price: 0.25, moq: 0.15, leadTime: 0.15, risk: 0.10, topN: 5, minScore: 0 };
```

Edit any number there — that is the only place weights exist. The module **throws on import
if the five criterion weights do not sum to 1.0**, so a bad live edit cannot silently skew
the demo. `topN` (1-5) and `minScore` (0-100) are validated too.
The same file exports the static FX table (base USD: MYR 4.7, CNY 7.2, INR 83, BDT 117),
`SUPPORTED_DESTINATION_COUNTRIES`, `PORT_TO_COUNTRY`, `toUSD()` and `fromUSD()`.

### Risk rules — `src/config/riskRules.js`

Base 50, clamped 0-100. Years active ≥8 → −20, 3-7 → −10, <3 → +15. Verified → −15,
unverified → +10. Response rate <0.5 → +15, ≥0.8 → −10. Any relevant certification
(FDA/ISO/BRC/FSC/HACCP) → −10, none → +5. Price below 60% of the category median → +25.
Each failed deal +15, each disputed +10, completed deals −3 each capped at −15.
Bands: ≤35 Low, 36-65 Medium, >65 High. Suppliers with `failedDealsExclusion` (3) or more
failed deals are removed from recommendations entirely.

---

## 5. How the ranking is produced

Every supplier listing is first filtered: it must be in the category the buyer asked for,
the destination must be inside the supported corridor, the supplier's MOQ must not exceed
twice the requested quantity, and any supplier with three or more failed deals is removed.
Each survivor then earns five scores from 0 to 100. The specification score compares
product, size, wall type/material and customisation, with internal weights of 40/20/20/20;
fields the buyer never mentioned are dropped and the remaining ones are renormalised, so a
partial request is never punished for a missing detail. The price score converts the
buyer's target into the listing's currency using the static FX table and pays 100 at or
below target, falling linearly to zero at 50% above target. MOQ scores 100 when the MOQ
fits the order and drops sharply to zero at twice the order size. Lead time scores 100 with
a week or more of buffer, 70 when the deadline is met exactly, and falls to zero when the
supplier is two weeks late. Risk contributes the inverse of the risk score. The final match
score is the weighted sum of these five, using the single config table, then results are
sorted by score with ties broken by lower risk and then lower price, and only the top N are
returned. A fixed template turns the real numbers into a sentence — no model writes the
explanation.

## 6. How the risk score is calculated

Risk starts at 50 for every supplier and moves only through rules written down in one
config file. Supplier age, marketplace verification, response rate, certifications, deal
history and a price-anomaly check (a unit price below 60% of the category median is treated
as suspiciously cheap) each add or subtract a fixed number of points. The total is clamped
to 0-100 and mapped to three bands: Low up to 35, Medium to 65, High above. The score is
fully traceable: the scorer returns a list of every signal that fired, with the raw value,
the signed effect and a plain-English reason such as "Verified by marketplace: risk -15" or
"3 failed deals: risk +45", so a judge or a buyer can add up the signals and arrive at the
same number. Each band carries advice — proceed and order a sample, order a sample and use
escrow, or request documents before paying — and suppliers with three or more failed deals
are excluded from recommendations outright.

---

## 7. Known limitations

- **Seeded dataset.** `data/suppliers.json` and `data/listings.json` are generated by
  `tools/seedData.mjs`, not scraped. They are realistic but synthetic; they exist so the
  engine never blocks on Member 3.
- **Fallback parser is regex-based.** It handles the shapes in `tests/testRequests.js`
  (English plus casual Malay/Indonesian) well, but unusual phrasing, or a price stated
  without any currency unit, is reported as missing rather than inferred.
- **Static FX rates.** MYR/CNY/INR/BDT rates are constants in `scoringWeights.js`. They are
  good enough for comparison, not for quoting a landed cost.
- **Risk is marketplace-signal risk, not financial risk.** It uses only the fields in the
  supplier contract; it does not model country risk, sanctions, or factory audits.
- **Price anomaly needs a category median**, so a category with too few listings simply
  produces no anomaly signal and no guess.
- **No persistence.** Each service call re-reads the JSON adapter (cached in-process). Member
  3 can swap `src/services/dataAdapter.js` for Supabase without touching the engine.

---

## 8. Coordination with other members

| Member | What they need from Member 4 | What I need from them |
| --- | --- | --- |
| **2 — API** | `parseSpec(rawText)` and `runMatch(parsedSpec)` return the contract shapes above; both are async and never throw on bad LLM config. | Expose `POST /parse` and `POST /match`; pass `LLM_API_KEY` through env only. |
| **3 — Data** | `dataAdapter.js` is the only file that reads storage. | Supply supplier/listing rows matching `contracts/supplier.schema.json` and `contracts/listing.schema.json`; `supplier_id` must be stable and every listing must point at a real supplier. |
| **5 — Landed cost** | `matchResult` already carries `price_vs_target_pct`, `lead_time_buffer_days`, `risk_score`, `risk_band` and `flags`; `runMatch` returns listing ids so the cost engine can re-price. | Consume `results[].listing_id` and `supplier_id`; do not re-rank inside the cost engine, append cost fields instead. |

---

## 9. Decisions & tuning log

- **Project root.** The brief said `mkdir foundersfees/...`, but the working directory is
  already `foundersfees`, so the structure lives at the repo root instead of nesting a
  second `foundersfees/` folder.
- **Extra helper files (in scope, not features):** `backend/parsing/taxonomy.js` (keyword →
  category/material mapping shared by parser and matcher), `src/services/schemaValidator.js`
  (dependency-free JSON Schema subset validator), `src/services/dataAdapter.js` (the single
  storage seam for Member 3) and `tools/seedData.mjs` (reproducible dataset).
- **Risk fields in the dataset are computed, not typed.** `tools/seedData.mjs` calls the real
  `computeRisk`, so `data/suppliers.json` can never drift from `riskRules.js`.
- **Representative listing for `getSupplierRisk`** is the supplier's cheapest listing, i.e.
  where a price anomaly is most likely to show. This is documented in the service.
- **Tuning round 1.** Initial run was 9/10: the garment request parsed no product because
  the taxonomy regex only matched singular "t-shirt". Fixed the keyword rule (engine fix,
  not a test hack) → 10/10.
- **Tuning round 2.** `priceScore` at exactly 50% above target returned 5.55e-14 instead of
  0 (floating point). Added a 1e-9 tolerance so the boundary is exact.
- **Material matching.** First implementation compared full strings, so "kraft paper"
  failed against "kraft board". Changed to compare distinctive tokens (generic words like
  paper/board/card/plastic are ignored), which keeps "white paper" ≠ "kraft paper".
- **Cosmetic cleanups** after reading the test output: product name no longer duplicates
  material ("Plastic container", not "PP plastic plastic container"), explanations use
  "a lead time of 18 days" and correct singular/plural ("1 day").
- **No per-test special cases.** Every expectation is checked against the generic pipeline;
  the only dataset-specific values are supplier ids allowed at rank 1, which reflect real
  capability differences (price, MOQ, lead time, risk).

---

## 10. File map

```
contracts/  parsedSpec, supplier, listing, matchResult JSON Schemas (+ examples)
data/       suppliers.json (30), listings.json (60)
src/config/ scoringWeights.js (weights + FX + destinations), riskRules.js
src/services/ parseService, matchingService, riskService, dataAdapter, schemaValidator
backend/parsing/  parser.js, llmClient.js, fallbackParser.js, taxonomy.js
backend/risk/     riskScorer.js
backend/matching/ scorers.js, matcher.js, explain.js
tests/      testRequests.js (10 requests), run.js (npm run test:m4), unit.mjs
tools/      seedData.mjs
```
