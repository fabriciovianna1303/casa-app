/**
 * Fala → itens da lista. "dois quilos de arroz, feijão e uma dúzia de ovos" → ["2 quilos de arroz", "feijão", "1 dúzia de ovos"].
 * Código puro; a quantidade e a unidade depois são lidas por parseQuickAdd.
 */
const NUMBERS: Record<string, string> = {
  um: "1", uma: "1", dois: "2", duas: "2", tres: "3", três: "3", quatro: "4", cinco: "5", seis: "6", sete: "7",
  oito: "8", nove: "9", dez: "10", onze: "11", doze: "12", quinze: "15", vinte: "20", trinta: "30",
};

/** "um e meio" → "1,5"; "meio quilo" → "0,5 quilo"; "dois" → "2" (só no começo de cada item). */
function numberWords(item: string): string {
  let s = item.trim();
  s = s.replace(/^(\p{L}+)\s+e\s+mei[oa]\b/iu, (all, w: string) => (NUMBERS[w.toLowerCase()] ? `${NUMBERS[w.toLowerCase()]},5` : all));
  s = s.replace(/^mei[oa]\b/i, "0,5");
  s = s.replace(/^(\p{L}+)\b/u, (w) => NUMBERS[w.toLowerCase()] ?? w);
  return s;
}

export function spokenItems(text: string): string[] {
  const protectedText = text
    .replace(/\s+/g, " ")
    // "um e meio" não é dois itens
    .replace(/\b(\p{L}+)\s+e\s+(mei[oa])\b/giu, "$1 §E§ $2");
  return protectedText
    .split(/\s*[,;]\s*|\s+e\s+|\s+mais\s+/i)
    .map((p) => p.replace(/§E§/g, "e").trim())
    .filter((p) => p.length >= 2)
    .map(numberWords)
    .map((p) => p.charAt(0).toLowerCase() === p.charAt(0) ? p : p.charAt(0).toLowerCase() + p.slice(1))
    .slice(0, 20);
}
