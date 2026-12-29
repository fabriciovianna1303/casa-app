import { redirect } from "next/navigation";

/** Endereço antigo da tela de preços (alertas, atalhos): agora é a página Comparativos. */
export default function Page() {
  redirect("/mercado?aba=comparativos");
}
