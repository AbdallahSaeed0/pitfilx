import { useQuery } from "@tanstack/react-query";
import { getWatchedTmdbIds, getWatchGuideSkips } from "../../api/history";

/**
 * Curated, ordered "watch before X" guides shown first in Online Streaming's Collections row.
 * Unlike TMDB collections these mix movies, shows and shorts, group them into sections, tag how much
 * each one matters, and include "credits scene" steps placed where the story needs them.
 *
 * The Doomsday guide follows the order, sections and importance tags of marvelwatchlist.com's
 * "Prepare for Doomsday" list (story order). Notes are our own. Every TMDB id was checked against
 * TMDB (title + release date) when added — do the same for any new id.
 */
export type WatchGuideTier = "essential" | "recommended" | "optional" | "unconfirmed";

export type WatchGuideTitle = {
  kind: "title";
  tmdbId: number;
  mediaType: "Movie" | "Series";
  /** For a show listed one season at a time. Watched state is tracked per show, not per season. */
  season?: number;
  tier: WatchGuideTier;
  /** Short film / one-shot rather than a feature. */
  short?: boolean;
  /** Fox-era film (X-Men / Deadpool). */
  fox?: boolean;
  /** Release date override (used for later seasons in release-order view). */
  released?: string;
  note?: string;
};

/** A reminder placed in the order — e.g. "watch Thor's credits scene now". Not tracked. */
export type WatchGuideStep = {
  kind: "step";
  label: string;
  tier: WatchGuideTier;
  /** The title whose poster the step shows. */
  ofTmdbId?: number;
  ofMediaType?: "Movie" | "Series";
  note: string;
};

export type WatchGuideEntry = WatchGuideTitle | WatchGuideStep;

export type WatchGuideSection = { name: string; entries: WatchGuideEntry[] };

export type WatchGuide = {
  id: string;
  name: string;
  tagline: string;
  /** The title the guide builds up to — shown at the end, not counted in progress. */
  target: { tmdbId: number; mediaType: "Movie" | "Series"; title: string; releaseDate: string };
  sections: WatchGuideSection[];
};

const M = (
  tmdbId: number,
  tier: WatchGuideTier,
  extra: Partial<Omit<WatchGuideTitle, "kind" | "tmdbId" | "mediaType" | "tier">> = {},
): WatchGuideTitle => ({ kind: "title", tmdbId, mediaType: "Movie", tier, ...extra });

const T = (
  tmdbId: number,
  tier: WatchGuideTier,
  extra: Partial<Omit<WatchGuideTitle, "kind" | "tmdbId" | "mediaType" | "tier">> = {},
): WatchGuideTitle => ({ kind: "title", tmdbId, mediaType: "Series", tier, ...extra });

const S = (label: string, tier: WatchGuideTier, ofTmdbId: number, note: string, ofMediaType: "Movie" | "Series" = "Movie"): WatchGuideStep => ({
  kind: "step",
  label,
  tier,
  ofTmdbId,
  ofMediaType,
  note,
});

