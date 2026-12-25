export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "look";
export const asTheme = (v: string | undefined): Theme => (THEMES.includes(v as Theme) ? (v as Theme) : "light");

export const TONES = [["marigold", "Marigold", "#ffb524"], ["coral", "Coral", "#ff8a66"], ["sky", "Sky", "#86c5ff"], ["mint", "Mint", "#63dcab"]] as const;
export type Tone = (typeof TONES)[number][0];
export const TONE_COOKIE = "tone";
export const asTone = (v: string | undefined): Tone => TONES.find(([t]) => t === v)?.[0] ?? "marigold";
