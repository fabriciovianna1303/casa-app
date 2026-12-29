import type { Metadata } from "next";
import { HomeList } from "./home-list";

export const metadata: Metadata = {
  title: "Casa",
  description: "O que falta comprar para a casa, por cômodo e com valor estimado.",
};

export default function Page() {
  return <HomeList />;
}
