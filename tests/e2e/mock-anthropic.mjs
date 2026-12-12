/** Servidor falso da API da Anthropic para os testes (não gasta tokens). Grava o último pedido. */
import { createServer } from "node:http";

export function startMockAnthropic(port = 4010) {
  const state = { last: null, calls: 0 };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      state.calls++;
      state.last = { url: req.url, headers: req.headers, body: JSON.parse(body || "{}") };
      const text = JSON.stringify(state.last.body.messages?.[0]?.content ?? "");
      const isRecipe = /ingredientes/i.test(text);
      const draft = isRecipe
        ? {
            is_recipe: true,
            title: "Bolo de cenoura de liquidificador",
            servings: 8,
            total_minutes: 50,
            ingredients: [
              { quantity: 3, unit: null, item: "cenouras médias", note: "picadas", uncertain: false },
              { quantity: 0.5, unit: "xícara", item: "óleo", note: null, uncertain: false },
              { quantity: 2, unit: "xícara", item: "açúcar", note: null, uncertain: false },
              { quantity: 3, unit: null, item: "ovos", note: null, uncertain: false },
              { quantity: 2, unit: "xícara", item: "farinha de trigo", note: null, uncertain: true },
            ],
            steps: ["Bata no liquidificador as cenouras, o óleo, o açúcar e os ovos.", "Misture a farinha e o fermento.", "Asse a 180 °C por 40 minutos."],
            tips: ["Use forma untada e enfarinhada."],
            tags: ["doce", "bolo"],
            uncertain_fields: ["ingredients"],
          }
        : { is_recipe: false, title: "", servings: null, total_minutes: null, ingredients: [], steps: [], tips: [], tags: [], uncertain_fields: [] };
      res.writeHead(200, { "content-type": "application/json", "request-id": "req_mock" });
      res.end(
        JSON.stringify({
          id: "msg_mock",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-5",
          content: [{ type: "text", text: JSON.stringify(draft) }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 100 },
        }),
      );
    });
  });
  server.listen(port, "127.0.0.1");
  return { state, close: () => server.close() };
}
