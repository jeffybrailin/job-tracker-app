import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-5">
        <Link href="/" className="text-lg font-semibold text-ink">
          Grow Track
        </Link>
        <p className="text-[13px] text-muted">Career tracker</p>
      </div>
    </header>
  );
}
