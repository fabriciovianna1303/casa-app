/** Servidor falso da API do Gemini para os testes (não gasta cota). Grava o último pedido. */
import { createServer } from "node:http";

export function startMockGemini(port = 4010) {
  const state = { last: null, calls: 0, urls: [], busy: new Set() };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      state.calls++;
      state.last = { url: req.url, headers: req.headers, body: JSON.parse(body || "{}") };
      state.urls.push(req.url);
      // Simula modelo sobrecarregado (503), como o plano grátis faz em horário de pico
      const model = req.url.match(/models\/([^:]+):/)?.[1];
      if (model && state.busy.has(model)) {
        res.writeHead(503, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { code: 503, message: "This model is currently experiencing high demand.", status: "UNAVAILABLE" } }));
      }
      // Assistente da receita: responde em texto
      if (/ajuda alguém a cozinhar/.test(JSON.stringify(state.last.body.systemInstruction ?? ""))) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "A receita não diz. Em geral, dá para trocar o óleo por manteiga derretida." }] }, finishReason: "STOP" }] }));
      }
      const text = JSON.stringify(state.last.body.contents?.[0]?.parts ?? "");
      const isRecipe = /ingredientes/i.test(text);
      const draft = isRecipe
        ? {
            is_recipe: true,
            title: "Bolo de cenoura de liquidificador",
            servings: 8,
            total_minutes: 50,
            ingredients: [
              { quantity: 3, unit: null, item: "cenouras médias", note: "picadas", section: null, used_in: [], uncertain: false },
              { quantity: 0.5, unit: "xícara", item: "óleo", note: null, section: null, used_in: [], uncertain: false },
              { quantity: 2, unit: "xícara", item: "açúcar", note: null, section: null, used_in: [], uncertain: false },
              { quantity: 3, unit: null, item: "ovos", note: null, section: null, used_in: [], uncertain: false },
              { quantity: 2, unit: "xícara", item: "farinha de trigo", note: null, section: null, used_in: [], uncertain: true },
            ],
            steps: ["Bata no liquidificador as cenouras, o óleo, o açúcar e os ovos.", "Misture a farinha e o fermento.", "Asse a 180 °C por 40 minutos."],
            tips: ["Use forma untada e enfarinhada."],
            tags: ["doce", "bolo"],
            uncertain_fields: ["ingredients"],
          }
        : { is_recipe: false, title: "", servings: null, total_minutes: null, ingredients: [], steps: [], tips: [], tags: [], uncertain_fields: [] };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(draft) }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 100 },
          modelVersion: "gemini-3.8-flash",
        }),
      );
    });
  });
  server.listen(port, "127.0.0.1");
  return { state, close: () => server.close() };
}
