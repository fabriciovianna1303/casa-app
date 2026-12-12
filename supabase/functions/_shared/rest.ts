// Cliente mínimo do Supabase (Auth + PostgREST) só com fetch, sem dependências.
export type Rest = {
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body: unknown, prefer?: string): Promise<T>;
  patch(path: string, body: unknown): Promise<void>;
  del(path: string): Promise<void>;
};

export class RestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function rest(url: string, apikey: string, bearer = apikey): Rest {
  // Chaves novas (sb_...) não são JWT: vão só no cabeçalho apikey
  const headers: Record<string, string> =
    bearer === apikey && apikey.startsWith("sb_")
      ? { apikey, "Content-Type": "application/json" }
      : { apikey, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" };
  async function call(method: string, path: string, body?: unknown, prefer?: string) {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: prefer ? { ...headers, Prefer: prefer } : headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new RestError(text.slice(0, 300) || res.statusText, res.status);
    return text ? JSON.parse(text) : null;
  }
  return {
    get: (path) => call("GET", path),
    post: (path, body, prefer = "return=minimal") => call("POST", path, body, prefer),
    patch: async (path, body) => {
      await call("PATCH", path, body, "return=minimal");
    },
    del: async (path) => {
      await call("DELETE", path, undefined, "return=minimal");
    },
  };
}

export const enc = encodeURIComponent;
