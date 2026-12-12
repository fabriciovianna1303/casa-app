// Só para checar tipos fora do Deno (npm run typecheck). A função roda no Edge Runtime do Supabase.
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
