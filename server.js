/**
 * server.js - zero-dependency HTTP server: serves the UI and exposes the combined engine.
 *   node server.js            (PORT env var optional, default 3000)
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  parseSpec, formToSpec, buildShortlist, compareCosts, negotiationDrafts, datasetOverview,
} from './src/services/sourcingPipeline.js';
import { getSupplierRisk } from './src/services/riskService.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};
const readBody = async (req) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
};

const routes = {
  'POST /api/parse': async ({ text }) => {
    if (!text || !String(text).trim()) throw Object.assign(new Error('text is required'), { status: 400 });
    return parseSpec(String(text));
  },
  'POST /api/shortlist': async ({ form, rawText }) => {
    const spec = formToSpec(form ?? {}, rawText);
    return buildShortlist(spec);
  },
  'POST /api/cost': async ({ suppliers, quantity, targetPrice }) => compareCosts(suppliers ?? [], Number(quantity), targetPrice),
  'POST /api/negotiate': async ({ form, supplier, targetPrice }) => negotiationDrafts(form ?? {}, supplier, Number(targetPrice) || undefined),
  'GET /api/dataset': async () => datasetOverview(),
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(await readFile(join(here, 'public', 'index.html')));
    }
    const risk = url.pathname.match(/^\/api\/risk\/(SUP-\d+)$/);
    if (req.method === 'GET' && risk) {
      const data = await getSupplierRisk(risk[1]);
      return data ? json(res, 200, data) : json(res, 404, { error: 'supplier not found' });
    }
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return json(res, 404, { error: 'not found' });
    return json(res, 200, await handler(req.method === 'POST' ? await readBody(req) : {}));
  } catch (err) {
    return json(res, err.status || 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Founderfees running on http://localhost:${PORT}`));
