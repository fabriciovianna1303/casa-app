/** Aviso entre telas deste aparelho: o botão "Adicionar" grava e a tela aberta por trás recarrega. */
export type Change = "tarefas" | "casa";

export const emitChange = (what: Change) => window.dispatchEvent(new CustomEvent("hestia:mudou", { detail: what }));

export function onChange(what: Change, run: () => void): () => void {
  const listen = (e: Event) => (e as CustomEvent<Change>).detail === what && run();
  window.addEventListener("hestia:mudou", listen);
  return () => window.removeEventListener("hestia:mudou", listen);
}
