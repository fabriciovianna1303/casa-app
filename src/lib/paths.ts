/** Rotas abertas sem login. */
export const PUBLIC_PATHS = [
  "/login",
  "/cadastro",
  "/esqueci-senha",
  "/auth",
  "/convite",
  "/termos",
  "/privacidade",
];

export function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/** Aceita só caminhos internos, para evitar redirecionamento aberto. */
export function safeNext(next: string | null | undefined, fallback = "/mercado") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}
