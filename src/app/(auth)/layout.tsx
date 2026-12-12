export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="pt-safe mx-auto grid min-h-dvh w-full max-w-5xl content-center gap-4 px-4 py-8 md:grid-cols-2">
      <section className="card flex min-h-48 flex-col justify-between gap-8 bg-lilac p-6 md:min-h-[32rem] md:p-8">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-sm">
            <span className="size-1.5 rounded-full bg-foreground" aria-hidden /> Hestia · app da família
          </p>
          <div className="hidden gap-2 sm:flex">
            <span className="chip">Mercado</span>
            <span className="chip">Salem</span>
          </div>
        </div>
        <p className="headline text-4xl md:text-6xl">
          Sua casa,<br />
          <span className="text-foreground/55">organizada em</span> um lugar.
        </p>
      </section>
      <section className="card p-6 md:p-8">{children}</section>
    </main>
  );
}
