import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Link as LinkIcon, Pin, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MediaImage } from "../components/ui/MediaImage";
import { AirDateCountdown } from "../components/ui/AirDateCountdown";
import { nextEpisodeStreamDetailsState, SeasonEpisodeBadge } from "../features/nextEpisodes/nextEpisodeAirUi";
import { airDateToUtcMs } from "../hooks/useCountdown";
import { toPosterSrc } from "../utils/posterSrc";
import {
  discoverTvSchedule,
  discoverTvSearch,
  getComingSoon,
  getNextEpisodesAirScoped,
  getNextEpisodesFollowed,
  getNextEpisodesPins,
  putNextEpisodesFollowed,
  putNextEpisodesPins,
  type FollowedExternalShow,
  type NextEpisodeAir,
} from "../api/homeDiscover";
import { ReleaseCalendarSection } from "../features/nextEpisodes/ReleaseCalendarSection";
import { getAllSeries } from "../api/series";
import type { MediaCard } from "../types/media";
import { useDebounce } from "../hooks/useDebounce";
import { Spinner } from "../components/ui/Spinner";
import { cn } from "../utils/cn";
type SeriesPage = { items?: MediaCard[]; total?: number };

const card = "rounded-2xl border border-white/[0.07] bg-[#141418]";

const searchInputClass =
  "w-full min-h-11 rounded-xl border border-white/10 bg-[#0f0f12] py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-pitflix-muted transition-colors focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/25";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left until the episode airs, matching the countdown (0 = under a day, or already out). */
function daysUntil(airDate: string): number {
  const t = airDateToUtcMs(airDate, null);
  if (t == null) return 0;
  return Math.max(0, Math.floor((t - Date.now()) / DAY_MS));
}

function airDateParts(airDate: string) {
  const d = new Date(`${airDate.slice(0, 10)}T00:00:00`);
  return {
    date: d,
    dow: d.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase(),
    day: d.getDate(),
    long: d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }).toUpperCase(),
    month: d.toLocaleDateString(undefined, { month: "long", year: "numeric" }).toUpperCase(),
  };
}

const rowKey = (r: NextEpisodeAir) => `${r.kind ?? "lib"}-${r.showTmdbId}-${r.airDate}-${r.season}-${r.episodeNumber}`;

/** Where a schedule row opens: the library series, or the stream page for followed TMDB-only shows. */
function RowLink({ row, className, children, ariaLabel }: { row: NextEpisodeAir; className?: string; children: React.ReactNode; ariaLabel?: string }) {
  if (row.libraryShowId != null)
    return (
      <Link to={`/series/${row.libraryShowId}`} className={className} aria-label={ariaLabel}>
        {children}
      </Link>
    );
  return (
    <Link to="/stream-details" state={nextEpisodeStreamDetailsState(row)} className={className} aria-label={ariaLabel}>
      {children}
    </Link>
  );
}

function PinButton({
  row,
  pinned,
  busy,
  onToggle,
  className,
}: {
  row: NextEpisodeAir;
  pinned: boolean;
  busy: boolean;
  onToggle: (id: number, pin: boolean) => void;
  className?: string;
}) {
  if (row.libraryShowId == null) return null;
  const id = row.libraryShowId;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onToggle(id, !pinned)}
      aria-label={pinned ? `Unpin ${row.showTitle}` : `Pin ${row.showTitle}`}
      aria-pressed={pinned}
      title={pinned ? "Pinned — click to unpin" : "Pin to keep it on top"}
      className={cn(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors disabled:opacity-50",
        pinned
          ? "border-pitflix-primary/50 bg-pitflix-primary/20 text-violet-200"
          : "border-white/10 text-pitflix-muted hover:border-pitflix-primary/50 hover:text-white",
        className,
      )}
    >
      <Pin className={cn("h-4 w-4", pinned && "fill-current")} />
    </button>
  );
}

