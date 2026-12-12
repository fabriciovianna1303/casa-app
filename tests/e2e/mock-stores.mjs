// Lojas falsas (Tauste e Confiança) para testar a Edge Function "precos" sem acessar os sites.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const fx = (f) => readFileSync(new URL(`../../supabase/functions/_shared/prices/__tests__/fixtures/${f}`, import.meta.url), "utf8");

export function startMockStores(port = 4020) {
  const state = {
    tauste: { 8441: 24.9, 599: 5.38 },   // preço atual por produto
    confianca: { 227250: { sale: 4.79, list: 5.18 }, 365491: { list: 5.45 } },
    calls: [],
    failConfianca: false,
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    state.calls.push({ path: url.pathname + url.search, site: req.headers["x-ccsite"] ?? null, ua: req.headers["user-agent"] });
    // Tauste
    if (url.pathname.startsWith("/tauste/")) {
      const path = url.pathname.slice("/tauste".length);
      if (/^\/[a-z0-9]+\/catalogsearch\/result\/$/.test(path)) {
        let html = fx("tauste-busca.html");
        html = html.replace('data-price-amount="24.9"', `data-price-amount="${state.tauste[8441]}"`);
        res.writeHead(200, { "content-type": "text/html" });
        return res.end(html);
      }
      if (path.endsWith("detergente-em-po-finish-para-lava-louca-powerball-pote-450g.html")) {
        const html = fx("tauste-produto.html").replace('data-price-amount="24.9"', `data-price-amount="${state.tauste[8441]}"`);
        res.writeHead(200, { "content-type": "text/html" });
        return res.end(html);
      }
      res.writeHead(404);
      return res.end("<html>404 Página não encontrada</html>");
    }
    // Confiança
    if (url.pathname === "/confianca/ccstore/v1/search") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(fx("confianca-busca.json"));
    }
    const m = url.pathname.match(/^\/confianca\/ccstore\/v1\/prices\/(\w+)$/);
    if (m) {
      if (state.failConfianca) {
        res.writeHead(503);
        return res.end("indisponível");
      }
      const p = state.confianca[m[1]];
      if (!p) {
        res.writeHead(404, { "content-type": "application/json" });
        return res.end('{"errorCode":"20031"}');
      }
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ...p, priceRange: false }));
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(port, "0.0.0.0");
  return { state, close: () => server.close() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startMockStores();
  console.log("lojas falsas na porta 4020");
}