export const WATCH_GUIDES: WatchGuide[] = [
  {
    id: "marvel-doomsday",
    name: "Road to Avengers: Doomsday",
    tagline: "Everything that leads into Avengers: Doomsday — story order, tagged by how much it matters.",
    target: { tmdbId: 1003596, mediaType: "Movie", title: "Avengers: Doomsday", releaseDate: "2026-12-16" },
    sections: [
      {
        name: "Legacy: Before 1950",
        entries: [
          M(1771, "essential", { note: "Stop before the credits — that scene comes later, right before The Avengers." }),
          M(211387, "optional", { short: true }),
          T(61550, "optional", { season: 1 }),
          T(61550, "optional", { season: 2, released: "2016-01-19" }),
        ],
      },
      {
        name: "Legacy: 1990s",
        entries: [
          M(299537, "recommended", { note: "Stop before the post-credits scene — it belongs right before Endgame." }),
        ],
      },
      {
        name: "Legacy: The Fox X-Men Saga",
        entries: [
          M(49538, "recommended", { fox: true }),
          M(2080, "unconfirmed", { fox: true, note: "Optional — Logan is the Wolverine film that matters." }),
          M(36657, "essential", { fox: true, note: "This X-Men cast returns in Doomsday." }),
          M(36658, "essential", { fox: true }),
          M(36668, "recommended", { fox: true }),
          M(76170, "optional", { fox: true }),
          M(127585, "recommended", { fox: true }),
          M(246655, "optional", { fox: true }),
          M(320288, "optional", { fox: true }),
        ],
      },
      {
        name: "Phase 1 — The Avengers Initiative",
        entries: [
          M(1726, "recommended", { note: "Watch the credits." }),
          M(10138, "optional", { note: "Stop before the credits — that scene goes right before Thor." }),
          M(1724, "optional"),
          S("Iron Man 2 — post-credits scene", "optional", 10138, "Watch it now."),
          M(10195, "recommended", { note: "Stop before the credits — that scene goes right before The Avengers." }),
          S("Captain America: The First Avenger — credits scene", "essential", 1771, "Watch it now."),
          S("Thor — post-credits scene", "recommended", 10195, "Watch it now."),
          M(24428, "essential", { note: "Watch all the credits." }),
        ],
      },
      {
        name: "Phase 2 — Hydra & the Infinity Stones",
        entries: [
          M(68721, "optional"),
          M(76338, "recommended"),
          M(100402, "recommended"),
          M(118340, "recommended"),
          M(283995, "recommended", { note: "Five credits scenes — watch them all." }),
        ],
      },
      {
        name: "Phase 3A — Street-level heroes",
        entries: [M(99861, "recommended", { note: "Watch the mid-credits scene." }), M(102899, "recommended")],
      },
      {
        name: "Phase 3B — Civil War & fallout",
        entries: [
          M(271110, "recommended"),
          M(413279, "optional", { short: true }),
          M(441829, "optional", { short: true }),
          M(497698, "recommended", { note: "Stop before the post-credits scene — it goes right before Hawkeye." }),
          M(284054, "recommended"),
          M(315635, "recommended"),
          M(284052, "recommended"),
          M(293660, "optional", { fox: true, note: "Watch before Deadpool & Wolverine." }),
        ],
      },
      {
        name: "Legacy: Future (2029)",
        entries: [
          M(263115, "optional", { fox: true, note: "Watch before Deadpool & Wolverine for the full effect." }),
          M(383498, "recommended", { fox: true, note: "Watch before Deadpool & Wolverine." }),
        ],
      },
      {
        name: "Phase 3C — Ragnarok & the Infinity War",
        entries: [
          M(284053, "recommended", {
            note: "Stop before the mid-credits scene (it comes right before Infinity War); the very last scene belongs here.",
          }),
          M(505945, "optional", { short: true }),
          M(363088, "recommended", { note: "Stop before the credits — they go right after Infinity War." }),
          S("Thor: Ragnarok — mid-credits scene", "recommended", 284053, "Watch it now."),
          M(299536, "essential", { note: "Watch the main credits, then stop before the post-credits scene." }),
          S("Ant-Man and the Wasp — credits scenes", "recommended", 363088, "Watch them right after Infinity War."),
          S("Avengers: Infinity War — post-credits scene", "essential", 299536, "Watch it now."),
          S("Captain Marvel — post-credits scene", "recommended", 299537, "Watch it now — it leads straight into Endgame."),
        ],
      },
      {
        name: "Phase 4 — New beginnings",
        entries: [
          M(299534, "essential", { note: "About three hours." }),
          S(
            "Avengers: Endgame Encore",
            "essential",
            299534,
            "The 2026 cinema re-release — same story. Its new scenes lead into Doomsday and are listed near the end.",
          ),
          T(85271, "recommended", { note: "Stay for episode 9's mid-credits scene." }),
          T(88396, "recommended"),
          T(84958, "essential", { season: 1 }),
          M(758025, "recommended", { short: true, note: "Cut footage from Far From Home — watch it with the film." }),
          M(429617, "recommended"),
        ],
      },
      {
        name: "Phase 4 — Multiverse opens",
        entries: [
          S("Black Widow — post-credits scene", "recommended", 497698, "Watch it now — it sets up Hawkeye."),
          T(88329, "optional"),
          M(566525, "essential"),
          M(634649, "essential", { note: "Best after the earlier Spider-Man films." }),
          M(453395, "essential"),
          T(92782, "optional"),
          M(616037, "essential"),
          M(505642, "essential"),
          M(640146, "recommended"),
          M(609681, "recommended"),
        ],
      },
      {
        name: "Phase 5 — The Multiverse War",
        entries: [
          T(84958, "essential", { season: 2, released: "2023-10-05" }),
          M(533535, "essential", { note: "Watch Logan first for the full impact." }),
          T(138501, "optional"),
          M(822119, "essential"),
          M(986056, "essential", { note: "Watch the main credits, then stop — the post-credits scene goes right before Doomsday." }),
        ],
      },
      {
        name: "Phase 6 — Doomsday",
        entries: [
          M(969681, "optional"),
          T(213375, "recommended", { note: "Watch WandaVision and Agatha All Along first." }),
          M(617126, "essential"),
          S("Avengers: Endgame Encore — new scenes", "essential", 299534, "The new footage shown with the Encore in cinemas."),
          S("Thunderbolts* — post-credits scene", "essential", 986056, "Watch it last, right before Doomsday."),
        ],
      },
    ],
  },
];

