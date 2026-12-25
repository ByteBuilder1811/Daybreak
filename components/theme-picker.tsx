"use client";
import { useState } from "react";
import { Moon, Smartphone, Sun } from "lucide-react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

const OPTIONS = [["dark", "Dark", Moon], ["light", "Light", Sun], ["system", "Match phone", Smartphone]] as const;

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const pick = (t: Theme) => {
    setTheme(t);
    document.documentElement.dataset.theme = t;
    document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <fieldset><legend className="sr-only">Appearance</legend>
      <div className="grid max-w-md grid-cols-3 gap-1 rounded-xl bg-raised p-1">{OPTIONS.map(([v, l, Icon]) => (
        <label key={v} className="cursor-pointer"><input type="radio" name="theme" value={v} checked={theme === v} onChange={() => pick(v)} className="peer sr-only" />
          <span className="flex min-h-10 items-center justify-center gap-2 rounded-lg text-[0.9375rem] font-medium text-ink-2 transition-colors duration-150 hover:text-ink peer-checked:bg-surface peer-checked:font-semibold peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-accent-ink"><Icon size={17} strokeWidth={1.75} aria-hidden className="max-[380px]:hidden" />{l}</span></label>))}</div>
    </fieldset>
  );
}
