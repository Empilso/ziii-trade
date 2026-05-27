// design_handoff_ziii_ui_v2/hooks/useUiState.ts
//
// Sugestão de hook único pra centralizar todo o estado de UI persistido
// (densidade, accent, idioma, recolhimento e larguras dos painéis).
// Adicionar a hooks/useUiState.ts no repo.

import { useEffect, useState } from "react";

export type Density = "compact" | "normal" | "comfortable";
export type AccentKey = "lime" | "cyan" | "amber" | "magenta";
export type Lang = "pt" | "en";

const ACCENT_MAP: Record<AccentKey, { c: string; t: string }> = {
  lime:    { c: "#C6FF00", t: "#0a0b0d" },
  cyan:    { c: "#4DE5E5", t: "#062023" },
  amber:   { c: "#FF9A3C", t: "#1a0d00" },
  magenta: { c: "#FF5DA2", t: "#1a0010" },
};

function applyAccent(key: AccentKey) {
  const a = ACCENT_MAP[key];
  const r = document.documentElement.style;
  r.setProperty("--accent", a.c);
  r.setProperty("--accent-text", a.t);
  const hex = a.c.replace("#", "");
  const R = parseInt(hex.slice(0, 2), 16);
  const G = parseInt(hex.slice(2, 4), 16);
  const B = parseInt(hex.slice(4, 6), 16);
  r.setProperty("--accent-soft", `rgba(${R}, ${G}, ${B}, 0.10)`);
  r.setProperty("--accent-line", `rgba(${R}, ${G}, ${B}, 0.32)`);
}

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v == null) return fallback;
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}
function write<T>(key: string, value: T) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

export function useUiState() {
  const [density, setDensity]               = useState<Density>(() => read("ziii.density", "normal"));
  const [accent, setAccent]                 = useState<AccentKey>(() => read("ziii.accent", "lime"));
  const [lang, setLang]                     = useState<Lang>(() => read("ziii.lang", "pt"));
  const [navCollapsed, setNavCollapsed]     = useState<boolean>(() => read("ziii.nav.collapsed", false));
  const [wlCollapsed, setWlCollapsed]       = useState<boolean>(() => read("ziii.watchlist.collapsed", false));
  const [wlWidth, setWlWidth]               = useState<number>(() => read("ziii.watchlist.width", 320));
  const [intelCollapsed, setIntelCollapsed] = useState<boolean>(() => read("ziii.intel.collapsed", false));
  const [intelWidth, setIntelWidth]         = useState<number>(() => read("ziii.intel.width", 360));

  // Persist
  useEffect(() => write("ziii.density", density), [density]);
  useEffect(() => write("ziii.accent",  accent),  [accent]);
  useEffect(() => write("ziii.lang",    lang),    [lang]);
  useEffect(() => write("ziii.nav.collapsed",       navCollapsed),   [navCollapsed]);
  useEffect(() => write("ziii.watchlist.collapsed", wlCollapsed),    [wlCollapsed]);
  useEffect(() => write("ziii.watchlist.width",     wlWidth),        [wlWidth]);
  useEffect(() => write("ziii.intel.collapsed",     intelCollapsed), [intelCollapsed]);
  useEffect(() => write("ziii.intel.width",         intelWidth),     [intelWidth]);

  // Apply density + accent at root
  useEffect(() => { document.documentElement.dataset.density = density; }, [density]);
  useEffect(() => { applyAccent(accent); }, [accent]);

  return {
    density, setDensity,
    accent,  setAccent,
    lang,    setLang,
    navCollapsed,   setNavCollapsed,
    wlCollapsed,    setWlCollapsed,
    wlWidth,        setWlWidth,
    intelCollapsed, setIntelCollapsed,
    intelWidth,     setIntelWidth,
  };
}
