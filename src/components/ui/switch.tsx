export function Switch({
  checked,
  onChange,
  label,
  name,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  name?: string;
}) {
  return (
    <label className="inline-flex max-w-full items-center gap-3 text-sm leading-5 text-ink">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 overflow-hidden rounded-full transition-colors duration-150 motion-reduce:transition-none ${checked ? "bg-primary" : "border border-rule bg-surface"}`}
      >
        <span
          className={`absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`}
        />
      </button>
      <span className="min-w-0">{label}</span>
      {name ? <input type="hidden" name={name} value={checked ? "on" : ""} /> : null}
    </label>
  );
}
