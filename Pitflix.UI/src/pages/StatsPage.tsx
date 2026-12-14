import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Flame, MonitorPlay, RotateCcw, Star } from "lucide-react";
import { getWatchStats, type WatchStats } from "../api/watchStats";
import { MediaImage } from "../components/ui/MediaImage";
import { Skeleton } from "../components/ui/Skeleton";
import type { MediaCard } from "../types/media";
import { toPosterSrc } from "../utils/posterSrc";
import { cn } from "../utils/cn";

type Tab = "movies" | "series";

const MOVIE = "#a78bfa";
const SERIES = "#38bdf8";

const hours = (minutes: number | undefined, digits = 0) => {
  const h = (minutes ?? 0) / 60;
  return h.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits && h < 1000 ? digits : 0 });
};

export function StatsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("movies");
  const { data, isLoading } = useQuery({ queryKey: ["watch-stats"], queryFn: getWatchStats });

  if (isLoading || !data)
    return (
      <div className="w-full space-y-5 pb-12" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-10 w-72 rounded-lg" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-72 rounded-2xl lg:col-span-5" />
          <div className="grid grid-cols-2 gap-4 lg:col-span-7">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-full min-h-28 rounded-2xl" />
            ))}
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-72 rounded-2xl lg:col-span-7" />
          <Skeleton className="h-72 rounded-2xl lg:col-span-5" />
        </div>
      </div>
    );

  const totalHours = (data.totalWatchTimeMinutes ?? 0) / 60;
  const mp = data.movieVsSeries.moviePercent;
  const sp = data.movieVsSeries.seriesPercent;
  const days = Math.round(totalHours / 24);

  return (
    <div className="w-full space-y-5 pb-14">
      <header className="space-y-1.5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="-ml-1 flex min-h-8 items-center gap-1.5 px-1 text-sm font-semibold text-pitflix-muted transition-colors hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <h1 className="text-4xl font-bold tracking-tight text-white">Statistics</h1>
        <p className="text-sm text-pitflix-muted">From your watch history and TMDB metadata.</p>
      </header>

      {/* Hero: total time + split, beside four headline numbers. */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-5 rounded-2xl border border-white/[0.07] bg-[radial-gradient(120%_140%_at_0%_0%,rgba(139,92,246,0.28)_0%,rgba(20,20,24,1)_58%)] p-7 lg:col-span-5">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-300">Total watch time</p>
          <div className="flex items-baseline gap-2.5">
            <p className="text-7xl font-bold leading-none tracking-tight text-white">{Math.round(totalHours).toLocaleString()}</p>
            <p className="text-xl font-semibold text-pitflix-muted">hours</p>
          </div>
          <p className="text-sm text-white/75">
            {days > 0 ? (
              <>
                That&apos;s about <strong className="text-white">{days.toLocaleString()} days</strong> of screen time —{" "}
              </>
            ) : null}
            time played plus runtime of logged watches.
          </p>
          <div className="space-y-2">
            <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.08]">
              <div style={{ width: `${mp}%`, background: MOVIE }} />
              <div style={{ width: `${sp}%`, background: SERIES }} />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-[13px] text-white/75">
              <span>
                <span style={{ color: MOVIE }}>●</span> Movies {mp.toFixed(0)}% · {hours(data.movieWatchTimeMinutes)}h
              </span>
              <span>
                <span style={{ color: SERIES }}>●</span> Series {sp.toFixed(0)}% · {hours(data.seriesWatchTimeMinutes)}h
              </span>
            </div>
            {data.topLanguage ? (
              <p className="text-xs text-pitflix-subtle">
                Mostly in <span className="text-white/80">{data.topLanguage}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
          <HeadlineCard
            icon={<Flame className="h-6 w-6" />}
            tint="bg-orange-400/15 text-orange-400"
            value={`${data.watchStreak} ${data.watchStreak === 1 ? "day" : "days"}`}
            label={
              data.longestStreakEver && data.longestStreakEver > data.watchStreak
                ? `Current streak · best ever ${data.longestStreakEver} days`
                : "Current streak · consecutive days with activity"
            }
          />
          <HeadlineCard
            icon={<MonitorPlay className="h-6 w-6" />}
            tint="bg-sky-400/15 text-sky-400"
            value={`${data.currentlyWatchingCount ?? 0} ${(data.currentlyWatchingCount ?? 0) === 1 ? "show" : "shows"}`}
            label="Currently watching, with a next episode ready"
          />
          <HeadlineCard
            icon={<RotateCcw className="h-6 w-6" />}
            tint="bg-violet-400/15 text-violet-300"
            value={String(data.rewatchSessionsApprox ?? 0)}
            label="Rewatch sessions (estimated)"
          />
          <HeadlineCard
            icon={<Star className="h-6 w-6" />}
            tint="bg-yellow-400/12 text-yellow-400"
            value={data.averageMovieRating.toFixed(1)}
            label="Average TMDB rating of movies you finished"
          />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-12">
        <Last7DaysCard days={data.last7Days ?? []} />
        <WatchingHabitsCard daypart={data.watchByDaypart} byDayOfWeek={data.watchByDayOfWeek ?? []} />
      </section>

      <section className="space-y-5 rounded-2xl border border-white/[0.07] bg-[#141418] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold tracking-tight text-white">Deep dive</h2>
          <div role="tablist" aria-label="Media type" className="flex gap-1 rounded-xl border border-white/[0.07] bg-[#0f0f12] p-1">
            {(["movies", "series"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "min-h-10 rounded-lg px-5 text-sm font-semibold capitalize transition-colors",
                  tab === t ? "bg-pitflix-primary text-white" : "text-pitflix-muted hover:text-white",
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        {tab === "movies" ? <MoviesTab data={data} navigate={navigate} /> : <SeriesTab data={data} navigate={navigate} />}
      </section>
    </div>
  );
}

function HeadlineCard({ icon, tint, value, label }: { icon: ReactNode; tint: string; value: string; label: string }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-[#141418] p-5">
      <div className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-xl", tint)}>{icon}</div>
      <div className="min-w-0">
        <p className="text-3xl font-bold tracking-tight text-white">{value}</p>
        <p className="mt-0.5 text-xs text-pitflix-muted">{label}</p>
      </div>
    </div>
  );
}

function MiniStat({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.04] p-4">
      <p className="text-2xl font-bold tracking-tight text-white">{value}</p>
      <p className="text-xs text-pitflix-muted">{label}</p>
      {sub ? <p className="mt-0.5 truncate text-[11px] text-pitflix-subtle" title={sub}>{sub}</p> : null}
    </div>
  );
}

function MoviesTab({ data, navigate }: { data: WatchStats; navigate: (path: string) => void }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat value={`${hours(data.movieWatchTimeMinutes, 1)}h`} label="Watching movies" />
        <MiniStat value={data.totalMoviesWatched.toLocaleString()} label="Movies completed" />
        <MiniStat value={`${hours(data.movieWatchTimeMinutesWeek, 1)}h`} label="This week" />
        <MiniStat value={`${hours(data.movieWatchTimeMinutesMonth, 1)}h`} label="This month" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <GenreBars genres={data.topMovieGenres ?? []} color={MOVIE} />
        <DecadeColumns decades={data.decadeTopMovies ?? []} color={SERIES} />
        <RecentList items={data.recentlyCompletedMovies ?? []} navigate={navigate} toPath={(id) => `/movie/${id}`} />
      </div>
    </div>
  );
}

function SeriesTab({ data, navigate }: { data: WatchStats; navigate: (path: string) => void }) {
  const networks = data.networkCounts ?? [];
  const maxNetwork = Math.max(1, ...networks.map((n) => n.count));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat value={`${hours(data.seriesWatchTimeMinutes, 1)}h`} label="Watching series" />
        <MiniStat
          value={data.totalEpisodesWatched.toLocaleString()}
          label="Episodes completed"
          sub={`${data.totalSeriesCompleted} series fully done`}
        />
        <MiniStat value={String(data.episodesCompletedThisWeek ?? 0)} label="Episodes this week" />
        <MiniStat value={`${(data.seriesCompletionPercent ?? 0).toFixed(0)}%`} label="Series completion" />
        <MiniStat value={`${hours(data.seriesWatchTimeMinutesWeek, 1)}h`} label="This week" />
        <MiniStat value={`${hours(data.seriesWatchTimeMinutesMonth, 1)}h`} label="This month" />
        <MiniStat value={String(data.showsWatchingLibrary ?? 0)} label="Series watching" />
        <MiniStat
          value={String(data.longestMarathonEpisodes ?? 0)}
          label="Longest marathon (episodes in a day)"
          sub={data.longestMarathonShowTitle ?? undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <GenreBars genres={data.topSeriesGenres ?? []} color={SERIES} />
        <DecadeColumns decades={data.decadeTopSeries ?? []} color={MOVIE} />
        <RecentList items={data.recentlyCompletedSeries ?? []} navigate={navigate} toPath={(id) => `/series/${id}`} />
      </div>

      <BingeSessions sessions={data.bingeSessions ?? []} />

      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-white">By network</h3>
          <p className="text-xs text-pitflix-muted">Completed or in-progress series, by network (TMDB)</p>
        </div>
        {networks.length === 0 ? (
          <p className="text-sm text-pitflix-muted">Network data fills in gradually from TMDB as you revisit this page.</p>
        ) : (
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {networks.map((n) => (
              <Bar key={n.network} label={n.network} value={`${n.count}`} ratio={n.count / maxNetwork} color={SERIES} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Bar({ label, value, ratio, color }: { label: string; value: string; ratio: number; color: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="truncate text-white">{label}</span>
        <span className="shrink-0 text-pitflix-muted">{value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, ratio * 100)}%`, background: color }} />
      </div>
    </div>
  );
}

function GenreBars({ genres, color }: { genres: { genre: string; count: number }[]; color: string }) {
  const max = Math.max(1, genres[0]?.count ?? 1);
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-bold text-white">Top genres</h3>
      {genres.length === 0 ? (
        <p className="text-sm text-pitflix-muted">Complete a few titles with genres to see this fill in.</p>
      ) : (
        genres.slice(0, 6).map((g) => (
          <Bar key={g.genre} label={g.genre} value={`${g.count}`} ratio={g.count / max} color={color} />
        ))
      )}
    </div>
  );
}

/** Oldest decade first, as columns. Labels shortened ("2010s" → "10s") so 6+ fit. */
function DecadeColumns({ decades, color }: { decades: { decade: string; count: number }[]; color: string }) {
  const sorted = [...decades].sort((a, b) => a.decade.localeCompare(b.decade));
  const max = Math.max(1, ...sorted.map((d) => d.count));
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-bold text-white">By decade</h3>
      {sorted.length === 0 ? (
        <p className="text-sm text-pitflix-muted">Complete a few dated titles to see decade spread.</p>
      ) : (
        <div className="flex h-44 items-end gap-2">
          {sorted.map((d) => (
            <div key={d.decade} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${d.decade}: ${d.count}`}>
              <span className="text-[11px] font-bold text-white">{d.count}</span>
              <div
                className="w-full rounded-md"
                style={{ height: `${Math.max(3, (d.count / max) * 120)}px`, background: color }}
              />
              <span className="text-[11px] text-pitflix-muted">{d.decade.length === 5 ? d.decade.slice(2) : d.decade}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RecentList({
  items,
  navigate,
  toPath,
}: {
  items: MediaCard[];
  navigate: (path: string) => void;
  toPath: (id: number | string) => string;
}) {
  return (
    <div className="space-y-1">
      <h3 className="mb-2 text-sm font-bold text-white">Recently completed</h3>
      {items.length === 0 ? (
        <p className="text-sm text-pitflix-muted">Nothing finished recently — keep watching!</p>
      ) : (
        items.slice(0, 5).map((item) => (
          <button
            key={`${item.id}-recent`}
            type="button"
            onClick={() => navigate(toPath(item.id))}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-1 py-1 text-left transition-colors hover:bg-white/[0.04]"
          >
            <MediaImage
              src={toPosterSrc(item.selectedPosterPath || item.posterLocalPath || item.posterRemoteUrl)}
              alt=""
              className="h-11 w-[30px] shrink-0 rounded-md bg-white/[0.06]"
              imgClassName="h-full w-full object-cover"
              fallbackText={item.title.slice(0, 2)}
            />
            <span className="truncate text-[13px] font-semibold text-white">{item.title}</span>
          </button>
        ))
      )}
    </div>
  );
}

function Last7DaysCard({ days }: { days: { date: string; count: number; titles: string[] }[] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const todayStr = new Date().toISOString().slice(0, 10);
  const finished = days.flatMap((d) =>
    d.titles.map((t) => ({
      key: `${d.date}-${t}`,
      day: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" }),
      title: t,
    })),
  );
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-[#141418] p-6 lg:col-span-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold tracking-tight text-white">Last 7 days</h2>
        <p className="text-xs text-pitflix-muted">Movies and episodes finished</p>
      </div>
      {days.length === 0 ? (
        <p className="text-sm text-pitflix-muted">No activity yet this week.</p>
      ) : (
        <div className="grid h-48 grid-cols-7 items-end gap-2.5">
          {days.map((d) => {
            const isToday = d.date === todayStr;
            const label = new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
            return (
              <div
                key={d.date}
                className="flex h-full flex-col items-center justify-end gap-2"
                title={d.titles.length > 0 ? d.titles.join(", ") : "Nothing finished"}
              >
                <span className="text-[13px] font-bold text-white">{d.count > 0 ? d.count : ""}</span>
                <div
                  className="w-full rounded-lg"
                  style={{
                    height: d.count > 0 ? `${Math.max(16, (d.count / max) * 120)}px` : "6px",
                    background: d.count > 0 ? "linear-gradient(180deg,#a78bfa,#7c3aed)" : "rgba(255,255,255,0.08)",
                  }}
                />
                <span
                  className={cn(
                    "text-[11px] font-bold uppercase tracking-[0.08em]",
                    isToday ? "text-violet-300" : "text-pitflix-muted",
                  )}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {finished.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {finished.slice(0, 8).map((f) => (
            <span key={f.key} className="max-w-full truncate rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-xs text-white/75">
              {f.day} · {f.title}
            </span>
          ))}
          {finished.length > 8 ? (
            <span className="rounded-lg px-2.5 py-1.5 text-xs text-pitflix-subtle">+{finished.length - 8} more</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function WatchingHabitsCard({
  daypart,
  byDayOfWeek,
}: {
  daypart?: { morning: number; afternoon: number; evening: number; night: number };
  byDayOfWeek: { day: string; count: number }[];
}) {
  const parts = [
    { label: "Morning", value: daypart?.morning ?? 0 },
    { label: "Afternoon", value: daypart?.afternoon ?? 0 },
    { label: "Evening", value: daypart?.evening ?? 0 },
    { label: "Night", value: daypart?.night ?? 0 },
  ];
  const partTotal = parts.reduce((s, p) => s + p.value, 0);
  const maxDay = Math.max(1, ...byDayOfWeek.map((d) => d.count));
  const topDay = byDayOfWeek.reduce<{ day: string; count: number } | null>((b, d) => (!b || d.count > b.count ? d : b), null);
  const topPart = parts.reduce((b, p) => (p.value > b.value ? p : b), parts[0]!);
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-[#141418] p-6 lg:col-span-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold tracking-tight text-white">When you watch</h2>
        <p className="text-xs text-pitflix-muted">From session start times</p>
      </div>
      {byDayOfWeek.length === 0 && partTotal === 0 ? (
        <p className="text-sm text-pitflix-muted">Not enough session history yet to see a pattern.</p>
      ) : (
        <>
          <div className="space-y-2">
            {byDayOfWeek.map((d) => (
              <div key={d.day} className="grid grid-cols-[40px_minmax(0,1fr)_40px] items-center gap-2.5">
                <span className="text-xs font-semibold text-pitflix-muted">{d.day}</span>
                <div className="h-3.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${(d.count / maxDay) * 100}%`, background: d === topDay ? "#a78bfa" : "#5b4a8f" }}
                  />
                </div>
                <span className="text-right text-xs font-bold text-white">{d.count}</span>
              </div>
            ))}
          </div>
          {partTotal > 0 ? (
            <div className="grid grid-cols-4 gap-2 border-t border-white/[0.06] pt-4">
              {parts.map((p) => (
                <div key={p.label} className="rounded-lg bg-white/[0.04] px-2 py-2 text-center">
                  <p className="text-sm font-bold text-white">{Math.round((p.value / partTotal) * 100)}%</p>
                  <p className="text-[11px] text-pitflix-muted">{p.label}</p>
                </div>
              ))}
            </div>
          ) : null}
          {topDay && topDay.count > 0 ? (
            <p className="text-[13px] text-white/75">
              {topDay.day} is your big day — {topDay.count.toLocaleString()} sessions
              {partTotal > 0 ? `, mostly in the ${topPart.label.toLowerCase()}` : ""}.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function BingeSessions({
  sessions,
}: {
  sessions: { showTitle: string; date: string; episodeCount: number; totalMinutes: number }[];
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-white">Binge sessions</h3>
        <p className="text-xs text-pitflix-muted">3+ episodes of one show in a day</p>
      </div>
      {sessions.length === 0 ? (
        <p className="text-sm text-pitflix-muted">
          No binge sessions yet — watch 3 or more episodes of a show on the same day to see it here.
        </p>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {sessions.map((s, i) => {
            const date = new Date(`${s.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
            const time = s.totalMinutes >= 60 ? `${(s.totalMinutes / 60).toFixed(1)}h` : `${s.totalMinutes}m`;
            return (
              <div key={`${s.showTitle}-${s.date}-${i}`} className="flex items-center gap-3 rounded-xl bg-white/[0.04] p-3">
                <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-sky-400/15 text-sky-300">
                  <span className="text-base font-bold leading-none">{s.episodeCount}</span>
                  <span className="text-[9px] font-bold">EPS</span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-white">{s.showTitle}</p>
                  <p className="text-xs text-pitflix-muted">
                    {date} · {time}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
