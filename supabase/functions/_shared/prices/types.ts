import type { Pack } from "./units.ts";

/** Produto encontrado na busca de uma loja. */
export type Candidate = {
  externalId: string;
  name: string;
  brand: string | null;
  url: string | null;
  imageUrl: string | null;
  price: number | null;
  listPrice: number | null;
  onSale: boolean;
  available: boolean;
  pack: Pack | null;
  /** Código de barras, quando a loja informa (Atacadão e outras VTEX, Confiança). */
  ean?: string | null;
};

/** Preço atual de um produto já vinculado. */
export type PriceResult = {
  price: number | null;
  listPrice: number | null;
  onSale: boolean;
  available: boolean;
};

export type ProductRef = { externalId: string; url: string | null; location: string };

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; method?: "GET" | "POST"; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface StoreAdapter {
  id: string;
  search(query: string, location: string, fetchFn: FetchLike): Promise<Candidate[]>;
  getPrice(ref: ProductRef, fetchFn: FetchLike): Promise<PriceResult>;
}

export class AdapterError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
    this.name = "AdapterError";
  }
}

export const USER_AGENT = "CasaApp/1.0 (app domestico, uso pessoal; precos de itens da casa)";
