/**
 * "Favorito do Hestia": um favorito do navegador que, tocado dentro do site do mercado (com a pessoa logada lá),
 * põe a lista inteira no carrinho do site. O app abre o site com a lista no fim do endereço (#hestia=código×qtd,…);
 * o favorito lê essa lista e usa o próprio "adicionar ao carrinho" do site. O app não vê login nem senha, e o
 * favorito não carrega nada de fora: todo o código está nele.
 *
 * Lojas: Tauste (Magento: POST /checkout/cart/add/product/{id} com o form_key da página).
 */

export type FavLine = { externalId: string; quantity: number };

/** Lista no endereço: "10169x2,10250x1" (só códigos numéricos e quantidades de 1 a 99, até 150 itens). */
export function encodeList(lines: FavLine[]): string {
  return lines
    .filter((l) => /^\d{1,12}$/.test(l.externalId))
    .slice(0, 150)
    .map((l) => `${l.externalId}x${Math.max(1, Math.min(99, Math.round(l.quantity)))}`)
    .join(",");
}

/** Endereço que abre o Tauste na unidade da casa já levando a lista. */
export function tausteListUrl(location: string | null | undefined, lines: FavLine[]): string | null {
  const list = encodeList(lines);
  if (!list) return null;
  const loc = location && /^[a-z0-9]{2,30}$/.test(location) ? location : "sorocaba1";
  return `https://tauste.com.br/${loc}/#hestia=${list}`;
}

/** Código do favorito (sem quebras de linha; vira "javascript:…"). */
export const FAVORITE_SOURCE = `(async()=>{
const say=m=>alert("Hestia: "+m);
const host=location.hostname;
const m=location.hash.match(/hestia=([0-9x,]+)/);
if(!m){say("abra o site pelo botão \\"Abrir no site com a lista\\" do Hestia e toque de novo no favorito.");return}
const items=m[1].split(",").map(p=>p.split("x").map(Number)).filter(([id,q])=>id>0&&q>0&&q<100).slice(0,150);
if(/(^|\\.)tauste\\.com\\.br$/.test(host)){
const fk=(document.querySelector("input[name=form_key]")||{}).value||(document.cookie.match(/(?:^|; )form_key=([^;]+)/)||[])[1];
if(!fk){say("não achei o código de segurança da página. Recarregue e toque de novo.");return}
const base=(location.pathname.match(/^\\/[a-z0-9]+\\//)||["/"])[0];
let ok=0,fail=0;
for(const [id,q] of items){
try{
const r=await fetch(base+"checkout/cart/add/product/"+id+"/",{method:"POST",credentials:"include",headers:{"X-Requested-With":"XMLHttpRequest"},body:new URLSearchParams({product:String(id),qty:String(q),form_key:fk})});
if(/customer\\/account\\/login/.test(r.url)){say("entre na sua conta do Tauste e toque de novo no favorito.");return}
r.ok?ok++:fail++;
}catch(e){fail++}
}
history.replaceState(null,"",location.pathname+location.search);
say(ok+" de "+items.length+" produtos foram para o carrinho"+(fail?" ("+fail+" com erro)":"")+". Abrindo o carrinho.");
location.href=base+"checkout/cart/";
return}
say("este site ainda não tem o favorito do Hestia.");
})();`;

/** Texto para salvar como endereço do favorito. */
export function favoriteHref(): string {
  return "javascript:" + encodeURIComponent(FAVORITE_SOURCE.replace(/\n/g, ""));
}

/** Lojas que já aceitam o favorito. */
export const FAVORITE_STORES = new Set(["tauste"]);
