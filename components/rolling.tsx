"use client";
import { useEffect, useState } from "react";

/** Shows a figure; if it changed since this device last saw it, the changed digits roll in. The text is always the real value. */
export function Rolling({ text, id }: { text: string; id: string }) {
  const [old, setOld] = useState<string | null>("");
  useEffect(() => {
    try {
      const was = sessionStorage.getItem(`roll-${id}`);
      sessionStorage.setItem(`roll-${id}`, text);
      if (was === text) { setOld(null); return; }
      if (was) setOld(was);
    } catch { /* storage blocked: the first-time roll simply plays again */ }
    const t = setTimeout(() => setOld(null), 900);
    return () => clearTimeout(t);
  }, [text, id]);
  if (old === null) return <>{text}</>;
  const pad = text.length - old.length;
  return <>{[...text].map((c, i) => c === old[i - pad] ? c : <span key={`${i}${c}`} className="digit" style={{ animationDelay: `${i * 35}ms` }}>{c}</span>)}</>;
}
