import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Versão publicada agora (o app aberto compara com a dele). */
export function GET() {
  return NextResponse.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev" },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
