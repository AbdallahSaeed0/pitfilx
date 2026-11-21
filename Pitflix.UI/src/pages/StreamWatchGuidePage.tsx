import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clapperboard, Play, RotateCcw, SkipForward } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  endWatchGuideRewatch,
  getWatchGuideRewatch,
  startWatchGuideRewatch,
  toggleWatchGuideRewatch,
  toggleWatchGuideSkip,
  type WatchGuideRewatchStatus,
} from "../api/history";
import { getStreamTitlePreviews, type StreamTitlePreview } from "../api/stream";
import { pitflixConfirm } from "../utils/pitflixDialog";
import { MediaImage } from "../components/ui/MediaImage";
import {
  getWatchGuide,
  guidePosterRefs,
  guideTitleKey,
  watchGuideSkipsQueryKey,
  useWatchGuideProgress,
  type WatchGuideEntry,
  type WatchGuideStep,
  type WatchGuideTier,
  type WatchGuideTitle,
} from "../features/streaming/watchGuides";
import { markStreamingWatched, unmarkStreamingWatched } from "../hooks/markStreamingWatched";
import { cn } from "../utils/cn";
import type { StreamingDetailsLocationState } from "./StreamingDetailsPage";

type TypeFilter = "all" | "unwatched" | "films" | "tv";
type TierFilter = "all" | "essential" | "core";
type OrderMode = "story" | "release";

const PREFS_KEY = "pitflix.watch-guide.prefs";

type Prefs = { type: TypeFilter; tier: TierFilter; order: OrderMode; showSteps: boolean; showSkipped: boolean };
const DEFAULT_PREFS: Prefs = { type: "all", tier: "all", order: "story", showSteps: true, showSkipped: true };

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* per-viewer convenience only */
  }
}

const TIER_STYLE: Record<WatchGuideTier, { label: string; cls: string }> = {
  essential: { label: "Essential", cls: "bg-pitflix-primary text-white" },
  recommended: { label: "Recommended", cls: "bg-sky-500/20 text-sky-300" },
  optional: { label: "Optional", cls: "bg-white/10 text-white/60" },
  unconfirmed: { label: "Unconfirmed", cls: "bg-amber-500/15 text-amber-300" },
};

function TierPill({ tier }: { tier: WatchGuideTier }) {
  const t = TIER_STYLE[tier];
  return (
    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", t.cls)}>{t.label}</span>
  );
}

