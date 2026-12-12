import Link from "next/link";

export default function LegalLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="pt-safe mx-auto max-w-2xl space-y-4 px-5 py-10 text-sm leading-relaxed [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:font-semibold">
      {children}
      <p><Link href="/" className="text-accent hover:underline">Voltar para o app</Link></p>
    </main>
  );
}
