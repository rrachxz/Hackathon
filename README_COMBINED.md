# Foundersfees, combined app

    npm start            # http://localhost:3000   (Node 18+, no dependencies)
    npm run test:m4      # engine tests (34 unit + 10 end-to-end)

## What was combined

| Piece | File | Role |
| --- | --- | --- |
| Parse / match / risk engine | `backend/`, `src/services/*Service.js` | unchanged |
| Landed cost | `src/services/costService.js` | unchanged (your file) |
| Negotiation drafts | `src/services/negotiationService.js` | unchanged (your file) |
| Freight / duty estimates | `src/services/costEstimator.js` | NEW: the engine data has no freight/duty, so these are derived from order weight and origin. Rates are editable in that file |
| Glue | `src/services/sourcingPipeline.js` | NEW: converts listings to MYR, feeds costService, maps parsed spec to negotiationService |
| Server | `server.js` | NEW: `/api/parse, /shortlist, /cost, /negotiate, /risk/:id, /dataset` |
| UI | `public/index.html` | your prototype, with its 3 hardcoded suppliers and regex parser replaced by API calls |

## Notes
- Freight and duty are demo estimates (flat 5% duty on imports, 0% domestic, no SST).
- The Bengali draft comes from negotiationService and is generic; have a Bengali speaker check it.
- Seller-side edits (listing price, tooling) flow into the cost comparison as in the prototype, but are session-only.
