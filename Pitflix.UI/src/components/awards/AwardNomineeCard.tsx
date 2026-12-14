import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Check, Clapperboard, Eye, Info, Loader2, Play, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { TrailerCard } from "../../api/homeDiscover";
import { browseTrailers } from "../../api/homeDiscover";
import { getPosters } from "../../api/images";
import { addListItem, getLists } from "../../api/lists";
import { getStreamImdbId } from "../../api/stream";
import { getTrailersForTmdbTitle } from "../../api/trailers";
import type { AwardNominee } from "../../api/awards";
import { TvEpisodePickModal } from "../../features/streaming/TvEpisodePickModal";
import { streamMovieEmbedUrl, streamTvEmbedUrl } from "../../features/streaming/streamEmbedUrls";
import type { LibraryTmdbIndex } from "../../hooks/useLibraryTmdbIndex";
import { TrailerModal } from "../trailers/TrailerModal";
import { MediaImage } from "../ui/MediaImage";
import { cn } from "../../utils/cn";
import {
  nomineeMediaKind,
  nomineeMediaTypeLabel,
} from "../../utils/awardNomineeMedia";
import type { StreamingDetailsLocationState } from "../../pages/StreamingDetailsPage";
import { resolveTmdbIdFromTitleYear } from "../../utils/awardNomineeResolve";
import { toPosterSrc } from "../../utils/posterSrc";
import { nomineeFilm, splitNomineeTitle, type NomineeParts } from "../../utils/awardStats";
import { youtubeKeyFromWatchOrEmbedUrl } from "../../utils/youtubeUrl";

export type AwardNomineeCardProps = {
  nominee: AwardNominee;
  listIndex: number;
  ceremonyYear: number;
  libraryIndex?: LibraryTmdbIndex | null;
  /** Film / credit split worked out from the whole ceremony (see `filmResolver`). */
  parts?: NomineeParts;
};

