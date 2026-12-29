import type { Metadata } from "next";
import { InviteView } from "./invite-view";

export const metadata: Metadata = {
  title: "Convite",
  description: "Entre em uma casa do Hestia pelo convite que você recebeu.",
};

export default function Page() {
  return <InviteView />;
}
