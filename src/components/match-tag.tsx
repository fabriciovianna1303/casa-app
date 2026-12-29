/** Idêntico ou similar, com símbolo e palavra: não depende da cor. */
export function MatchTag({ similar }: { similar: boolean }) {
  return similar ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-lilac px-2 py-0.5 text-xs text-foreground">
      <span aria-hidden>≈</span> similar
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-foreground/25 px-2 py-0.5 text-xs">
      <span aria-hidden>=</span> idêntico
    </span>
  );
}
