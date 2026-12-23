export const THEME_STORAGE_KEY = "grow-track-theme";
export const SIDEBAR_STORAGE_KEY = "grow-track-sidebar";

export type ThemeChoice = "light" | "dark" | "system";

export function readThemeChoice(value: string | null): ThemeChoice {
  return value === "dark" || value === "system" ? value : "light";
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean) {
  if (choice === "dark") {
    return "dark" as const;
  }
  if (choice === "system") {
    return systemDark ? ("dark" as const) : ("light" as const);
  }
  return "light" as const;
}

export function readCollapsed(value: string | null) {
  return value === "collapsed";
}

export function sidebarWidth(collapsed: boolean) {
  return collapsed ? 68 : 240;
}

export function sidebarToggleLabel(collapsed: boolean) {
  return collapsed ? "Expand sidebar" : "Collapse sidebar";
}

export function toggleSidebarValue(collapsed: boolean) {
  return collapsed ? "expanded" : "collapsed";
}

export function saveButtonLabel(pending: boolean, saved: boolean) {
  if (pending) {
    return "Saving";
  }
  if (saved) {
    return "Saved";
  }
  return "Save alert rule";
}

export function ownsRecord(actorId: string | null | undefined, ownerId: string | null | undefined) {
  return Boolean(actorId) && actorId === ownerId;
}
