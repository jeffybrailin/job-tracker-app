"use client";

import { useSyncExternalStore } from "react";
import { readThemeChoice, resolveTheme, THEME_STORAGE_KEY, type ThemeChoice } from "@/lib/ui-state";

function subscribe(listener: () => void) {
  window.addEventListener("grow-track-theme", listener);
  return () => window.removeEventListener("grow-track-theme", listener);
}

function apply(choice: ThemeChoice) {
  const resolved = resolveTheme(choice, window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  window.dispatchEvent(new Event("grow-track-theme"));
}

export function ThemeChoiceControl() {
  const choice = useSyncExternalStore(subscribe, () => readThemeChoice(window.localStorage.getItem(THEME_STORAGE_KEY)), () => "light" as ThemeChoice);
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Appearance">
      {(["light", "dark", "system"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={choice === value}
          onClick={() => apply(value)}
          className={`h-9 px-3 text-sm ${choice === value ? "bg-primary text-on-primary" : "border border-rule text-ink"}`}
        >
          {value === "light" ? "Light" : value === "dark" ? "Dark" : "System"}
        </button>
      ))}
    </div>
  );
}
