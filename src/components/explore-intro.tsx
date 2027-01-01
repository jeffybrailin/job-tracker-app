export function ExploreIntro({ storedToday }: { storedToday: number }) {
  return (
    <header>
      <h1 className="text-[1.75rem] font-bold leading-9 tracking-tight text-ink">Find jobs</h1>
      <p className="mt-2 text-sm text-muted">Search by role, skill or company.
        {storedToday > 0 && ` ${storedToday} added here in 24 hours.`}
      </p>
    </header>
  );
}