export function NextEpisodesPage() {
  const qc = useQueryClient();
  const [librarySearch, setLibrarySearch] = useState("");
  const debouncedLib = useDebounce(librarySearch, 350);
  const [externalSearch, setExternalSearch] = useState("");
  const debouncedExternal = useDebounce(externalSearch, 350);
  const [externalPickTmdb, setExternalPickTmdb] = useState<number | null>(null);
  const [view, setView] = useState<"agenda" | "calendar">("agenda");
  const [searchMode, setSearchMode] = useState<"tmdb" | "library">("tmdb");

  const pinsQ = useQuery({
    queryKey: ["home-next-episodes-pins"],
    queryFn: getNextEpisodesPins,
    staleTime: 30_000,
  });

  const followedQ = useQuery({
    queryKey: ["home-next-episodes-followed"],
    queryFn: getNextEpisodesFollowed,
    staleTime: 30_000,
  });

  const scheduleQ = useQuery({
    queryKey: ["home-next-episodes", "all"],
    queryFn: () => getNextEpisodesAirScoped({ view: "all", limit: 200 }),
    staleTime: 60_000,
  });

  const comingSoonQ = useQuery({
    queryKey: ["home-coming-soon"],
    queryFn: getComingSoon,
    staleTime: 10 * 60_000,
  });

  const searchQ = useQuery({
    queryKey: ["next-ep-page-series-search", debouncedLib],
    queryFn: () =>
      getAllSeries({
        search: debouncedLib.trim(),
        page: 1,
        pageSize: 35,
        lang: "en",
      }) as Promise<SeriesPage>,
    enabled: debouncedLib.trim().length >= 1,
    staleTime: 30_000,
  });

  const externalHitsQ = useQuery({
    queryKey: ["discover-tv-search", debouncedExternal],
    queryFn: () => discoverTvSearch(debouncedExternal.trim()),
    enabled: debouncedExternal.trim().length >= 2,
    staleTime: 60_000,
  });

  const externalScheduleQ = useQuery({
    queryKey: ["discover-tv-schedule", externalPickTmdb],
    queryFn: () => discoverTvSchedule(externalPickTmdb!),
    enabled: externalPickTmdb != null && externalPickTmdb > 0,
    staleTime: 60_000,
  });

  const savePins = useMutation({
    mutationFn: putNextEpisodesPins,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["home-next-episodes-pins"] });
      await qc.invalidateQueries({ queryKey: ["home-next-episodes"] });
    },
  });

  const saveFollowed = useMutation({
    mutationFn: putNextEpisodesFollowed,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["home-next-episodes-followed"] });
      await qc.invalidateQueries({ queryKey: ["home-next-episodes"] });
    },
  });

  const pinnedIds = useMemo(() => new Set(pinsQ.data?.showIds ?? []), [pinsQ.data?.showIds]);

  const followedTmdbIds = useMemo(
    () => new Set((followedQ.data ?? []).map((f) => f.tmdbId)),
    [followedQ.data],
  );

  const setPinned = (next: Set<number>) => {
    void savePins.mutate([...next]);
  };

  const addPin = (id: number) => {
    const n = new Set(pinnedIds);
    n.add(id);
    setPinned(n);
  };

  const removePin = (id: number) => {
    const n = new Set(pinnedIds);
    n.delete(id);
    setPinned(n);
  };

  const setFollowedList = (next: FollowedExternalShow[]) => {
    void saveFollowed.mutate(next);
  };

  const addFollowed = (f: FollowedExternalShow) => {
    const list = [...(followedQ.data ?? [])];
    if (list.some((x) => x.tmdbId === f.tmdbId)) return;
    list.push(f);
    setFollowedList(list);
  };

  const removeFollowed = (tmdbId: number) => {
    setFollowedList((followedQ.data ?? []).filter((x) => x.tmdbId !== tmdbId));
  };

  const searchHits = searchQ.data?.items ?? [];
  const rows = scheduleQ.data ?? [];
  const pinnedSchedule = rows.filter((r) => r.pinned);
  const restSchedule = rows.filter((r) => !r.pinned);
  const titleByLibraryId = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows) {
      if (r.libraryShowId != null) m.set(r.libraryShowId, r.showTitle);
    }
    for (const s of searchHits) m.set(s.id, s.title);
    return m;
  }, [rows, searchHits]);

  const isPinned = (r: NextEpisodeAir) => !!r.pinned || !!(r.libraryShowId && pinnedIds.has(r.libraryShowId));
  const togglePin = (id: number, pin: boolean) => (pin ? addPin(id) : removePin(id));
  // Pinned shows first, then by air date — the order the API returns within each group.
  const ordered = [...pinnedSchedule, ...restSchedule];
  const byDate = [...rows].sort((x, y) => x.airDate.localeCompare(y.airDate));
  const hero = byDate[0];
  const soon = byDate.slice(1, 3);
  const months = useMemo(() => {
    const groups: { month: string; items: NextEpisodeAir[] }[] = [];
    for (const r of byDate) {
      const m = airDateParts(r.airDate).month;
      const last = groups[groups.length - 1];
      if (last && last.month === m) last.items.push(r);
      else groups.push({ month: m, items: [r] });
    }
    return groups;
    // byDate is derived from rows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const todayLabel = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }).toUpperCase();

  return (
    <div className="w-full space-y-6 pb-14">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <Link to="/" className="inline-flex min-h-8 items-center gap-1.5 text-sm font-semibold text-pitflix-muted transition-colors hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <p className="text-xs font-bold tracking-[0.12em] text-violet-300">{todayLabel}</p>
          <h1 className="text-4xl font-bold tracking-tight text-white">Next episodes</h1>
          <p className="text-sm text-pitflix-muted">
            {rows.length > 0
              ? `${rows.length} episode${rows.length === 1 ? "" : "s"} coming from your library, pins and followed shows · times in Cairo`
              : "Air dates from TMDB for your library, pins and followed shows"}
          </p>
        </div>
        <div role="tablist" aria-label="View" className="flex gap-1 rounded-xl border border-white/[0.07] bg-[#141418] p-1">
          {(["agenda", "calendar"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "min-h-10 rounded-lg px-5 text-sm font-semibold capitalize transition-colors",
                view === v ? "bg-pitflix-primary text-white" : "text-pitflix-muted hover:text-white",
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </header>

      {hero ? (
        <section className="grid gap-4 lg:grid-cols-12">
          <article className={cn(card, "relative flex min-h-[250px] flex-col justify-end gap-4 overflow-hidden p-7 lg:col-span-6")}>
            {hero.posterUrl ? (
              <MediaImage
                src={toPosterSrc(hero.posterUrl)}
                alt=""
                className="absolute inset-0 h-full w-full"
                imgClassName="h-full w-full object-cover object-top opacity-35 blur-[2px] scale-105"
              />
            ) : null}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141418] via-[#141418]/80 to-[#3b1d6e]/40" aria-hidden />
            <span className="relative self-start rounded-full bg-pitflix-primary px-2.5 py-1 text-[11px] font-bold tracking-[0.08em] text-white">
              UP NEXT · {airDateParts(hero.airDate).long.split(",")[0]}
            </span>
            <div className="relative">
              <RowLink row={hero} className="text-3xl font-bold tracking-tight text-white hover:underline">
                {hero.showTitle}
              </RowLink>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[15px] text-white/80">
                <SeasonEpisodeBadge season={hero.season} episodeNumber={hero.episodeNumber} />
                {hero.episodeTitle || "Episode"}
              </p>
            </div>
            <div className="relative flex flex-wrap items-center gap-3">
              <AirDateCountdown airDate={hero.airDate} layout="segments" size="md" />
              <span className="flex-1" />
              <PinButton row={hero} pinned={isPinned(hero)} busy={savePins.isPending} onToggle={togglePin} />
              <RowLink row={hero} className="flex min-h-10 items-center rounded-xl bg-white px-4 text-sm font-bold text-black transition-colors hover:bg-white/90">
                {hero.libraryShowId != null ? "Open show" : "Stream"}
              </RowLink>
            </div>
          </article>
          {soon.map((r, i) => {
            const d = daysUntil(r.airDate);
            return (
              <RowLink
                key={rowKey(r)}
                row={r}
                className={cn(
                  card,
                  "flex flex-col justify-between gap-4 p-6 transition-colors hover:border-white/20 lg:col-span-3",
                  i === 0 ? "bg-[linear-gradient(160deg,#0c2a3d_0%,#141418_70%)]" : "bg-[linear-gradient(160deg,#3a1d0c_0%,#141418_70%)]",
                )}
              >
                <div>
                  <p className={cn("text-[11px] font-bold tracking-[0.1em]", i === 0 ? "text-sky-300" : "text-orange-300")}>
                    {airDateParts(r.airDate).long}
                  </p>
                  <p className="mt-2 text-xl font-bold leading-tight text-white">{r.showTitle}</p>
                  <p className="mt-1 text-[13px] text-white/75">
                    S{r.season ?? "?"} · E{r.episodeNumber ?? "?"} — {r.episodeTitle || "Episode"}
                  </p>
                </div>
                <p className="flex items-baseline gap-1.5">
                  {d === 0 ? (
                    <span className="text-2xl font-bold text-emerald-300">Today</span>
                  ) : (
                    <>
                      <span className="text-4xl font-bold tracking-tight text-white">{d}</span>
                      <span className="text-[13px] text-pitflix-muted">{d === 1 ? "day" : "days"} to go</span>
                    </>
                  )}
                </p>
              </RowLink>
            );
          })}
        </section>
      ) : null}

      <section className="grid items-start gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          {view === "calendar" ? (
            <ReleaseCalendarSection
              comingSoon={comingSoonQ.data}
              scheduleRows={rows}
              isLoading={comingSoonQ.isLoading || scheduleQ.isLoading}
            />
          ) : (
            <div className={cn(card, "space-y-6 p-6")}>
              {scheduleQ.isLoading ? (
                <div className="flex items-center gap-2 text-sm text-pitflix-subtle">
                  <Spinner className="h-5 w-5" /> Loading schedule…
                </div>
              ) : scheduleQ.isError ? (
                <p className="text-sm text-rose-200/90">Could not load next episodes.</p>
              ) : rows.length === 0 ? (
                <p className="text-sm text-pitflix-subtle">
                  No upcoming episodes yet — follow a show or pin a series, and it appears here once TMDB lists its next air date.
                </p>
              ) : (
                months.map((g) => (
                  <div key={g.month} className="space-y-2.5">
                    <h2 className="text-xs font-bold tracking-[0.12em] text-pitflix-subtle">{g.month}</h2>
                    {g.items.map((r) => {
                      const p = airDateParts(r.airDate);
                      const d = daysUntil(r.airDate);
                      const pinned = isPinned(r);
                      return (
                        <div
                          key={rowKey(r)}
                          className={cn(
                            "grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-4 rounded-xl p-3 transition-colors",
                            pinned ? "bg-pitflix-primary/[0.1] ring-1 ring-pitflix-primary/30" : "bg-white/[0.04] hover:bg-white/[0.06]",
                          )}
                        >
                          <div className="rounded-lg bg-[#0f0f12] py-1.5 text-center">
                            <p className="text-[10px] font-bold text-violet-300">{p.dow}</p>
                            <p className="text-[22px] font-bold leading-tight text-white">{p.day}</p>
                          </div>
                          <RowLink row={r} className="min-w-0">
                            <p className="truncate text-[15px] font-bold text-white hover:underline">
                              {r.showTitle}
                              {r.kind === "followed" ? (
                                <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-pitflix-muted">
                                  Followed
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 truncate text-[13px] text-pitflix-muted">
                              <span className="font-semibold text-white/90">
                                S{r.season ?? "?"}E{r.episodeNumber ?? "?"}
                              </span>{" "}
                              · {r.episodeTitle || "Episode"}
                            </p>
                          </RowLink>
                          <div className="flex items-center gap-2.5">
                            <span
                              className={cn(
                                "whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold",
                                d === 0
                                  ? "bg-emerald-500/20 text-emerald-200"
                                  : d <= 7
                                    ? "bg-pitflix-primary/20 text-violet-100"
                                    : "bg-white/[0.07] text-white/75",
                              )}
                            >
                              {d === 0 ? "Today" : `${d} ${d === 1 ? "day" : "days"}`}
                            </span>
                            <PinButton row={r} pinned={pinned} busy={savePins.isPending} onToggle={togglePin} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
              {ordered.length > 0 && pinnedSchedule.length > 0 ? (
                <p className="text-xs text-pitflix-subtle">Pinned shows are highlighted.</p>
              ) : null}
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:col-span-4">
          <div className={cn(card, "space-y-3 p-5")}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-white">Follow a show</h2>
              <div role="tablist" aria-label="Search in" className="flex gap-0.5 rounded-lg bg-[#0f0f12] p-0.5">
                {(
                  [
                    ["tmdb", "TMDB"],
                    ["library", "My library"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={searchMode === m}
                    onClick={() => setSearchMode(m)}
                    className={cn(
                      "min-h-8 rounded-md px-2.5 text-xs font-semibold transition-colors",
                      searchMode === m ? "bg-white/10 text-white" : "text-pitflix-muted hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pitflix-muted" />
              {searchMode === "tmdb" ? (
                <input
                  type="search"
                  aria-label="Search TMDB series"
                  value={externalSearch}
                  onChange={(e) => {
                    setExternalSearch(e.target.value);
                    setExternalPickTmdb(null);
                  }}
                  placeholder="Search any series (e.g. Severance)…"
                  className={searchInputClass}
                />
              ) : (
                <input
                  type="search"
                  aria-label="Search your series"
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  placeholder="Search your series to pin…"
                  className={searchInputClass}
                />
              )}
            </div>
            <p className="text-xs text-pitflix-muted">
              {searchMode === "tmdb"
                ? "Follow any series for its air dates, even if it isn't in your library."
                : "Pin a series you own to keep it at the top of the schedule."}
            </p>

            {searchMode === "tmdb" ? (
              <>
                {debouncedExternal.trim().length > 0 && debouncedExternal.trim().length < 2 ? (
                  <p className="text-[11px] text-pitflix-muted">Type at least 2 characters.</p>
                ) : null}
                {debouncedExternal.trim().length >= 2 && externalHitsQ.isFetching ? (
                  <div className="flex items-center gap-2 text-xs text-pitflix-subtle">
                    <Spinner className="h-4 w-4" /> Searching TMDB…
                  </div>
                ) : null}
                {debouncedExternal.trim().length >= 2 && !externalHitsQ.isFetching && (externalHitsQ.data?.length ?? 0) === 0 ? (
                  <p className="text-xs text-pitflix-subtle">No TMDB TV results for that query.</p>
                ) : null}
                {(externalHitsQ.data?.length ?? 0) > 0 ? (
                  <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl bg-[#0f0f12] p-1.5">
                    {externalHitsQ.data!.map((h) => (
                      <li key={h.tmdbId}>
                        <button
                          type="button"
                          onClick={() => setExternalPickTmdb(h.tmdbId)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5",
                            externalPickTmdb === h.tmdbId ? "bg-pitflix-primary/15 ring-1 ring-pitflix-primary/35" : "",
                          )}
                        >
                          <div className="h-12 w-8 shrink-0 overflow-hidden rounded bg-white/[0.06]">
                            {h.posterUrl ? <img src={h.posterUrl} alt="" className="h-full w-full object-cover" /> : null}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{h.title}</p>
                            <p className="text-[11px] text-pitflix-muted">{h.year ?? "TV series"}</p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {externalPickTmdb != null ? (
                  <div className="rounded-xl bg-[#0f0f12] p-4">
                    {externalScheduleQ.isLoading ? (
                      <div className="flex items-center gap-2 text-sm text-pitflix-subtle">
                        <Spinner className="h-4 w-4" /> Loading schedule…
                      </div>
                    ) : externalScheduleQ.isError ? (
                      <p className="text-sm text-rose-200/90">Could not load schedule.</p>
                    ) : externalScheduleQ.data?.ok ? (
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <p className="font-semibold text-white">{externalScheduleQ.data.showTitle}</p>
                          <p className="flex flex-wrap items-center gap-2 text-sm text-pitflix-subtle">
                            <SeasonEpisodeBadge
                              season={externalScheduleQ.data.season}
                              episodeNumber={externalScheduleQ.data.episodeNumber}
                            />
                            <span>{externalScheduleQ.data.episodeTitle || "Episode"}</span>
                          </p>
                          {externalScheduleQ.data.airDate ? (
                            <AirDateCountdown airDate={externalScheduleQ.data.airDate} layout="segments" size="sm" />
                          ) : (
                            <p className="text-xs text-pitflix-muted">Air date not announced</p>
                          )}
                        </div>
                        {(() => {
                          const hit = externalHitsQ.data?.find((x) => x.tmdbId === externalPickTmdb);
                          if (!hit) return null;
                          const on = followedTmdbIds.has(hit.tmdbId);
                          return (
                            <button
                              type="button"
                              disabled={saveFollowed.isPending || on}
                              onClick={() =>
                                addFollowed({
                                  tmdbId: hit.tmdbId,
                                  title: hit.title,
                                  posterPath: hit.posterUrl ?? undefined,
                                  addedAtUtc: new Date().toISOString(),
                                })
                              }
                              className="min-h-10 w-full rounded-xl bg-pitflix-primary text-sm font-semibold text-white hover:bg-pitflix-light disabled:bg-white/10 disabled:text-pitflix-muted"
                            >
                              {on ? "Following" : "Follow"}
                            </button>
                          );
                        })()}
                      </div>
                    ) : (
                      <p className="text-sm text-pitflix-subtle">
                        {(externalScheduleQ.data as { message?: string })?.message ??
                          "No next episode scheduled in TMDB for this series."}
                      </p>
                    )}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {debouncedLib.trim().length >= 1 && searchQ.isFetching ? (
                  <div className="flex items-center gap-2 text-xs text-pitflix-subtle">
                    <Spinner className="h-4 w-4" /> Searching…
                  </div>
                ) : null}
                {debouncedLib.trim().length >= 1 && !searchQ.isFetching && searchHits.length === 0 ? (
                  <p className="text-xs text-pitflix-subtle">No matches in your library for that query.</p>
                ) : null}
                {searchHits.length > 0 ? (
                  <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl bg-[#0f0f12] p-1.5">
                    {searchHits.map((sh) => (
                      <li key={sh.id} className="flex min-h-10 items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white/5">
                        <span className="min-w-0 truncate font-medium text-white">{sh.title}</span>
                        {pinnedIds.has(sh.id) ? (
                          <span className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-pitflix-muted">Pinned</span>
                        ) : (
                          <button
                            type="button"
                            disabled={savePins.isPending}
                            onClick={() => addPin(sh.id)}
                            className="flex shrink-0 items-center gap-1 rounded-lg bg-pitflix-primary/25 px-2.5 py-1 text-[11px] font-semibold text-violet-100 hover:bg-pitflix-primary/40 disabled:opacity-50"
                          >
                            <Pin className="h-3 w-3" /> Pin
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </div>

          <div className={cn(card, "space-y-1 p-5")}>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[15px] font-bold text-white">Following</h2>
              <span className="text-xs text-pitflix-muted">
                {(followedQ.data?.length ?? 0) === 1 ? "1 show" : `${followedQ.data?.length ?? 0} shows`}
              </span>
            </div>
            {followedQ.isLoading ? (
              <Spinner className="h-5 w-5" />
            ) : (followedQ.data?.length ?? 0) === 0 ? (
              <p className="text-sm text-pitflix-muted">Follow a show from the search above to track its air dates.</p>
            ) : (
              <ul>
                {followedQ.data!.map((f) => (
                  <li key={f.tmdbId} className="flex min-h-12 items-center gap-3">
                    <MediaImage
                      src={toPosterSrc(f.posterPath ?? undefined)}
                      alt=""
                      className="h-10 w-7 shrink-0 overflow-hidden rounded bg-white/[0.06]"
                      imgClassName="h-full w-full object-cover"
                      fallbackText={f.title.slice(0, 1)}
                    />
                    <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white">{f.title}</p>
                    <button
                      type="button"
                      onClick={() => removeFollowed(f.tmdbId)}
                      disabled={saveFollowed.isPending}
                      aria-label={`Unfollow ${f.title}`}
                      title="Unfollow"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-pitflix-muted hover:border-rose-400/50 hover:text-rose-200 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={cn(card, "space-y-1 p-5", (pinsQ.data?.showIds?.length ?? 0) === 0 && "border-dashed")}>
            <h2 className="mb-2 text-[15px] font-bold text-white">Pinned</h2>
            {pinsQ.isLoading ? (
              <Spinner className="h-5 w-5" />
            ) : (pinsQ.data?.showIds?.length ?? 0) === 0 ? (
              <p className="text-[13px] text-pitflix-muted">No pins yet. Use the pin on any episode to keep that show at the top.</p>
            ) : (
              <ul>
                {pinsQ.data!.showIds.map((id) => (
                  <li key={id} className="flex min-h-11 items-center justify-between gap-2">
                    <Link to={`/series/${id}`} className="min-w-0 truncate text-[13px] font-semibold text-white hover:underline">
                      {titleByLibraryId.get(id) ?? `Series (library #${id})`}
                      <LinkIcon className="ml-1 inline h-3 w-3 opacity-60" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => removePin(id)}
                      disabled={savePins.isPending}
                      aria-label="Remove pin"
                      title="Remove pin"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-pitflix-muted hover:border-rose-400/50 hover:text-rose-200 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
