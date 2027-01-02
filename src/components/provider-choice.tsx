export function ProviderChoice({value, change, disabled}: {
  value: string; change: (provider: string) => void; disabled?: boolean;
}) {
  return <label className="mt-3 block text-sm text-ink">
    AI provider
    <select className="mt-1 h-10 w-full rounded-lg border border-rule bg-paper px-2"
      value={value} onChange={e => change(e.target.value)} disabled={disabled}>
      <option value="gemini">Gemini only</option>
      <option value="groq">Groq only</option>
      <option value="both">Gemini first, then Groq</option>
    </select>
    <span className="mt-1 block text-xs text-muted">{value === "both"
      ? "Both providers may receive the same text if Gemini is unavailable or returns an unusable answer."
      : "If unavailable, Grow Track uses local processing."}</span>
  </label>;
}
