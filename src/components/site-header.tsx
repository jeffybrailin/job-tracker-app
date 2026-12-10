import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-5">
        <Link href="/" className="font-display text-2xl tracking-tight text-ink">
          Grow Track
        </Link>
        <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">
          Verified career ledger
        </p>
      </div>
    </header>
  );
}
