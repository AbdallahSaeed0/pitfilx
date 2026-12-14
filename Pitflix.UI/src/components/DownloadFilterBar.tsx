// Filter chips for the Download modal: quality, max size, codec, source, extras, seeds and a title
// search. One filter state is shared by every provider tab (so "1080p under 3 GB" stays applied
// when switching from Torrentio to PSA) and is remembered between openings.
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import type { WsmTorrent } from "../api/wsm";

export const QUALITY_OPTIONS = ["4K", "1080p", "720p", "480p", "Unknown"] as const;

export const SIZE_OPTIONS = [
  { id: "any", label: "Any size", test: () => true },
  { id: "lt1", label: "< 1 GB", test: (gb: number) => gb > 0 && gb < 1 },
  { id: "lt2", label: "< 2 GB", test: (gb: number) => gb > 0 && gb < 2 },
  { id: "lt3", label: "< 3 GB", test: (gb: number) => gb > 0 && gb < 3 },
  { id: "lt5", label: "< 5 GB", test: (gb: number) => gb > 0 && gb < 5 },
  { id: "lt10", label: "< 10 GB", test: (gb: number) => gb > 0 && gb < 10 },
  { id: "gt10", label: "10 GB +", test: (gb: number) => gb >= 10 },
] as const;
export type SizeOptionId = (typeof SIZE_OPTIONS)[number]["id"];

type Trait = { id: string; label: string; re: RegExp };

const CODECS: Trait[] = [
  { id: "hevc", label: "HEVC / x265", re: /\b(hevc|x265|h\.?265)\b/i },
  { id: "x264", label: "x264", re: /\b(x264|h\.?264|avc)\b/i },
  { id: "av1", label: "AV1", re: /\bav1\b/i },
];

const SOURCES: Trait[] = [
  { id: "remux", label: "Remux", re: /\bremux\b/i },
  { id: "bluray", label: "BluRay", re: /\b(blu[\s.-]?ray|bdrip|brrip|bdremux)\b/i },
  { id: "webdl", label: "WEB-DL", re: /\bweb[\s.-]?dl\b/i },
  { id: "webrip", label: "WEBRip", re: /\bweb[\s.-]?rip\b/i },
];

const EXTRAS: Trait[] = [
  { id: "hdr", label: "HDR", re: /\bhdr(10\+?)?\b/i },
  { id: "dv", label: "Dolby Vision", re: /\b(dv|dovi|dolby[\s.-]?vision)\b/i },
  { id: "10bit", label: "10-bit", re: /\b10[\s.-]?bit\b/i },
  { id: "surround", label: "5.1 / 7.1", re: /\b(5\.1|7\.1|6ch|8ch|atmos|truehd|ddp?5|dts)\b/i },
];

const CAM_RE = /\b(cam|camrip|hdcam|ts|telesync|hdts|tc|telecine|screener|scr|dvdscr)\b/i;

export type DownloadFilters = {
  qualities: string[];
  size: SizeOptionId;
  codecs: string[];
  sources: string[];
  extras: string[];
  seededOnly: boolean;
  hideCam: boolean;
  text: string;
};

export const EMPTY_FILTERS: DownloadFilters = {
  qualities: [],
  size: "any",
  codecs: [],
  sources: [],
  extras: [],
  seededOnly: false,
  hideCam: false,
  text: "",
};

const STORAGE_KEY = "pitflix.download.filters.v1";

function loadFilters(): DownloadFilters {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_FILTERS;
    const parsed = JSON.parse(raw) as Partial<DownloadFilters>;
    return {
      ...EMPTY_FILTERS,
      ...parsed,
      size: SIZE_OPTIONS.some((o) => o.id === parsed.size) ? (parsed.size as SizeOptionId) : "any",
      text: "", // a title search is per-title, don't carry it to the next movie
    };
  } catch {
    return EMPTY_FILTERS;
  }
}

/** Filter state persisted to localStorage (minus the text search). */
export function useDownloadFilters() {
  const [filters, setFilters] = useState<DownloadFilters>(loadFilters);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...filters, text: "" }));
    } catch { /* ignore */ }
  }, [filters]);
  return [filters, setFilters] as const;
}

export function parseSizeGb(size: string): number {
  const match = size.match(/([\d.]+)\s*(TB|GB|MB)/i);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  return unit === "MB" ? value / 1024 : unit === "TB" ? value * 1024 : value;
}

