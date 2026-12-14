/** New user-supplied images in /assets/awards/, existing fallbacks in /awards/branding/ */
const BRANDING: Record<string, { primary: string; fallback?: string }> = {
  "academy-awards": {
    primary: "/assets/awards/oscars.jpg",
    fallback: "/awards/branding/oscars.png",
  },
  "primetime-emmys": {
    primary: "/assets/awards/emmys.png",
    fallback: "/awards/branding/emmys.png",
  },
  bafta: {
    primary: "/assets/awards/bafta.png",
    fallback: "/awards/branding/bafta.png",
  },
  "golden-globes": {
    primary: "/assets/awards/golden-globes.png",
    fallback: "/awards/branding/golden-globes.png",
  },
};

/**
 * Logos for the Next Best Picture groups (`nbp-{code}`), 300×300 on black like the four above —
 * public/assets/awards/nbp-{code}.png. Sourced from Wikipedia/Wikimedia and the organisations' own sites;
 * NSFC publishes no logo, so its tile is a plain typographic mark.
 */
const NBP_LOGOS = new Set([
  "actor-awards", "afi", "ace", "asc", "adg", "csa", "cas", "cdg", "critics-choice", "dga", "spirit",
  "gotham", "lafca", "muahs", "mpse", "nbr", "nsfc", "nyfcc", "pga", "ves", "wga",
]);

export function getAwardBrandingImageSrc(awardId: string): string | undefined {
  const id = awardId.trim();
  if (id.startsWith("nbp-") && NBP_LOGOS.has(id.slice(4))) return `/assets/awards/${id}.png`;
  return BRANDING[id]?.primary;
}

export function getAwardBrandingFallbackSrc(awardId: string): string | undefined {
  return BRANDING[awardId.trim()]?.fallback;
}

/** Short display names for the curated ceremonies (their subtitles don't carry one). */
const SHORT_LABELS: Partial<Record<string, string>> = {
  "academy-awards": "Oscars",
  "primetime-emmys": "Emmys",
  bafta: "BAFTA",
  "golden-globes": "Golden Globes",
};

/** Accent colours for the curated ceremonies when the API sends none. */
const ACCENT_FALLBACKS: Partial<Record<string, string>> = {
  "academy-awards": "#d4af37",
  "primetime-emmys": "#60a5fa",
  bafta: "#f59e0b",
  "golden-globes": "#eab308",
};

export function awardAccent(awardId: string, apiAccent?: string | null): string {
  return apiAccent ?? ACCENT_FALLBACKS[awardId.trim()] ?? "#8b5cf6";
}

/** Short label for an award: "Oscars", "DGA", "Critics Choice"… */
export function awardShortLabel(a: { id: string; name: string; subtitle?: string | null }): string {
  const fixed = SHORT_LABELS[a.id.trim()];
  if (fixed) return fixed;
  const fromSubtitle = a.subtitle?.includes(" · ") ? a.subtitle.split(" · ")[0] : null;
  const fromName = /\(([^)]+)\)\s*$/.exec(a.name)?.[1] ?? null;
  let s = (fromSubtitle ?? fromName ?? "").split("-")[0]!.trim();
  if (!s || s.length > 6) {
    const plain = a.name.replace(/\s*\(.*?\)\s*/g, " ").trim();
    if (plain.length <= 16) return plain.replace(/\s+awards?$/i, "") || plain;
    s = plain
      .split(/\s+/)
      .filter((w) => w && !/^(of|the|and|&|awards?)$/i.test(w))
      .map((w) => w[0]!.toUpperCase())
      .join("")
      .slice(0, 4);
  }
  return s || a.name.slice(0, 2);
}

/** A 6-digit hex accent as an rgba string at the given opacity (0–1). */
export function accentBg(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