function formatMediaType(raw: string) {
  if (!raw) return "";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function isPlaceholderPoster(url: string | null | undefined) {
  return (
    !url ||
    url.includes("/api/awards/placeholder/poster") ||
    url.includes("awards/placeholder/poster")
  );
}

async function fetchImdbWithMediaFallback(tmdbId: number, primary: "Movie" | "Series") {
  const a = await getStreamImdbId(tmdbId, primary);
  if (a.imdbId) return { imdbId: a.imdbId, media: primary };
  const alt = primary === "Movie" ? "Series" : "Movie";
  const b = await getStreamImdbId(tmdbId, alt);
  if (b.imdbId) return { imdbId: b.imdbId, media: alt };
  return { imdbId: null as string | null, media: primary };
}

function useNomineePosterSrc(nominee: AwardNominee, effectiveTmdbId: number | null) {
  const label = nomineeMediaTypeLabel(nominee.mediaType);
  const rawUrl = nominee.posterUrl;
  const tid = effectiveTmdbId && effectiveTmdbId > 0 ? effectiveTmdbId : 0;

  const q = useQuery({
    queryKey: ["award-nominee-poster", tid, label],
    queryFn: async () => {
      const rows = await getPosters(tid, label);
      const r0 = (rows as { filePath?: string; file_path?: string }[])[0];
      const fp = r0?.filePath ?? r0?.file_path;
      if (!fp) return null;
      return toPosterSrc(`https://image.tmdb.org/t/p/w342${fp.startsWith("/") ? fp : `/${fp}`}`);
    },
    enabled: tid > 0,
    staleTime: 7 * 86_400_000,
  });

  return useMemo(() => {
    if (tid > 0 && q.data) return q.data;
    const cached = toPosterSrc(rawUrl ?? undefined);
    if (cached && rawUrl && !isPlaceholderPoster(rawUrl)) return cached;
    return cached;
  }, [tid, q.data, rawUrl]);
}

export function AwardNomineeCard({
  nominee,
  listIndex,
  ceremonyYear,
  libraryIndex,
  parts,
}: AwardNomineeCardProps) {
  const { title, mediaType, tmdbId: rawTmdbId, winner } = nominee;
  /** "Person — Film" entries are looked up (TMDB, trailers, streams, lists) by the film. */
  const lookupTitle = parts?.film ?? nomineeFilm(nominee);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const kind = nomineeMediaKind(mediaType);
  const mtLabel = nomineeMediaTypeLabel(mediaType);

  const resolveQ = useQuery({
    queryKey: ["award-resolve-tmdb", lookupTitle, ceremonyYear, mtLabel],
    queryFn: () => resolveTmdbIdFromTitleYear(lookupTitle, ceremonyYear, mtLabel),
    enabled: !rawTmdbId && lookupTitle.trim().length >= 2,
    staleTime: 86_400_000,
    gcTime: 604_800_000,
  });

  const effectiveTmdbId = rawTmdbId ?? resolveQ.data ?? null;
  const posterSrc = useNomineePosterSrc(nominee, effectiveTmdbId);

  const [toast, setToast] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [tvPick, setTvPick] = useState<{ imdbId: string } | null>(null);
  const [trailerCard, setTrailerCard] = useState<TrailerCard | null>(null);

  const listsQ = useQuery({ queryKey: ["lists"], queryFn: getLists, staleTime: 60_000 });
  const watchlist = listsQ.data?.find((l) => l.isDefault) ?? listsQ.data?.[0];

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  };

  const trailerMut = useMutation({
    mutationFn: async () => {
      let tid = effectiveTmdbId;
      if (!tid) tid = await resolveTmdbIdFromTitleYear(lookupTitle, ceremonyYear, mtLabel);
      if (!tid) throw new Error("no-tmdb");
      const filter = kind === "tv" ? "tv" : "movie";
      const data = await getTrailersForTmdbTitle(tid, filter);
      const url = data.primary?.youtubeUrl ?? null;
      if (youtubeKeyFromWatchOrEmbedUrl(url)) {
        return {
          mode: "persisted" as const,
          tid,
          url: url!,
          trailerTitle: data.primary?.title?.trim() || "Trailer",
        };
      }
      const browse = await browseTrailers("trending", kind === "tv" ? "tv" : "movie", lookupTitle);
      const hit = browse.find((x) => x.tmdbId === tid) ?? browse.find((x) => x.youtubeKey) ?? browse[0];
      if (hit?.youtubeKey) return { mode: "browse" as const, card: hit };
      throw new Error("no-trailer");
    },
    onSuccess: (res) => {
      if (res.mode === "browse") {
        setTrailerCard(res.card);
        return;
      }
      const key = youtubeKeyFromWatchOrEmbedUrl(res.url);
      if (!key) {
        showToast("No trailer found for this title.");
        return;
      }
      setTrailerCard({
        tmdbId: res.tid,
        mediaType: kind === "tv" ? "tv" : "movie",
        title: lookupTitle,
        posterUrl: nominee.posterUrl,
        backdropUrl: nominee.backdropUrl ?? undefined,
        youtubeKey: key,
        trailerTitle: res.trailerTitle,
      });
    },
    onError: () => showToast("Could not load a trailer for this title."),
  });

  const streamMut = useMutation({
    mutationFn: async () => {
      let tid = effectiveTmdbId;
      if (!tid) tid = await resolveTmdbIdFromTitleYear(lookupTitle, ceremonyYear, mtLabel);
      if (!tid) throw new Error("no-tmdb");
      return fetchImdbWithMediaFallback(tid, mtLabel);
    },
    onSuccess: ({ imdbId, media }) => {
      if (imdbId && media === "Movie") {
        navigate("/stream-player", {
          state: { streamUrl: streamMovieEmbedUrl(imdbId), title: lookupTitle },
        });
        return;
      }
      if (imdbId && media === "Series") {
        setTvPick({ imdbId });
        return;
      }
      navigate("/online-stream", {
        state: {
          seedQuery: ceremonyYear ? `${lookupTitle} ${ceremonyYear}` : lookupTitle,
          seedKind: mtLabel === "Movie" ? "Movie" : "Series",
        },
      });
    },
    onError: () =>
      navigate("/online-stream", {
        state: {
          seedQuery: ceremonyYear ? `${lookupTitle} ${ceremonyYear}` : lookupTitle,
          seedKind: mtLabel === "Movie" ? "Movie" : "Series",
        },
      }),
  });

  const listMut = useMutation({
    mutationFn: async () => {
      if (!watchlist) throw new Error("No list");
      let tid = effectiveTmdbId;
      if (!tid) tid = await resolveTmdbIdFromTitleYear(lookupTitle, ceremonyYear, mtLabel);
      if (!tid) throw new Error("no-tmdb");
      // Fetch imdbId to enable streaming from My List later
      let storedImdbId: string | null = null;
      try {
        const r = await getStreamImdbId(tid, mtLabel);
        storedImdbId = r.imdbId ?? null;
        if (!storedImdbId) {
          const alt = mtLabel === "Movie" ? "Series" : "Movie";
          const r2 = await getStreamImdbId(tid, alt);
          storedImdbId = r2.imdbId ?? null;
        }
      } catch { /* non-fatal */ }
      return addListItem(watchlist.id, {
        tmdbId: tid,
        mediaType: mtLabel,
        title: lookupTitle,
        posterRemoteUrl: nominee.posterUrl ?? undefined,
        imdbId: storedImdbId ?? undefined,
      });
    },
    onSuccess: () => {
      setSaved(true);
      showToast(`Added to ${watchlist?.name ?? "list"}.`);
      void qc.invalidateQueries({ queryKey: ["lists"] });
    },
    onError: () => showToast("Could not add to list."),
  });

  // Resolve where "Details" should navigate:
  // - Library match → internal library route
  // - TMDB match, not in library → stream-details page
  // - No TMDB id → nothing (button hidden)
  const detailTarget = useMemo(() => {
    const tid = effectiveTmdbId;
    if (!tid) return null;
    if (kind === "movie") {
      const libId = libraryIndex?.movieByTmdb.get(tid);
      if (libId != null) return { kind: "library" as const, href: `/movie/${libId}` };
      return { kind: "stream" as const, tmdbId: tid, mediaType: "Movie" as const };
    }
    const libId = libraryIndex?.seriesByTmdb.get(tid);
    if (libId != null) return { kind: "library" as const, href: `/series/${libId}` };
    return { kind: "stream" as const, tmdbId: tid, mediaType: "Series" as const };
  }, [effectiveTmdbId, kind, libraryIndex]);

  const busyResolve = resolveQ.isFetching && !rawTmdbId;
  const split = splitNomineeTitle(title);
  // Show the person (or song) first and the film under it; plain entries are just the film.
  const primary = parts ? (parts.credit ?? parts.film) : split.primary;
  const film = parts ? (parts.credit ? parts.film : null) : split.film;
  const tid = effectiveTmdbId ?? 0;
  const inLibrary =
    tid > 0 &&
    (kind === "movie" ? libraryIndex?.movieByTmdb.has(tid) : libraryIndex?.seriesByTmdb.has(tid));
  const watched =
    tid > 0 &&
    (kind === "movie" ? libraryIndex?.watchedMovieTmdb.has(tid) : libraryIndex?.watchedSeriesTmdb.has(tid));

  const openDetails = () => {
    if (!detailTarget) return;
    if (detailTarget.kind === "library") {
      navigate(detailTarget.href);
      return;
    }
    navigate("/stream-details", {
      state: {
        tmdbId: detailTarget.tmdbId,
        mediaType: detailTarget.mediaType,
        title: lookupTitle,
        posterUrl: nominee.posterUrl,
        year: ceremonyYear ? String(ceremonyYear) : null,
      } satisfies StreamingDetailsLocationState,
    });
  };

  const barBtn =
    "flex h-11 min-w-0 flex-col items-center justify-center gap-[3px] rounded-[9px] text-[10px] font-semibold text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40";
  const stop = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <article className="group/nom flex min-w-0 flex-col gap-2">
      <div
        className={cn(
          "relative aspect-[2/3] overflow-hidden rounded-[14px] bg-pitflix-card transition-[transform,box-shadow] duration-200",
          "group-hover/nom:-translate-y-1 group-hover/nom:shadow-[0_14px_34px_rgba(0,0,0,0.6)] group-focus-within/nom:-translate-y-1",
          winner
            ? "border-2 border-amber-400 shadow-[0_0_0_4px_rgba(212,175,55,0.15)]"
            : "border border-white/[0.08]",
        )}
      >
        <MediaImage
          src={posterSrc}
          alt=""
          loading="lazy"
          className="pointer-events-none absolute inset-0 h-full w-full"
          imgClassName="h-full w-full object-cover"
          fallbackText={(film ?? primary).slice(0, 2)}
        />

        {winner ? (
          <span className="absolute left-2.5 top-2.5 z-[1] flex items-center gap-1 rounded-full bg-amber-400 px-2 py-1 text-[10px] font-extrabold uppercase tracking-[0.04em] text-amber-950 shadow">
            <Trophy className="h-3 w-3" strokeWidth={2.6} />
            Winner
          </span>
        ) : null}
        {inLibrary || watched ? (
          <span
            className={cn(
              "absolute right-2.5 top-2.5 z-[1] flex h-[26px] w-[26px] items-center justify-center rounded-full shadow",
              watched ? "bg-emerald-500" : "bg-pitflix-primary",
            )}
            title={watched ? "Watched" : "In your library"}
          >
            {watched ? <Eye className="h-3.5 w-3.5 text-white" /> : <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />}
            <span className="sr-only">{watched ? "Watched" : "In your library"}</span>
          </span>
        ) : null}

        {/* Hover / keyboard actions: Stream in the middle, the rest along the bottom */}
        <div className="absolute inset-0 z-[2] flex items-center justify-center bg-[radial-gradient(circle_at_50%_45%,rgba(0,0,0,0.35)_0%,rgba(0,0,0,0.82)_75%)] opacity-0 transition-opacity duration-200 group-hover/nom:opacity-100 group-focus-within/nom:opacity-100">
          <button
            type="button"
            disabled={streamMut.isPending || lookupTitle.trim().length < 2}
            onClick={(e) => {
              stop(e);
              streamMut.mutate();
            }}
            aria-label={`Stream ${lookupTitle}`}
            className="group/play mb-10 flex scale-[0.85] flex-col items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-white transition-transform duration-[250ms] ease-[cubic-bezier(0.3,0.9,0.3,1.3)] focus-visible:outline-none group-hover/nom:scale-100 group-focus-within/nom:scale-100"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-zinc-950 shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition-colors group-hover/play:bg-sky-300 group-focus-visible/play:bg-sky-300 group-focus-visible/play:ring-2 group-focus-visible/play:ring-white">
              {streamMut.isPending ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              )}
            </span>
            Stream
          </button>

          <div className="absolute inset-x-2 bottom-2 grid translate-y-2 grid-cols-3 gap-0.5 rounded-xl border border-white/10 bg-zinc-900/80 p-[3px] backdrop-blur-md transition-transform duration-[250ms] group-hover/nom:translate-y-0 group-focus-within/nom:translate-y-0">
            <button
              type="button"
              title="Trailer"
              aria-label={`Play trailer for ${lookupTitle}`}
              disabled={trailerMut.isPending || lookupTitle.trim().length < 2}
              onClick={(e) => {
                stop(e);
                trailerMut.mutate();
              }}
              className={barBtn}
            >
              {trailerMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />}
              Trailer
            </button>
            <button
              type="button"
              title={saved ? "On your watchlist" : "Add to watchlist"}
              aria-label={saved ? `${lookupTitle} is on your watchlist` : `Add ${lookupTitle} to watchlist`}
              aria-pressed={saved}
              disabled={!watchlist || saved || listMut.isPending || lookupTitle.trim().length < 2}
              onClick={(e) => {
                stop(e);
                listMut.mutate();
              }}
              className={cn(barBtn, saved && "text-violet-300 disabled:opacity-100")}
            >
              {listMut.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Bookmark className={cn("h-4 w-4", saved && "fill-current")} />
              )}
              {saved ? "Saved" : "Watchlist"}
            </button>
            <button
              type="button"
              title="Details"
              aria-label={`${lookupTitle} details`}
              disabled={!detailTarget}
              onClick={(e) => {
                stop(e);
                openDetails();
              }}
              className={barBtn}
            >
              <Info className="h-4 w-4" />
              Details
            </button>
          </div>
        </div>
      </div>

      <div className="min-w-0 px-0.5">
        {detailTarget ? (
          <button
            type="button"
            onClick={openDetails}
            className="line-clamp-2 text-left text-sm font-bold leading-snug text-white hover:underline focus-visible:underline focus-visible:outline-none"
          >
            {primary}
          </button>
        ) : (
          <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{primary}</p>
        )}
        <p className="mt-0.5 truncate text-xs text-pitflix-muted">
          {busyResolve ? "Matching title…" : film ?? (winner ? "Winner" : formatMediaType(mediaType) || "Nominee")}
        </p>
        {toast ? (
          <p className="mt-1 text-[11px] font-medium text-amber-200/90" role="status">
            {toast}
          </p>
        ) : null}
      </div>

      <span className="sr-only">
        {listIndex + 1}. {title}
        {winner ? ", winner" : ", nominee"}
      </span>

      <TrailerModal open={!!trailerCard} onClose={() => setTrailerCard(null)} trailer={trailerCard} />

      <TvEpisodePickModal
        open={tvPick != null}
        title={lookupTitle}
        tmdbId={effectiveTmdbId ?? 0}
        imdbId={tvPick?.imdbId ?? ""}
        onClose={() => setTvPick(null)}
        onPlay={(season, episode) => {
          if (!tvPick?.imdbId || !effectiveTmdbId) return;
          navigate("/stream-player", {
            state: {
              streamUrl: streamTvEmbedUrl(tvPick.imdbId, season, episode),
              title: `${lookupTitle} · S${season}E${episode}`,
            },
          });
          setTvPick(null);
        }}
      />
    </article>
  );
}
