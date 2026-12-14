import api from "./client";

export const getHistory = (limit = 10, opts?: { includeSuppressed?: boolean; lite?: boolean }) =>
  api
    .get("/history", {
      params: {
        limit,
        ...(opts?.includeSuppressed ? { includeSuppressed: true } : {}),
        ...(opts?.lite ? { lite: true } : {}),
      },
    })
    .then((r) => r.data);

export const getHistory10 = () => getHistory(10);

export const addHistory = (body: {
  filePath: string;
  title: string;
  posterPath?: string;
  mediaType: string;
  durationSeconds: number;
  /** Hide from Continue watching (home history); playback resume still sees the row when requested. */
  suppressContinueWatching?: boolean;
}) => api.post("/history", body).then((r) => r.data);

export const historyStopped = (id: number, body: { stoppedAt: string; positionSeconds?: number }) =>
  api.post(`/history/${id}/stopped`, body).then((r) => r.data);

export const postHistoryProgress = (
  id: number,
  body: { positionSeconds: number; durationSeconds?: number; markWatching?: boolean },
) => api.post(`/history/${id}/progress`, body).then((r) => r.data);

/** Removes this title from Continue watching (deletes all history rows for that media file). */
export const removeHistoryEntry = (id: number) =>
  api.delete<{ success: boolean }>(`/history/${id}`).then((r) => r.data);

/** Dismiss from Continue watching; optionally mark the library movie or episode as completed first.
 * `fromPlayback`: the built-in player finished it (vs a manual "mark watched") — Stats' "Recently
 * completed" only lists playback completions. */
export const dismissHistoryEntry = (id: number, markCompleted: boolean, fromPlayback = false) =>
  api.post<{ success: boolean }>(`/history/${id}/dismiss`, { markCompleted, fromPlayback }).then((r) => r.data);

/**
 * Record a streaming or manual "watched" event so it counts in Statistics
 * even when the title is not in the local library.
 */
export const markWatchedEntry = (body: {
  tmdbId: number;
  imdbId?: string | null;
  mediaType: string;
  title: string;
  posterUrl?: string | null;
  source: "streaming" | "manual";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  runtimeMinutes?: number;
}) => api.post<{ success: boolean }>("/history/mark-watched", body).then((r) => r.data);

/** Reverses `markWatchedEntry` — removes the completed watch entry for this title/episode. */
export const unmarkWatchedEntry = (body: {
  tmdbId: number;
  mediaType: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}) => api.post<{ success: boolean }>("/history/unmark-watched", body).then((r) => r.data);

/** Distinct TMDB ids with a completed watch entry, for badging streaming/browse-mode cards
 * that have no local library match to key a watch-status off of. */
/** All-time rewatch count per TMDB id (JSON object keys are the ids as strings). */
type RewatchCounts = { movieCounts?: Record<string, number>; seriesCounts?: Record<string, number> };

export type WatchGuideRewatchStatus = RewatchCounts &
  ({ active: false } | { active: true; startedAt: string; movieIds: number[]; seriesIds: number[] });

/** The guide's rewatch run: its start date and which titles were watched since (any watch counts). */
export const getWatchGuideRewatch = (guideId: string) =>
  api.get<WatchGuideRewatchStatus>(`/watch-guides/${encodeURIComponent(guideId)}/rewatch`).then((r) => r.data);

export const startWatchGuideRewatch = (guideId: string) =>
  api.post(`/watch-guides/${encodeURIComponent(guideId)}/rewatch/start`).then((r) => r.data);

/** Ends the run (forgets its start date). Rewatch ticks stay in history. */
export const endWatchGuideRewatch = (guideId: string) =>
  api.post(`/watch-guides/${encodeURIComponent(guideId)}/rewatch/end`).then((r) => r.data);

/** Ticks/unticks "Rewatched". Unticking removes only rewatch ticks — never the original watch. */
export const toggleWatchGuideRewatch = (
  guideId: string,
  body: { tmdbId: number; mediaType: "Movie" | "Series"; title: string; posterUrl?: string | null; rewatched: boolean },
) => api.post(`/watch-guides/${encodeURIComponent(guideId)}/rewatch/toggle`, body).then((r) => r.data);

/** Entry keys the user skipped in a watch guide ("Movie:1726:0", "Series:84958:2"). */
export const getWatchGuideSkips = (guideId: string) =>
  api.get<string[]>(`/watch-guides/${encodeURIComponent(guideId)}/skips`).then((r) => r.data);

export const toggleWatchGuideSkip = (guideId: string, key: string, skipped: boolean) =>
  api
    .post<string[]>(`/watch-guides/${encodeURIComponent(guideId)}/skips/toggle`, { key, skipped })
    .then((r) => r.data);

export const getWatchedTmdbIds = (mediaType: "Movie" | "Series") =>
  api.get<number[]>("/history/watched-tmdb-ids", { params: { mediaType } }).then((r) => r.data);
