import { useQuery } from "@tanstack/react-query";
import { PosterGridSkeleton } from "../components/ui/Skeleton";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link, Navigate, useParams } from "react-router-dom";
import { getAwardEdition, getAwardsCatalog, getAwardYears, type AwardEdition, type AwardNominee } from "../api/awards";
import { AwardCategorySection } from "../components/awards/AwardCategorySection";
import { NextBestPictureCredit, isNextBestPictureAward } from "../components/awards/NextBestPictureCredit";
import { MediaImage } from "../components/ui/MediaImage";
import { AwardWinnerRecommendations } from "../components/awards/AwardWinnerRecommendations";
import { useLibraryTmdbIndex, type LibraryTmdbIndex } from "../hooks/useLibraryTmdbIndex";
import { debugAwards } from "../utils/awardDebug";
import {
  accentBg,
  awardAccent,
  getAwardBrandingFallbackSrc,
  getAwardBrandingImageSrc,
} from "../utils/awardBranding";
import { filmResolver, mostWins, stripYearSuffix } from "../utils/awardStats";
import { nomineeMediaKind } from "../utils/awardNomineeMedia";
import { cn } from "../utils/cn";
import { toPosterSrc } from "../utils/posterSrc";


function inLibrary(n: AwardNominee, lib: LibraryTmdbIndex | null | undefined) {
  if (!n.tmdbId || n.tmdbId <= 0 || !lib) return false;
  return nomineeMediaKind(n.mediaType) === "tv" ? lib.seriesByTmdb.has(n.tmdbId) : lib.movieByTmdb.has(n.tmdbId);
}

function watchedIt(n: AwardNominee, lib: LibraryTmdbIndex | null | undefined) {
  if (!n.tmdbId || n.tmdbId <= 0 || !lib) return false;
  return nomineeMediaKind(n.mediaType) === "tv"
    ? lib.watchedSeriesTmdb.has(n.tmdbId)
    : lib.watchedMovieTmdb.has(n.tmdbId);
}

