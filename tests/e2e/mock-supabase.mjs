/** Supabase falso, em memória, para testar telas sem Docker: login de teste, leitura por igualdade e update. Sem RLS. */
import { createServer } from "node:http";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function startMockSupabase(tables, port = 54399) {
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "cozinha@teste.local", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, role: "authenticated", aud: "authenticated", email: user.email, exp, iat: exp - 60 })}.${b64("teste")}`;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://mock");
      const send = (code, json) => {
        res.writeHead(code, {
          "content-type": "application/json", "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
          "access-control-allow-methods": "*", "access-control-expose-headers": "content-range", "content-range": `0-0/${Array.isArray(json) ? json.length : 0}`,
        });
        res.end(json === undefined ? "" : JSON.stringify(json));
      };
      if (req.method === "OPTIONS") return send(200);
      if (url.pathname === "/auth/v1/token") return send(200, { access_token, token_type: "bearer", expires_in: 30 * 86400, expires_at: exp, refresh_token: "teste", user });
      if (url.pathname === "/auth/v1/user") return send(200, user);
      const name = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
      if (!name) return send(404, { message: "não existe no Supabase falso" });
      const filters = [...url.searchParams].filter(([, v]) => v.startsWith("eq."));
      const rows = (tables[name] ?? []).filter((r) => filters.every(([k, v]) => String(r[k]) === v.slice(3)));
      if (req.method === "PATCH") rows.forEach((r) => Object.assign(r, JSON.parse(body)));
      return send(200, rows);
    });
  });
  server.listen(port, "127.0.0.1");
  return { user, close: () => server.close() };
}