function daysUntil(isoDate: string): number {
  const target = new Date(`${isoDate}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

const entryKey = (e: WatchGuideEntry, i: number) =>
  e.kind === "title" ? `t:${e.mediaType}:${e.tmdbId}:${e.season ?? 0}` : `s:${i}:${e.label}`;

export function StreamWatchGuidePage() {
  const { guideId } = useParams();
  const guide = getWatchGuide(guideId);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const progress = useWatchGuideProgress(guide);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (patch: Partial<Prefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });

  const { data: previews } = useQuery({
    queryKey: ["stream-title-previews", guideId],
    queryFn: () => getStreamTitlePreviews(guide ? guidePosterRefs(guide) : []),
    enabled: !!guide,
    staleTime: 24 * 60 * 60_000,
  });
  const previewOf = (tmdbId: number, mediaType: "Movie" | "Series"): StreamTitlePreview | undefined =>
    previews?.find((p) => p.tmdbId === tmdbId && p.mediaType === mediaType);

  const rewatchKey = ["watch-guide-rewatch", guideId] as const;
  const { data: rewatch } = useQuery({
    queryKey: rewatchKey,
    queryFn: () => getWatchGuideRewatch(guideId!),
    enabled: !!guide,
    staleTime: 60_000,
  });
  const rewatchActive = rewatch?.active === true;

  if (!guide) {
    return <div className="py-24 text-center text-pitflix-muted">Watch guide not found.</div>;
  }

  const titleText = (t: WatchGuideTitle) => {
    const base = previewOf(t.tmdbId, t.mediaType)?.title ?? "…";
    return t.season ? `${base} (Season ${t.season})` : base;
  };
  const releaseOf = (t: WatchGuideTitle) => t.released ?? previewOf(t.tmdbId, t.mediaType)?.releaseDate ?? "9999";
  const yearOf = (t: WatchGuideTitle) => (t.released ? t.released.slice(0, 4) : previewOf(t.tmdbId, t.mediaType)?.year ?? "");

  const openDetails = (tmdbId: number, mediaType: "Movie" | "Series", title: string) => {
    const state: StreamingDetailsLocationState = {
      tmdbId,
      mediaType,
      title,
      posterUrl: previewOf(tmdbId, mediaType)?.posterUrl ?? null,
    };
    navigate("/stream-details", { state });
  };

  const toggleWatched = async (item: WatchGuideTitle, key: string) => {
    if (busyId) return;
    const wasWatched = progress.isWatched(item);
    setBusyId(key);
    setError(null);
    // Optimistic: flip it in the shared watched-ids list right away.
    qc.setQueryData<number[]>(["watched-tmdb-ids", item.mediaType], (old = []) =>
      wasWatched ? old.filter((id) => id !== item.tmdbId) : [...old, item.tmdbId],
    );
    const p = previewOf(item.tmdbId, item.mediaType);
    const input = { tmdbId: item.tmdbId, mediaType: item.mediaType, title: p?.title ?? "", posterUrl: p?.posterUrl };
    try {
      if (wasWatched) await unmarkStreamingWatched(input, qc);
      else await markStreamingWatched(input, qc);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update watched state.");
    } finally {
      void qc.invalidateQueries({ queryKey: ["watched-tmdb-ids"] });
      setBusyId(null);
    }
  };

  const isRewatched = (t: WatchGuideTitle) =>
    rewatch?.active === true &&
    (t.mediaType === "Series" ? rewatch.seriesIds : rewatch.movieIds).includes(t.tmdbId);
  /** How many times this title was rewatched, all time (not just this run). */
  const rewatchCountOf = (t: WatchGuideTitle) =>
    (t.mediaType === "Series" ? rewatch?.seriesCounts : rewatch?.movieCounts)?.[String(t.tmdbId)] ?? 0;

  const toggleRewatch = async (item: WatchGuideTitle, key: string) => {
    const busy = `r:${key}`;
    if (busyId) return;
    const was = isRewatched(item);
    setBusyId(busy);
    setError(null);
    // Optimistic: flip it in the run's list right away (and start the run if this is the first tick).
    qc.setQueryData<WatchGuideRewatchStatus>(rewatchKey, (old) => {
      const base =
        old?.active === true
          ? old
          : { ...old, active: true as const, startedAt: new Date().toISOString(), movieIds: [], seriesIds: [] };
      const field = item.mediaType === "Series" ? "seriesIds" : "movieIds";
      const ids = base[field];
      const countField = item.mediaType === "Series" ? "seriesCounts" : "movieCounts";
      const counts = { ...(base[countField] ?? {}) };
      const k = String(item.tmdbId);
      counts[k] = Math.max(0, (counts[k] ?? 0) + (was ? -1 : 1));
      return {
        ...base,
        [field]: was ? ids.filter((id) => id !== item.tmdbId) : [...ids, item.tmdbId],
        [countField]: counts,
      };
    });
    const p = previewOf(item.tmdbId, item.mediaType);
    try {
      await toggleWatchGuideRewatch(guide.id, {
        tmdbId: item.tmdbId,
        mediaType: item.mediaType,
        title: p?.title ?? "",
        posterUrl: p?.posterUrl,
        rewatched: !was,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update rewatch.");
    } finally {
      void qc.invalidateQueries({ queryKey: rewatchKey });
      void qc.invalidateQueries({ queryKey: ["watched-tmdb-ids"] });
      void qc.invalidateQueries({ queryKey: ["watch-stats"] });
      void qc.invalidateQueries({ queryKey: ["stats"] });
      setBusyId(null);
    }
  };

  const toggleSkip = async (item: WatchGuideTitle, key: string) => {
    const busy = `s:${key}`;
    if (busyId) return;
    const skipKey = guideTitleKey(item);
    const was = progress.isSkipped(item);
    setBusyId(busy);
    setError(null);
    const qk = watchGuideSkipsQueryKey(guide.id);
    qc.setQueryData<string[]>(qk, (old = []) => (was ? old.filter((k) => k !== skipKey) : [...old, skipKey]));
    try {
      const next = await toggleWatchGuideSkip(guide.id, skipKey, !was);
      qc.setQueryData<string[]>(qk, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update skip.");
      void qc.invalidateQueries({ queryKey: qk });
    } finally {
      setBusyId(null);
    }
  };

  const startRewatch = async () => {
    try {
      await startWatchGuideRewatch(guide.id);
    } catch {
      setError("Could not start the rewatch.");
    }
    void qc.invalidateQueries({ queryKey: rewatchKey });
  };

  const endRewatch = async () => {
    const ok = await pitflixConfirm(
      "End this rewatch? The progress bar resets next time you start one. Your rewatches stay in your watch history.",
    );
    if (!ok) return;
    try {
      await endWatchGuideRewatch(guide.id);
    } catch {
      setError("Could not end the rewatch.");
    }
    void qc.invalidateQueries({ queryKey: rewatchKey });
  };

  const passesTier = (tier: WatchGuideTier) =>
    prefs.tier === "all" || (prefs.tier === "essential" ? tier === "essential" : tier === "essential" || tier === "recommended");
  const passesTitle = (t: WatchGuideTitle) => {
    if (!passesTier(t.tier)) return false;
    if (progress.isSkipped(t) && (!prefs.showSkipped || prefs.type === "unwatched")) return false;
    if (prefs.type === "unwatched") return rewatchActive ? !isRewatched(t) : !progress.isWatched(t);
    if (prefs.type === "films") return t.mediaType === "Movie";
    if (prefs.type === "tv") return t.mediaType === "Series";
    return true;
  };
  // Steps only make sense in story order, and only beside the kind of title they belong to.
  const passesStep = (s: WatchGuideStep) =>
    prefs.order === "story" && prefs.showSteps && passesTier(s.tier) && prefs.type !== "tv";

  // Numbering follows the full story order so a title keeps its number whatever the filter.
  const numberOf = new Map<string, number>();
  {
    let n = 0;
    guide.sections.forEach((s) => s.entries.forEach((e, i) => numberOf.set(entryKey(e, i), ++n)));
  }

  const allTitles = guide.sections.flatMap((s) => s.entries.filter((e): e is WatchGuideTitle => e.kind === "title"));
  // During a rewatch, "next up" walks the rewatch instead of the first-time watch.
  const nextUp = allTitles.find(
    (t) => passesTitle(t) && !progress.isSkipped(t) && (rewatchActive ? !isRewatched(t) : !progress.isWatched(t)),
  );
  // Rewatch progress counts only titles that aren't skipped, same as the main progress.
  const rewatchTotal = progress.countedTitles.length;
  const rewatchedCount = progress.countedTitles.filter(isRewatched).length;
  const rewatchPercent = rewatchTotal > 0 ? Math.round((rewatchedCount / rewatchTotal) * 100) : 0;
  const targetDays = daysUntil(guide.target.releaseDate);
  const targetPreview = previewOf(guide.target.tmdbId, guide.target.mediaType);

  const renderTitle = (t: WatchGuideTitle, key: string) => {
    const title = titleText(t);
    const p = previewOf(t.tmdbId, t.mediaType);
    const watched = progress.isWatched(t);
    const rewatched = isRewatched(t);
    const rewatchCount = rewatchCountOf(t);
    const skipped = progress.isSkipped(t);
    // What "done" means depends on the run: during a rewatch, a title is done once rewatched.
    const done = skipped || (rewatchActive ? rewatched : watched);
    const isNext = nextUp === t;
    return (
      <li
        key={key}
        className={cn(
          "flex items-center gap-4 rounded-xl border p-2.5 pr-4 transition",
          skipped && "opacity-45",
          isNext ? "border-pitflix-primary/60 bg-pitflix-primary/10" : "border-white/[0.06] bg-pitflix-surface/40 hover:border-white/15",
        )}
      >
        <span className={cn("w-7 shrink-0 text-center text-base font-bold tabular-nums", done ? "text-pitflix-subtle" : "text-white")}>
          {String(numberOf.get(key) ?? 0).padStart(2, "0")}
        </span>
        <button
          type="button"
          onClick={() => openDetails(t.tmdbId, t.mediaType, p?.title ?? title)}
          className={cn("h-[84px] w-14 shrink-0 overflow-hidden rounded-md bg-pitflix-card/40", done && "opacity-50")}
          aria-label={`Open ${title}`}
        >
          <MediaImage src={p?.posterUrl ?? null} alt={title} className="h-full w-full object-cover" fallbackText={title} />
        </button>
        <button type="button" onClick={() => openDetails(t.tmdbId, t.mediaType, p?.title ?? title)} className="min-w-0 flex-1 text-left">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <TierPill tier={t.tier} />
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-white/60">
              {t.short ? "SHORT" : t.mediaType === "Series" ? "TV" : "FILM"}
            </span>
            {t.fox && <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-300">FOX</span>}
            {isNext && <span className="rounded bg-pitflix-primary px-1.5 py-0.5 text-[10px] font-semibold text-white">NEXT UP</span>}
            {skipped && (
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-white/70">SKIPPED</span>
            )}
            {rewatched && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">REWATCHED</span>
            )}
            {rewatchCount > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300/90"
                title={`Rewatched ${rewatchCount} time${rewatchCount === 1 ? "" : "s"} in total`}
              >
                <RotateCcw className="h-2.5 w-2.5" strokeWidth={3} />
                {rewatchCount}×
              </span>
            )}
          </div>
          <p className={cn("truncate font-semibold", done ? "text-white/50" : "text-white")}>{title}</p>
          <p className={cn("mt-0.5 line-clamp-2 text-xs", done ? "text-pitflix-subtle" : "text-pitflix-muted")}>
            {[yearOf(t), t.note].filter(Boolean).join(" · ")}
          </p>
        </button>
        {isNext && (
          <button
            type="button"
            onClick={() => openDetails(t.tmdbId, t.mediaType, p?.title ?? title)}
            className="hidden shrink-0 items-center gap-1.5 rounded-lg bg-pitflix-primary px-3 py-2 text-xs font-semibold text-white hover:brightness-110 sm:inline-flex"
          >
            <Play className="h-3.5 w-3.5" fill="currentColor" /> Watch
          </button>
        )}
        <button
          type="button"
          onClick={() => void toggleSkip(t, key)}
          disabled={busyId === `s:${key}`}
          title={skipped ? "Unskip — count it again" : "Skip — leave it out of the progress"}
          aria-pressed={skipped}
          className={cn(
            "flex h-9 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition disabled:opacity-50",
            skipped
              ? "border-white/40 bg-white/15 text-white"
              : "border-white/10 text-white/35 hover:border-white/40 hover:text-white/80",
          )}
        >
          <SkipForward className="h-3.5 w-3.5" strokeWidth={2.5} />
          {skipped ? "Unskip" : "Skip"}
        </button>
        <button
          type="button"
          onClick={() => void toggleRewatch(t, key)}
          disabled={busyId === `r:${key}`}
          title={
            rewatched
              ? "Undo rewatch (your original watch stays)"
              : rewatchActive
                ? "Mark as rewatched"
                : "Mark as rewatched — starts a rewatch of this guide"
          }
          aria-pressed={rewatched}
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50",
            rewatched
              ? "border-emerald-500 bg-emerald-500 text-white"
              : "border-white/15 text-white/35 hover:border-emerald-400/70 hover:text-emerald-300",
          )}
        >
          <RotateCcw className="h-4 w-4" strokeWidth={2.5} />
        </button>
        <button
          type="button"
          onClick={() => void toggleWatched(t, key)}
          disabled={busyId === key}
          title={
            watched
              ? "Mark as not watched"
              : t.season
                ? "Mark as watched (tracked for the whole show)"
                : "Mark as watched"
          }
          aria-pressed={watched}
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50",
            watched ? "border-pitflix-primary bg-pitflix-primary text-white" : "border-white/20 text-white/40 hover:border-white/50 hover:text-white",
          )}
        >
          <Check className="h-4 w-4" strokeWidth={3} />
        </button>
      </li>
    );
  };

  const renderStep = (s: WatchGuideStep, key: string) => {
    const poster = s.ofTmdbId ? previewOf(s.ofTmdbId, s.ofMediaType ?? "Movie")?.posterUrl ?? null : null;
    return (
      <li key={key} className="ml-11 flex items-center gap-3 rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-3 py-2">
        <span className="w-7 shrink-0 text-center text-xs font-semibold tabular-nums text-pitflix-subtle">
          {String(numberOf.get(key) ?? 0).padStart(2, "0")}
        </span>
        <div className="h-10 w-7 shrink-0 overflow-hidden rounded bg-pitflix-card/40 opacity-70">
          {poster ? <img src={poster} alt="" className="h-full w-full object-cover" /> : null}
        </div>
        <Clapperboard className="h-4 w-4 shrink-0 text-pitflix-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white/85">{s.label}</p>
          <p className="truncate text-xs text-pitflix-subtle">{s.note}</p>
        </div>
        <TierPill tier={s.tier} />
      </li>
    );
  };

  const chip = (active: boolean) =>
    cn(
      "rounded-full px-3 py-1 text-xs font-medium transition",
      active ? "bg-white text-black" : "bg-white/[0.06] text-white/70 hover:bg-white/[0.12] hover:text-white",
    );

  // Release order: a flat list of titles by release date (steps don't apply).
  const releaseList = allTitles
    .map((t) => ({ t, key: entryKey(t, 0) }))
    .filter(({ t }) => passesTitle(t))
    .sort((a, b) => releaseOf(a.t).localeCompare(releaseOf(b.t)));

  return (
    <div className="pb-12">
      <button type="button" onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1 text-sm text-pitflix-muted hover:text-white">
        ← Back
      </button>

      {/* Header + stats + progress */}
      <div className="mb-5 rounded-2xl border border-white/[0.06] bg-pitflix-surface/60 p-5">
        <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-pitflix-primary">Watch guide</p>
        <h1 className="text-3xl font-bold text-white">{guide.name}</h1>
        <p className="mt-1 text-sm text-pitflix-muted">{guide.tagline}</p>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Total", value: progress.total },
            { label: "Watched", value: progress.watched },
            { label: "Remaining", value: progress.remaining },
            { label: "Essential left", value: progress.essentialLeft, accent: true },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-white/[0.04] px-3 py-2.5">
              <p className={cn("text-2xl font-bold tabular-nums", s.accent ? "text-pitflix-primary" : "text-white")}>
                {progress.loaded ? s.value : "–"}
              </p>
              <p className="text-[11px] uppercase tracking-wider text-pitflix-subtle">{s.label}</p>
            </div>
          ))}
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-baseline justify-between text-sm">
            <span className="font-semibold text-white">
              {progress.loaded ? `${progress.watched} / ${progress.total} watched` : "Loading progress…"}
            </span>
            <span className="tabular-nums text-pitflix-muted">{progress.loaded ? `${progress.percent}%` : ""}</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.watched}>
            <div className="h-full rounded-full bg-pitflix-primary transition-[width] duration-500" style={{ width: `${progress.loaded ? progress.percent : 0}%` }} />
          </div>
          {progress.loaded && !rewatchActive && (
            <p className="mt-2 text-xs text-pitflix-subtle">
              {nextUp ? `Next up: ${titleText(nextUp)}` : `All caught up — ready for ${guide.target.title}.`}
            </p>
          )}
        </div>

        {/* Rewatch run */}
        <div className="mt-4 border-t border-white/[0.06] pt-4">
          {rewatch?.active ? (
            <>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                <span className="font-semibold text-emerald-300">
                  <RotateCcw className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={2.5} />
                  Rewatch: {rewatchedCount} / {rewatchTotal}
                  <span className="ml-2 text-xs font-normal text-pitflix-subtle">
                    since {new Date(rewatch.startedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums text-pitflix-muted">{rewatchPercent}%</span>
                  <button type="button" onClick={() => void endRewatch()} className="text-xs text-pitflix-subtle underline-offset-2 hover:text-white hover:underline">
                    End rewatch
                  </button>
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={rewatchTotal} aria-valuenow={rewatchedCount}>
                <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${rewatchPercent}%` }} />
              </div>
              <p className="mt-2 text-xs text-pitflix-subtle">
                {nextUp ? `Rewatch next: ${titleText(nextUp)}` : `Rewatch done — ready for ${guide.target.title}.`}
                {" · Anything you watch from now on counts automatically."}
              </p>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-pitflix-subtle">
                Seen it all before? Start a rewatch to track a second run with its own progress — your watch history stays as it is.
              </p>
              <button
                type="button"
                onClick={() => void startRewatch()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.5} /> Start a rewatch
              </button>
            </div>
          )}
        </div>
        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
      </div>

      {/* Controls */}
      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All"],
              ["unwatched", rewatchActive ? "Not rewatched" : "Unwatched"],
              ["films", "Films"],
              ["tv", "TV"],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={chip(prefs.type === v)} onClick={() => setPrefs({ type: v })}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "Every tier"],
              ["core", "Essential + Recommended"],
              ["essential", "Essential only"],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={chip(prefs.tier === v)} onClick={() => setPrefs({ tier: v })}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["story", "Story order"],
              ["release", "Release order"],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className={chip(prefs.order === v)} onClick={() => setPrefs({ order: v })}>
              {l}
            </button>
          ))}
        </div>
        {progress.skippedCount > 0 && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-white/70">
            <input type="checkbox" checked={prefs.showSkipped} onChange={(e) => setPrefs({ showSkipped: e.target.checked })} />
            Show skipped ({progress.skippedCount})
          </label>
        )}
        {prefs.order === "story" && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-white/70">
            <input type="checkbox" checked={prefs.showSteps} onChange={(e) => setPrefs({ showSteps: e.target.checked })} />
            Credits-scene steps
          </label>
        )}
      </div>

      {/* List */}
      {prefs.order === "story" ? (
        <div className="flex flex-col gap-6">
          {guide.sections.map((section) => {
            const titles = section.entries.filter(
              (e): e is WatchGuideTitle => e.kind === "title" && !progress.isSkipped(e),
            );
            const watchedHere = titles.filter((t) => progress.isWatched(t)).length;
            const visible = section.entries
              .map((e, i) => ({ e, key: entryKey(e, i) }))
              .filter(({ e }) => (e.kind === "title" ? passesTitle(e) : passesStep(e)));
            if (visible.length === 0) return null;
            return (
              <section key={section.name}>
                <div className="mb-2 flex items-baseline justify-between border-b border-white/[0.06] pb-1.5">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-white">{section.name}</h2>
                  <span className="text-xs tabular-nums text-pitflix-subtle">
                    {progress.loaded ? `${watchedHere} / ${titles.length} watched` : ""}
                  </span>
                </div>
                <ol className="flex flex-col gap-2">
                  {visible.map(({ e, key }) => (e.kind === "title" ? renderTitle(e, key) : renderStep(e, key)))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <ol className="flex flex-col gap-2">{releaseList.map(({ t, key }) => renderTitle(t, key))}</ol>
      )}

      {/* The goal */}
      <button
        type="button"
        onClick={() => openDetails(guide.target.tmdbId, guide.target.mediaType, guide.target.title)}
        className="mt-6 flex w-full items-center gap-4 rounded-2xl border border-dashed border-pitflix-primary/50 bg-gradient-to-r from-pitflix-primary/15 to-transparent p-3 text-left hover:border-pitflix-primary"
      >
        <div className="h-[96px] w-16 shrink-0 overflow-hidden rounded-md bg-pitflix-card/40">
          <MediaImage src={targetPreview?.posterUrl ?? null} alt={guide.target.title} className="h-full w-full object-cover" fallbackText={guide.target.title} />
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-pitflix-primary">The goal</p>
          <p className="text-xl font-bold text-white">{guide.target.title}</p>
          <p className="mt-0.5 text-sm text-pitflix-muted">
            {targetDays > 0
              ? `In theaters in ${targetDays} day${targetDays === 1 ? "" : "s"} · ${new Date(`${guide.target.releaseDate}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`
              : "Out now"}
          </p>
        </div>
      </button>
    </div>
  );
}
