export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header>
      <h1 className="text-[28px] font-semibold leading-snug text-ink">{title}</h1>
      {description ? (
        <p className="mt-2 max-w-2xl text-[15px] leading-6 text-muted">{description}</p>
      ) : null}
    </header>
  );
}
