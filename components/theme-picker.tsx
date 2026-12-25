"use client";
import { useState } from "react";
import { Moon, Smartphone, Sun } from "lucide-react";
import { Segmented } from "./segmented";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

const icon = "max-[400px]:hidden";
const OPTIONS = [
  { value: "dark", label: "Dark", icon: <Moon size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
  { value: "light", label: "Light", icon: <Sun size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
  { value: "system", label: "Match phone", icon: <Smartphone size={17} strokeWidth={1.75} aria-hidden className={icon} /> },
] as const;

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const pick = (t: Theme) => {
    setTheme(t);
    document.documentElement.dataset.theme = t;
    document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return <div className="max-w-md"><Segmented name="theme" legend="Appearance" value={theme} onChange={pick} options={OPTIONS} /></div>;
}
