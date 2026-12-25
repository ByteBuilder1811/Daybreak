export const THEMES = ["dark", "light", "system"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "theme";
export const asTheme = (v: string | undefined): Theme => (THEMES.includes(v as Theme) ? (v as Theme) : "dark");