function seedCount(t: WsmTorrent): number | null {
  for (const b of t.badges) {
    const m = b.match(/(\d+)\s*seeds?/i);
    if (m) return parseInt(m[1], 10);
  }
  const m = t.title.match(/👤\s*(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

function haystack(t: WsmTorrent): string {
  return `${t.title} ${t.badges.join(" ")} ${t.format}`;
}

function normalizeQuality(q: string): string {
  return (QUALITY_OPTIONS as readonly string[]).includes(q) ? q : "Unknown";
}

const traitById = (list: Trait[], id: string) => list.find((t) => t.id === id);

/** Whether a torrent passes every active filter. `skip` ignores one group (used for chip counts). */
export function matchesFilters(t: WsmTorrent, f: DownloadFilters, skip?: keyof DownloadFilters): boolean {
  const text = haystack(t);
  if (skip !== "qualities" && f.qualities.length && !f.qualities.includes(normalizeQuality(t.quality))) return false;
  if (skip !== "size" && f.size !== "any") {
    const opt = SIZE_OPTIONS.find((o) => o.id === f.size)!;
    if (!opt.test(parseSizeGb(t.size))) return false;
  }
  // Within a group chips are OR ("HEVC or AV1"); groups are AND.
  if (skip !== "codecs" && f.codecs.length && !f.codecs.some((id) => traitById(CODECS, id)?.re.test(text))) return false;
  if (skip !== "sources" && f.sources.length && !f.sources.some((id) => traitById(SOURCES, id)?.re.test(text))) return false;
  // Extras are AND — "HDR + 10-bit" means both.
  if (skip !== "extras" && f.extras.length && !f.extras.every((id) => traitById(EXTRAS, id)?.re.test(text))) return false;
  if (skip !== "seededOnly" && f.seededOnly) {
    const seeds = seedCount(t);
    if (seeds !== null && seeds <= 0) return false;
  }
  if (skip !== "hideCam" && f.hideCam && CAM_RE.test(t.title)) return false;
  if (skip !== "text" && f.text.trim()) {
    const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
    const lower = text.toLowerCase();
    if (!words.every((w) => lower.includes(w))) return false;
  }
  return true;
}

export function activeFilterCount(f: DownloadFilters): number {
  return (
    f.qualities.length + (f.size !== "any" ? 1 : 0) + f.codecs.length + f.sources.length +
    f.extras.length + (f.seededOnly ? 1 : 0) + (f.hideCam ? 1 : 0) + (f.text.trim() ? 1 : 0)
  );
}

function Chip({
  active, label, count, onClick, tone = "violet",
}: { active: boolean; label: string; count?: number; onClick: () => void; tone?: "violet" | "amber" }) {
  const activeCls = tone === "amber"
    ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
    : "border-pitflix-primary/70 bg-pitflix-primary/20 text-white";
  const disabled = !active && count === 0;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition ${
        active
          ? activeCls
          : disabled
            ? "cursor-default border-transparent text-white/20"
            : "border-white/[0.08] bg-white/[0.03] text-pitflix-muted hover:border-white/20 hover:text-white"
      }`}
    >
      {label}
      {count !== undefined ? (
        <span className={`tabular-nums text-[10px] ${active ? "opacity-80" : "opacity-50"}`}>{count}</span>
      ) : null}
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-[56px] shrink-0 pt-2 text-[10px] font-bold uppercase tracking-wider text-pitflix-subtle">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function DownloadFilterBar({
  items, filters, onChange, shownCount,
}: {
  items: WsmTorrent[];
  filters: DownloadFilters;
  onChange: (next: DownloadFilters) => void;
  shownCount: number;
}) {
  const [expanded, setExpanded] = useState(() => activeFilterCount(filters) > 0);

  // Count for each chip = rows that would show if that chip were picked, given the OTHER groups.
  const counts = useMemo(() => {
    const countWhere = (skip: keyof DownloadFilters, pred: (t: WsmTorrent) => boolean) =>
      items.filter((t) => matchesFilters(t, filters, skip) && pred(t)).length;
    const trait = (group: keyof DownloadFilters, list: Trait[]) =>
      Object.fromEntries(list.map((tr) => [tr.id, countWhere(group, (t) => tr.re.test(haystack(t)))]));
    return {
      quality: Object.fromEntries(QUALITY_OPTIONS.map((q) => [q, countWhere("qualities", (t) => normalizeQuality(t.quality) === q)])),
      size: Object.fromEntries(SIZE_OPTIONS.map((o) => [o.id, countWhere("size", (t) => o.test(parseSizeGb(t.size)))])),
      codecs: trait("codecs", CODECS),
      sources: trait("sources", SOURCES),
      extras: Object.fromEntries(EXTRAS.map((tr) => [tr.id, items.filter((t) =>
        matchesFilters(t, { ...filters, extras: filters.extras.includes(tr.id) ? filters.extras : [...filters.extras, tr.id] })).length])),
    };
  }, [items, filters]);

  const toggleIn = (key: "qualities" | "codecs" | "sources" | "extras", id: string) => {
    const list = filters[key];
    onChange({ ...filters, [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  };

  const active = activeFilterCount(filters);
  const hasSeedInfo = items.some((t) => seedCount(t) !== null);

  return (
    <div className="shrink-0 px-6 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 focus-within:border-white/25">
          <Search className="h-4 w-4 shrink-0 text-pitflix-subtle" aria-hidden />
          <span className="sr-only">Search releases</span>
          <input
            type="text"
            value={filters.text}
            onChange={(e) => onChange({ ...filters, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape" && filters.text) { e.stopPropagation(); onChange({ ...filters, text: "" }); }
            }}
            placeholder="Search releases (PSA, extended, multi…)"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-pitflix-subtle"
          />
          {filters.text ? (
            <button type="button" onClick={() => onChange({ ...filters, text: "" })} className="text-pitflix-subtle hover:text-white" aria-label="Clear search">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </label>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={`flex h-10 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold transition-colors ${
            expanded || active > 0
              ? "border-pitflix-primary/50 bg-pitflix-primary/15 text-white"
              : "border-white/[0.08] bg-white/[0.03] text-pitflix-muted hover:text-white"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
          {active > 0 ? (
            <span className="rounded-full bg-pitflix-primary px-1.5 text-[11px] leading-5 text-white">{active}</span>
          ) : null}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
        <span className="px-1 text-xs tabular-nums text-pitflix-subtle">
          {shownCount === items.length ? `${items.length} results` : `${shownCount} of ${items.length}`}
        </span>
        {active > 0 ? (
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTERS)}
            className="h-10 px-1 text-xs font-semibold text-violet-300 hover:text-white"
          >
            Clear all
          </button>
        ) : null}
      </div>

      {expanded ? (
        <div className="mt-2.5 flex flex-col gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <Group label="Quality">
            {QUALITY_OPTIONS.map((q) => (
              <Chip key={q} label={q} count={counts.quality[q]} active={filters.qualities.includes(q)} onClick={() => toggleIn("qualities", q)} />
            ))}
          </Group>
          <Group label="Size">
            {SIZE_OPTIONS.map((o) => (
              <Chip
                key={o.id}
                label={o.label}
                count={o.id === "any" ? undefined : counts.size[o.id]}
                active={filters.size === o.id}
                tone="amber"
                onClick={() => onChange({ ...filters, size: filters.size === o.id ? "any" : o.id })}
              />
            ))}
          </Group>
          <Group label="Codec">
            {CODECS.map((c) => (
              <Chip key={c.id} label={c.label} count={counts.codecs[c.id]} active={filters.codecs.includes(c.id)} onClick={() => toggleIn("codecs", c.id)} />
            ))}
          </Group>
          <Group label="Source">
            {SOURCES.map((s) => (
              <Chip key={s.id} label={s.label} count={counts.sources[s.id]} active={filters.sources.includes(s.id)} onClick={() => toggleIn("sources", s.id)} />
            ))}
          </Group>
          <Group label="Extras">
            {EXTRAS.map((x) => (
              <Chip key={x.id} label={x.label} count={counts.extras[x.id]} active={filters.extras.includes(x.id)} onClick={() => toggleIn("extras", x.id)} />
            ))}
            <span className="mx-1 h-5 w-px self-center bg-white/10" />
            <Chip label="Hide CAM / TS" active={filters.hideCam} onClick={() => onChange({ ...filters, hideCam: !filters.hideCam })} />
            {hasSeedInfo ? (
              <Chip label="Has seeders" active={filters.seededOnly} onClick={() => onChange({ ...filters, seededOnly: !filters.seededOnly })} />
            ) : null}
          </Group>
        </div>
      ) : null}
    </div>
  );
}