function categoryAnchor(id: string) {
  return `award-cat-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={cn(
        "flex h-12 w-full items-center justify-between rounded-xl border px-3.5 text-sm font-semibold text-white transition-colors",
        on ? "border-amber-400/70 bg-amber-400/10" : "border-white/10 bg-[#141418] hover:border-white/20",
      )}
    >
      {label}
      <span
        aria-hidden
        className={cn(
          "relative h-5 w-[34px] rounded-full border-2 transition-colors",
          on ? "border-amber-400 bg-amber-400" : "border-zinc-600",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full transition-all",
            on ? "left-[15px] bg-zinc-950" : "left-[2px] bg-zinc-500",
          )}
        />
      </span>
    </button>
  );
}

type HeaderProps = {
  awardId: string;
  awardName: string;
  accent: string;
  year: number;
  years: number[];
  edition?: AwardEdition;
  library?: LibraryTmdbIndex | null;
};

function EditionHeader({ awardId, awardName, accent, year, years, edition, library }: HeaderProps) {
  const sorted = [...years].sort((a, b) => a - b);
  const idx = sorted.indexOf(year);
  const prev = idx > 0 ? sorted[idx - 1] : null;
  const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;
  const base = `/awards/${encodeURIComponent(awardId)}`;
  const wins = edition ? mostWins(edition, 5) : [];
  const all = edition ? edition.categories.flatMap((c) => c.nominees) : [];
  const nominations = all.length;
  const seenFilms = new Set<string>();
  let watched = 0;
  let owned = 0;
  for (const n of all) {
    if (!n.tmdbId) continue;
    const k = `${n.mediaType}:${n.tmdbId}`;
    if (seenFilms.has(k)) continue;
    seenFilms.add(k);
    if (watchedIt(n, library)) watched++;
    if (inLibrary(n, library)) owned++;
  }

  const navBtn =
    "flex h-11 items-center gap-1.5 rounded-xl border border-white/10 bg-[#16161a] px-4 text-sm font-semibold text-white transition-colors hover:border-white/20";

  return (
    <header
      className="space-y-5 rounded-3xl border border-white/[0.06] px-6 py-6 sm:px-9 sm:py-7"
      style={{ background: `radial-gradient(80% 160% at 100% 0%, ${accentBg(accent, 0.18)} 0%, rgba(11,11,13,0) 55%)` }}
    >
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-pitflix-subtle">
        <Link to="/awards" className="flex min-h-11 items-center hover:text-white">
          Awards
        </Link>
        <span aria-hidden>/</span>
        <Link to={base} className="flex min-h-11 items-center hover:text-white">
          {awardName}
        </Link>
        <span aria-hidden>/</span>
        <span style={{ color: accent }}>{year}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-7">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-[18px] border bg-black sm:h-28 sm:w-28" style={{ borderColor: accentBg(accent, 0.3) }}>
          <MediaImage
            src={toPosterSrc(getAwardBrandingImageSrc(awardId) ?? edition?.eventPosterUrl ?? undefined)}
            fallbackSrc={toPosterSrc(getAwardBrandingFallbackSrc(awardId))}
            alt={awardName}
            className="h-full w-full"
            imgClassName="h-full w-full object-contain"
            fallbackText={awardName.slice(0, 2)}
          />
        </div>
        <div className="flex min-w-0 flex-[999_1_380px] flex-col gap-2">
          <h1 className="text-3xl font-bold leading-[1.05] tracking-tight text-white sm:text-[2.75rem]">
            {stripYearSuffix(edition?.label ?? `${awardName} ${year}`)}
          </h1>
          <p className="text-[15px] text-pitflix-muted">
            {year}
            {edition ? ` · ${edition.categories.length} categories · ${nominations} nominations` : " · Loading nominees…"}
            {edition && library ? ` · you've watched ${watched}, ${owned} in your library` : ""}
          </p>
          {isNextBestPictureAward(awardId) ? <NextBestPictureCredit compact className="self-start" /> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {prev != null ? (
            <Link to={`${base}/${prev}`} className={navBtn} aria-label={`Previous ceremony, ${prev}`}>
              <ChevronLeft className="h-4 w-4" />
              {prev}
            </Link>
          ) : null}
          <Link to={base} className={navBtn}>
            All years
          </Link>
          {next != null ? (
            <Link to={`${base}/${next}`} className={navBtn} aria-label={`Next ceremony, ${next}`}>
              {next}
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : null}
        </div>
      </div>
      {wins.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="mr-1 text-[13px] text-pitflix-subtle">Most wins</span>
          {wins.map((w, i) => (
            <span
              key={`${w.film}-${i}`}
              className={cn(
                "rounded-full border px-3 py-1.5 text-[13px]",
                i === 0 ? "font-bold" : "border-white/10 bg-[#18181c] font-semibold text-white",
              )}
              style={
                i === 0
                  ? { background: accentBg(accent, 0.14), borderColor: accentBg(accent, 0.35), color: accent }
                  : undefined
              }
            >
              {w.film} · {w.wins}
            </span>
          ))}
        </div>
      ) : null}
    </header>
  );
}

