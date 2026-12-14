import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getAwardEdition, getAwardsCatalog, getAwardYears, getAwardYearTiles } from "../api/awards";
import { NextBestPictureCredit, isNextBestPictureAward } from "../components/awards/NextBestPictureCredit";
import { MediaImage } from "../components/ui/MediaImage";
import { PosterGridSkeleton } from "../components/ui/Skeleton";
import { cn } from "../utils/cn";
import {
  accentBg,
  awardAccent,
  awardShortLabel,
  getAwardBrandingFallbackSrc,
  getAwardBrandingImageSrc,
} from "../utils/awardBranding";
import { headlineWinner, mostWins, stripYearSuffix } from "../utils/awardStats";
import { toPosterSrc } from "../utils/posterSrc";

function decadeOf(year: number) {
  return Math.floor(year / 10) * 10;
}

/** `/awards/:awardId` — one award's ceremonies, newest first, grouped by decade. */
export function AwardHubPage() {
  const { awardId } = useParams();

  const catQ = useQuery({
    queryKey: ["awards-catalog"],
    queryFn: getAwardsCatalog,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  const yearsQ = useQuery({
    queryKey: ["award-years", awardId],
    queryFn: () => getAwardYears(awardId!),
    enabled: !!awardId,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  const tilesQ = useQuery({
    queryKey: ["award-year-tiles", awardId],
    queryFn: () => getAwardYearTiles(awardId!),
    enabled: !!awardId,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  const years = useMemo(() => [...(yearsQ.data ?? [])].sort((a, b) => b - a), [yearsQ.data]);
  const latest = years[0] ?? 0;

  const latestQ = useQuery({
    queryKey: ["award-edition", awardId, latest],
    queryFn: () => getAwardEdition(awardId!, latest),
    enabled: !!awardId && latest > 0,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  const decades = useMemo(() => [...new Set(years.map(decadeOf))], [years]);
  const [decadePick, setDecadePick] = useState<number | null>(null);
  const decade = decadePick != null && decades.includes(decadePick) ? decadePick : (decades[0] ?? null);

  const labels = useMemo(() => {
    const m = new Map<number, string>();
    for (const t of tilesQ.data ?? []) if (t.label) m.set(t.year, t.label);
    return m;
  }, [tilesQ.data]);

  const latestEdition = latestQ.data;
  const wins = useMemo(() => (latestEdition ? mostWins(latestEdition, 3) : []), [latestEdition]);

  if (!awardId) return <p className="text-pitflix-muted">Missing award</p>;

  const meta = (catQ.data ?? []).find((x) => x.id === awardId);
  const name = meta?.name ?? awardId;
  const accent = awardAccent(awardId, meta?.accent);

  if ((catQ.isLoading && !catQ.data) || (yearsQ.isLoading && !yearsQ.data)) return <PosterGridSkeleton />;

  const shownYears = decade == null ? years : years.filter((y) => decadeOf(y) === decade);
  const headline = latestEdition ? headlineWinner(latestEdition) : null;
  const earliest = years.length ? years[years.length - 1] : null;

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-9 pb-14">
      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <section
        className="rounded-3xl border border-white/[0.06] px-6 py-7 sm:px-10 sm:py-8"
        style={{ background: `radial-gradient(90% 140% at 0% 0%, ${accentBg(accent, 0.2)} 0%, rgba(11,11,13,0) 60%)` }}
      >
        <div className="flex flex-col gap-6">
          <Link
            to="/awards"
            className="flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-pitflix-muted hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
            All awards
          </Link>
          <div className="flex flex-wrap items-center gap-9">
            <div
              className="h-40 w-40 shrink-0 overflow-hidden rounded-[22px] border bg-black sm:h-44 sm:w-44"
              style={{ borderColor: accentBg(accent, 0.3), boxShadow: `0 20px 60px ${accentBg(accent, 0.18)}` }}
            >
              <MediaImage
                src={toPosterSrc(getAwardBrandingImageSrc(awardId) ?? meta?.eventPosterUrl ?? undefined)}
                fallbackSrc={toPosterSrc(getAwardBrandingFallbackSrc(awardId))}
                alt={name}
                className="h-full w-full"
                imgClassName="h-full w-full object-contain"
                fallbackText={meta ? awardShortLabel(meta) : name.slice(0, 2)}
              />
            </div>
            <div className="flex min-w-0 flex-[999_1_420px] flex-col gap-3">
              {meta?.subtitle ? (
                <p className="text-xs font-bold uppercase tracking-[0.12em]" style={{ color: accent }}>
                  {meta.subtitle}
                </p>
              ) : null}
              <h1 className="text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl">{name}</h1>
              <p className="max-w-[620px] text-[15px] text-pitflix-muted">
                Pick a year to see each category's nominees, the winners, and what's already in your library.
              </p>
              {isNextBestPictureAward(awardId) ? <NextBestPictureCredit className="self-start" /> : null}
            </div>
            {years.length > 0 ? (
              <dl className="grid flex-[1_1_340px] grid-cols-3 gap-3">
                {[
                  [String(years.length), years.length === 1 ? "Ceremony" : "Ceremonies"],
                  [earliest != null ? String(earliest) : "—", "First on file"],
                  [String(latest), "Latest"],
                ].map(([v, k]) => (
                  <div key={k} className="rounded-[14px] border border-white/10 bg-[#141418]/80 p-4">
                    <dd className="text-[28px] font-bold leading-none text-white">{v}</dd>
                    <dt className="mt-1.5 text-xs text-pitflix-muted">{k}</dt>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>
      </section>

      {years.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/15 p-6 text-sm text-pitflix-subtle">
          {yearsQ.isError ? "Could not load this award's ceremonies." : "No ceremonies on file for this award yet."}
        </p>
      ) : (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-2xl font-bold text-white">Ceremonies</h2>
            {decades.length > 1 ? (
              <div role="tablist" aria-label="Decade" className="flex flex-wrap gap-2">
                {decades.map((d) => {
                  const on = d === decade;
                  return (
                    <button
                      key={d}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => setDecadePick(d)}
                      className={cn(
                        "h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
                        on ? "text-white" : "border-white/10 bg-[#141418] text-white/80 hover:text-white",
                      )}
                      style={on ? { borderColor: accent, background: accentBg(accent, 0.16) } : undefined}
                    >
                      {d}s
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Latest ceremony callout */}
          <Link
            to={`/awards/${encodeURIComponent(awardId)}/${latest}`}
            className="flex flex-wrap items-center gap-7 rounded-[20px] border px-7 py-6 transition-colors hover:brightness-110"
            style={{
              borderColor: accentBg(accent, 0.35),
              background: `linear-gradient(100deg, ${accentBg(accent, 0.1)} 0%, #141418 70%)`,
            }}
          >
            <div className="flex min-w-[140px] flex-col gap-1">
              <span className="text-xs font-bold uppercase tracking-[0.1em]" style={{ color: accent }}>
                Latest
              </span>
              <span className="text-[40px] font-bold leading-none text-white">{latest}</span>
              <span className="text-[13px] text-pitflix-muted">
                {stripYearSuffix(latestEdition?.label ?? labels.get(latest) ?? `${latest}`)}
              </span>
            </div>
            <div className="flex min-w-0 flex-[999_1_320px] flex-col gap-1.5">
              {headline ? (
                <>
                  <span className="text-[13px] text-pitflix-muted">{headline.category}</span>
                  <span className="text-3xl font-bold text-white">{headline.winner}</span>
                </>
              ) : (
                <span className="text-lg font-semibold text-white/80">
                  {latestQ.isLoading ? "Loading winners…" : "See nominees and winners"}
                </span>
              )}
              {wins.length > 0 ? (
                <span className="text-sm text-white/75">
                  Most wins: {wins.map((w) => `${w.film} (${w.wins})`).join(" · ")}
                </span>
              ) : null}
            </div>
            <span
              className="flex h-12 items-center gap-2 rounded-xl px-5 text-[15px] font-bold text-black"
              style={{ background: accent }}
            >
              Open ceremony
              <ChevronRight className="h-4 w-4" />
            </span>
          </Link>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
            {shownYears.map((y) => {
              const label = labels.get(y);
              return (
                <Link
                  key={y}
                  to={`/awards/${encodeURIComponent(awardId)}/${y}`}
                  aria-label={label ?? `${name} ${y}`}
                  className="group flex flex-col gap-2 rounded-2xl border border-white/[0.07] bg-[#141418] p-[18px] outline-none transition-[transform,border-color,background-color] duration-200 hover:-translate-y-[3px] hover:bg-[#18171a] focus-visible:-translate-y-[3px]"
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = accent)}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "")}
                  onFocus={(e) => (e.currentTarget.style.borderColor = accent)}
                  onBlur={(e) => (e.currentTarget.style.borderColor = "")}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[30px] font-bold leading-none text-white">{y}</span>
                    {y === latest ? (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                        style={{ background: accentBg(accent, 0.16), color: accent }}
                      >
                        Latest
                      </span>
                    ) : null}
                  </div>
                  <span className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-snug text-white/80">
                    {label ? stripYearSuffix(label) : name}
                  </span>
                  <span
                    className="flex items-center gap-0.5 text-xs font-bold opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    style={{ color: accent }}
                  >
                    Nominees & winners
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