export function getWatchGuide(id: string | undefined): WatchGuide | undefined {
  return WATCH_GUIDES.find((g) => g.id === id);
}

export function guideTitles(guide: WatchGuide): WatchGuideTitle[] {
  return guide.sections.flatMap((s) => s.entries.filter((e): e is WatchGuideTitle => e.kind === "title"));
}

/** Every distinct movie/show a guide needs artwork for (titles, step posters, the target). */
export function guidePosterRefs(guide: WatchGuide): { tmdbId: number; mediaType: "Movie" | "Series" }[] {
  const seen = new Set<string>();
  const out: { tmdbId: number; mediaType: "Movie" | "Series" }[] = [];
  const add = (tmdbId: number, mediaType: "Movie" | "Series") => {
    const k = `${mediaType}:${tmdbId}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ tmdbId, mediaType });
  };
  for (const s of guide.sections)
    for (const e of s.entries) {
      if (e.kind === "title") add(e.tmdbId, e.mediaType);
      else if (e.ofTmdbId) add(e.ofTmdbId, e.ofMediaType ?? "Movie");
    }
  add(guide.target.tmdbId, guide.target.mediaType);
  return out;
}

/** Stable key for a title entry — what skips are stored by (season 0 = the whole title). */
export const guideTitleKey = (t: Pick<WatchGuideTitle, "mediaType" | "tmdbId" | "season">) =>
  `${t.mediaType}:${t.tmdbId}:${t.season ?? 0}`;

export const watchGuideSkipsQueryKey = (guideId: string) => ["watch-guide-skips", guideId] as const;

/**
 * Watched state for every title in a guide, from the same lists the rest of streaming uses.
 * Skipped titles are left out of every count (total, watched, remaining, essential left).
 */
export function useWatchGuideProgress(guide: WatchGuide | undefined) {
  const skipsQ = useQuery({
    queryKey: watchGuideSkipsQueryKey(guide?.id ?? ""),
    queryFn: () => getWatchGuideSkips(guide!.id),
    enabled: !!guide,
    staleTime: 5 * 60_000,
  });
  const skipped = new Set(skipsQ.data ?? []);
  const isSkipped = (t: Pick<WatchGuideTitle, "mediaType" | "tmdbId" | "season">) => skipped.has(guideTitleKey(t));
  const movies = useQuery({
    queryKey: ["watched-tmdb-ids", "Movie"],
    queryFn: () => getWatchedTmdbIds("Movie"),
    staleTime: 5 * 60_000,
    enabled: !!guide,
  });
  const series = useQuery({
    queryKey: ["watched-tmdb-ids", "Series"],
    queryFn: () => getWatchedTmdbIds("Series"),
    staleTime: 5 * 60_000,
    enabled: !!guide,
  });
  const movieSet = new Set(movies.data ?? []);
  const seriesSet = new Set(series.data ?? []);
  const isWatched = (item: { tmdbId: number; mediaType: "Movie" | "Series" }) =>
    item.mediaType === "Series" ? seriesSet.has(item.tmdbId) : movieSet.has(item.tmdbId);
  const titles = guide ? guideTitles(guide).filter((t) => !isSkipped(t)) : [];
  const total = titles.length;
  const watched = titles.filter(isWatched).length;
  const essentialLeft = titles.filter((t) => t.tier === "essential" && !isWatched(t)).length;
  return {
    isWatched,
    isSkipped,
    skippedCount: skipped.size,
    /** Titles that count (not skipped). */
    countedTitles: titles,
    watched,
    total,
    remaining: total - watched,
    essentialLeft,
    percent: total > 0 ? Math.round((watched / total) * 100) : 0,
    loaded: movies.isSuccess && series.isSuccess,
  };
}