export function AwardEditionPage() {
  const { awardId, year: yearStr } = useParams();
  const year = Math.max(0, parseInt(yearStr ?? "", 10) || 0);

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

  const years = yearsQ.data ?? [];
  const yearsReady = yearsQ.isSuccess;
  const yearIsListed = year > 0 && years.includes(year);
  const editionFetchEnabled = Boolean(awardId && yearsReady && years.length > 0 && yearIsListed);

  const editionQ = useQuery({
    queryKey: ["award-edition", awardId, year],
    queryFn: () => getAwardEdition(awardId!, year),
    enabled: editionFetchEnabled,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  const libQ = useLibraryTmdbIndex();

  const [winnersOnly, setWinnersOnly] = useState(false);
  const [libraryOnly, setLibraryOnly] = useState(false);

  const edition = editionQ.data;

  const nomineeCount = useMemo(() => {
    if (!edition) return 0;
    return edition.categories.reduce((acc, c) => acc + c.nominees.length, 0);
  }, [edition]);

  useEffect(() => {
    debugAwards("AwardEditionPage", {
      selectedAward: awardId,
      selectedYear: year,
      nomineesLoaded: !!edition,
      entriesCount: nomineeCount,
    });
  }, [awardId, year, edition, nomineeCount]);

  if (!awardId) return <p className="text-pitflix-muted">Missing award</p>;

  const catalogMeta = (catQ.data ?? []).find((a) => a.id === awardId);
  const awardName = catalogMeta?.name ?? awardId;
  const accent = awardAccent(awardId, catalogMeta?.accent);


  if (!yearsReady)
    return (
      <PosterGridSkeleton />
    );

  if (years.length === 0)
    return (
      <div className="space-y-4">
        <Link to="/awards" className="text-sm text-pitflix-primary hover:underline">
          ← All awards
        </Link>
        <p className="text-sm text-pitflix-muted">No edition years available for this award yet.</p>
      </div>
    );

  if (year <= 0 || !years.includes(year)) {
    const latest = Math.max(...years);
    return <Navigate to={`/awards/${encodeURIComponent(awardId)}/${latest}`} replace />;
  }

  const editionPending = editionFetchEnabled && (editionQ.isPending || (editionQ.isFetching && !edition));
  const showNotFound = editionFetchEnabled && !editionPending && (editionQ.isError || !edition);

  if (showNotFound)
    return (
      <div className="space-y-4">
        <Link to="/awards" className="text-sm text-pitflix-primary hover:underline">
          ← All awards
        </Link>
        <p className="text-sm text-rose-200/90">Edition not found.</p>
      </div>
    );

  if (editionPending && !edition) {
    return (
      <div className="mx-auto w-full max-w-[1320px] space-y-8 pb-16">
        <EditionHeader awardId={awardId} awardName={awardName} accent={accent} year={year} years={years} />
        <PosterGridSkeleton />
      </div>
    );
  }

  if (!edition) {
    return null;
  }

  const sparseSeed =
    edition.categories.length <= 1 &&
    (edition.dataSource?.toLowerCase().includes("wikidata") ||
      edition.notes?.toLowerCase().includes("wikidata") ||
      edition.notes?.toLowerCase().includes("winner-only"));

  const visible = edition.categories
    .map((c) => ({
      category: c,
      nominees: c.nominees.filter(
        (n) => (!winnersOnly || n.winner) && (!libraryOnly || inLibrary(n, libQ.data)),
      ),
    }))
    .filter((x) => x.nominees.length > 0);

  const resolveFilm = filmResolver(edition);

  const jumpTo = (id: string) => {
    document.getElementById(categoryAnchor(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-8 pb-16">
      <EditionHeader
        awardId={awardId}
        awardName={awardName}
        accent={accent}
        year={edition.year}
        years={years}
        edition={edition}
        library={libQ.data}
      />

      {sparseSeed ? (
        <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 px-4 py-3 text-sm text-amber-100/90">
          <p className="font-medium">Partial award data</p>
          <p className="mt-1 text-xs text-pitflix-subtle">
            This year was seeded automatically (often winner-only), so some categories may be missing.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-start gap-10">
        <aside className="flex w-full flex-col gap-4 lg:sticky lg:top-4 lg:w-[240px] lg:shrink-0">
          <div className="flex flex-col gap-2">
            <Toggle label="Winners only" on={winnersOnly} onChange={setWinnersOnly} />
            <Toggle label="In my library" on={libraryOnly} onChange={setLibraryOnly} />
          </div>
          <nav aria-label="Categories" className="flex flex-col gap-0.5 border-t border-white/[0.06] pt-3.5">
            <p className="mx-3 mb-1.5 text-xs font-bold uppercase tracking-[0.1em] text-pitflix-subtle">Categories</p>
            <div className="flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto pr-1 lg:max-h-[calc(100vh-14rem)]">
              {visible.map(({ category, nominees }) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => jumpTo(category.id)}
                  className="flex min-h-10 items-center justify-between gap-2 rounded-[10px] px-3 text-left text-sm text-pitflix-muted transition-colors hover:bg-white/[0.05] hover:text-white"
                >
                  <span className="line-clamp-2">{category.name}</span>
                  <span className="text-xs text-zinc-600">{nominees.length}</span>
                </button>
              ))}
            </div>
          </nav>
        </aside>

        <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-11">
          {visible.length > 0 ? (
            visible.map(({ category, nominees }) => (
              <AwardCategorySection
                key={category.id}
                anchorId={categoryAnchor(category.id)}
                category={category}
                nominees={nominees}
                ceremonyYear={edition.year}
                libraryIndex={libQ.data}
                resolveFilm={resolveFilm}
              />
            ))
          ) : (
            <p className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-pitflix-subtle">
              {edition.categories.length === 0
                ? "No categories for this edition."
                : libraryOnly
                  ? "None of this year's nominees are in your library."
                  : "Nothing matches these filters."}
            </p>
          )}
        </div>
      </div>

      <AwardWinnerRecommendations edition={edition} library={libQ.data} />
    </div>
  );
}
