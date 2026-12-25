"use client";
import { useState } from "react";
import { Moon, Smartphone, Sun } from "lucide-react";
import { Segmented } from "./segmented";
import { THEME_COOKIE, TONE_COOKIE, TONES, type Theme, type Tone } from "@/lib/theme";

const icon = "max-[400px]:hidden";
/** Cross-fades the whole screen where the browser can; otherwise switches at once. */
const fade = (change: () => void) => { if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(change); else change(); };

const OPTIONS = [
  { value: "light", label: "Light", icon: <Sun size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
  { value: "dark", label: "Dark", icon: <Moon size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
  { value: "system", label: "Match phone", icon: <Smartphone size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
] as const;

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const pick = (t: Theme) => {
    setTheme(t);
    fade(() => { document.documentElement.dataset.theme = t; });
    document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return <div className="max-w-md"><Segmented name="theme" legend="Appearance" value={theme} onChange={pick} options={OPTIONS} /></div>;
}

/** The one loud colour of the app. */
export function TonePicker({ initial }: { initial: Tone }) {
  const [tone, setTone] = useState<Tone>(initial);
  const pick = (t: Tone) => {
    setTone(t);
    fade(() => { document.documentElement.dataset.tone = t; });
    document.cookie = `${TONE_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <fieldset><legend className="label">App colour</legend>
      <div className="flex flex-wrap gap-3">{TONES.map(([v, label, hex]) => (
        <label key={v} className="flex cursor-pointer flex-col items-center gap-1.5 text-sm font-medium">
          <input type="radio" name="tone" value={v} checked={tone === v} onChange={() => pick(v)} className="peer sr-only" />
          <span aria-hidden className="size-12 rounded-full ring-ink ring-offset-3 ring-offset-canvas transition-transform duration-150 active:scale-95 peer-checked:ring-3 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-8 peer-focus-visible:outline-accent-ink" style={{ background: hex }} />{label}
        </label>))}</div>
    </fieldset>
  );
}
