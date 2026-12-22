export function ExploreIntro({ storedToday }: { storedToday: number }) {
  return (
    <header className="max-w-2xl">
      <p className="text-xs font-medium uppercase tracking-wider text-muted">Grow Track / Discover</p>
      <h1 className="mt-1 text-[1.75rem] font-semibold leading-9 tracking-tight text-ink">Explore opportunities</h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        Explore employer-posted IT roles, internships and early-career positions. Save jobs and apply directly with the employer.
      </p>
      <p className="mt-1 text-xs text-muted">{storedToday} on this page first stored in the last day (not necessarily newly published).</p>
    </header>
  );
}
