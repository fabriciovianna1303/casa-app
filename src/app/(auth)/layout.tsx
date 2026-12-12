export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="pt-safe mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <div className="mb-8 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="size-11 rounded-xl" />
        <div>
          <p className="text-xl font-semibold">Casa</p>
          <p className="text-sm text-muted">Mercado, receitas, casa e Salem</p>
        </div>
      </div>
      {children}
    </main>
  );
}
