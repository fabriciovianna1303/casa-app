import { SpendingBoard } from "./spending-board";

export const metadata = { title: "Gastos", description: "Quanto a casa gastou no mercado, por mês e por loja." };

export default function Page() {
  return <SpendingBoard />;
}
