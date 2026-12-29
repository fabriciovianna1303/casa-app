/** Supabase falso, em memória, para testar telas sem Docker: login de teste, filtros simples, gravação e funções passadas em `rpc`. Sem RLS. */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function startMockSupabase(tables, { port = Number(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54399").port) || 54399, rpc = {}, functions = {} } = {}) {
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
      const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
      if (fn) return rpc[fn] ? send(200, rpc[fn](JSON.parse(body || "{}"))) : send(404, { message: `função ${fn} não existe` });
      const edge = url.pathname.match(/^\/functions\/v1\/(\w+)$/)?.[1];
      if (edge && functions[edge]) return send(200, functions[edge](JSON.parse(body || "{}")));
      const name = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
      if (!name) return send(404, { message: "não existe no Supabase falso" });
      const table = (tables[name] ??= []);
      const one = req.headers.accept?.includes("pgrst.object");
      if (req.method === "POST") {
        const added = [JSON.parse(body)].flat().map((r) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...r }));
        // Upsert: a linha com a mesma chave é atualizada
        const keys = url.searchParams.get("on_conflict")?.split(",");
        for (const r of added) {
          const old = keys && table.find((t) => keys.every((k) => t[k] === r[k]));
          if (old) Object.assign(old, r);
          else table.push(r);
        }
        return send(201, one ? added[0] : added);
      }
      const OPS = {
        eq: (a, b) => String(a) === b,
        neq: (a, b) => String(a) !== b,
        gte: (a, b) => String(a) >= b,
        lt: (a, b) => String(a) < b,
        lte: (a, b) => String(a) <= b,
        in: (a, b) => b.slice(1, -1).split(",").map((x) => x.replaceAll('"', "")).includes(String(a)),
      };
      const filters = [...url.searchParams].flatMap(([k, v]) => { const m = v.match(/^(eq|neq|gte|lte|lt|in)\.(.*)$/); return m ? [[k, OPS[m[1]], m[2]]] : []; });
      const rows = table.filter((r) => filters.every(([k, op, v]) => op(r[k], v)));
      if (req.method === "DELETE") tables[name] = table.filter((r) => !rows.includes(r));
      if (req.method === "PATCH") rows.forEach((r) => Object.assign(r, JSON.parse(body)));
      return send(200, one ? rows[0] : rows);
    });
  });
  server.listen(port, "127.0.0.1");
  return { user, close: () => server.close() };
}
