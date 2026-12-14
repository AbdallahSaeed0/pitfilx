using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pitflix.API.Services;
using Pitflix.API.Services.Trakt;
using Pitflix.Core.Api;
using Pitflix.Core.Database;
using Pitflix.Core.Models;

namespace Pitflix.API.Endpoints;

public static class HistoryEndpoints
{
    /// <summary>Fire-and-forget Trakt scrobble hook. Runs in its own DI scope so it survives the HTTP
    /// request completing, and never touches the response — local watch-status/resume-position already
    /// committed before this is called.</summary>
    private static void FireTraktScrobble(IServiceProvider services, int historyId, string action)
    {
        _ = Task.Run(async () =>
        {
            try
            {
                await using var scope = services.CreateAsyncScope();
                var repo = scope.ServiceProvider.GetRequiredService<LibraryRepository>();
                var scrobble = scope.ServiceProvider.GetRequiredService<TraktScrobbleService>();
                var h = await repo.GetWatchHistoryByIdAsync(historyId, CancellationToken.None).ConfigureAwait(false);
                if (h == null)
                    return;

                switch (action)
                {
                    case "stop":
                        await scrobble.StopAsync(h, repo, CancellationToken.None).ConfigureAwait(false);
                        break;
                    case "pause":
                        await scrobble.PauseAsync(h, repo, CancellationToken.None).ConfigureAwait(false);
                        break;
                    default:
                        await scrobble.StartAsync(h, repo, CancellationToken.None).ConfigureAwait(false);
                        break;
                }
            }
            catch
            {
                // Best-effort — never let a Trakt failure surface anywhere near playback.
            }
        });
    }

    public static void MapHistoryEndpoints(this WebApplication app, JsonSerializerOptions jsonSerializerOptions)
    {
        app.MapGet("/api/history", async (LibraryRepository repo, ITmdbClientFactory tmdbClientFactory, int limit = 10, bool includeSuppressed = false,
                bool lite = false, CancellationToken ct = default) =>
        {
            var cap = Math.Clamp(limit, 1, 200);
            var list = (await repo.GetRecentHistoryAsync(cap, includeSuppressed, ct).ConfigureAwait(false)).ToList();
            // Everything below is optional decoration (artwork, library ids). It must never fail the
            // whole Continue Watching list: on a cold launch one TMDB lookup timing out used to turn
            // this into a 500, and Home fell back to the "Up Next" hero until a manual refresh.
            TmdbClient? tmdb = null;
            if (!lite)
            {
                try { tmdb = tmdbClientFactory.Create(); }
                catch { /* no TMDB — local artwork only */ }
            }
            foreach (var h in lite ? Enumerable.Empty<WatchHistory>() : list)
            {
              try
              {
                if (string.IsNullOrWhiteSpace(h.PosterLocalPath) ||
                    string.IsNullOrWhiteSpace(ImageUrls.ToImageUrl(h.PosterLocalPath)))
                {
                    var resolved = await repo.TryResolvePosterPathForPlayedFileAsync(h.FilePath, h.MediaType, ct)
                        .ConfigureAwait(false);
                    if (!string.IsNullOrWhiteSpace(resolved))
                        h.PosterLocalPath = resolved;
                }

                if (string.IsNullOrWhiteSpace(ImageUrls.ToImageUrl(h.PosterLocalPath)))
                {
                    var altType = string.Equals(h.MediaType, "Series", StringComparison.OrdinalIgnoreCase)
                        ? "Movie"
                        : "Series";
                    var again = await repo.TryResolvePosterPathForPlayedFileAsync(h.FilePath, altType, ct).ConfigureAwait(false);
                    if (!string.IsNullOrWhiteSpace(again))
                        h.PosterLocalPath = again;
                }

                if (string.IsNullOrWhiteSpace(ImageUrls.ToImageUrl(h.PosterLocalPath)))
                {
                    var fromTitle = await repo.TryResolvePosterFromHistoryTitleAsync(h.Title, h.MediaType, ct)
                        .ConfigureAwait(false);
                    if (!string.IsNullOrWhiteSpace(fromTitle))
                        h.PosterLocalPath = fromTitle;
                }

                if (tmdb != null &&
                    string.IsNullOrWhiteSpace(ImageUrls.ToImageUrl(h.PosterLocalPath)) &&
                    string.IsNullOrWhiteSpace(h.PosterRemoteUrl))
                try
                {
                    var tid = await repo.TryGetTmdbIdForHistoryPlaybackAsync(h.FilePath, h.MediaType, h.Title, ct)
                        .ConfigureAwait(false);
                    if (tid.HasValue && tid.Value > 0)
                    {
                        var mt = string.Equals(h.MediaType, "Movie", StringComparison.OrdinalIgnoreCase)
                            ? "Movie"
                            : "Series";
                        var art = await tmdb.GetArtworkPathsAsync(tid.Value, mt, ct).ConfigureAwait(false);
                        var posterPath = art.HasValue ? art.Value.PosterPath : null;
                        if (string.IsNullOrEmpty(posterPath))
                        {
                            var other = mt == "Movie" ? "Series" : "Movie";
                            var artAlt = await tmdb.GetArtworkPathsAsync(tid.Value, other, ct).ConfigureAwait(false);
                            posterPath = artAlt.HasValue ? artAlt.Value.PosterPath : null;
                        }

                        if (!string.IsNullOrEmpty(posterPath))
                            h.PosterRemoteUrl = $"https://image.tmdb.org/t/p/w342{posterPath}";
                    }
                }
                catch (Exception) when (!ct.IsCancellationRequested)
                {
                    /* TMDB unreachable/slow — keep the row, just without a remote poster */
                }

                if (string.Equals(h.MediaType, "Series", StringComparison.OrdinalIgnoreCase))
                {
                    var ep = await repo.TryGetEpisodeByFilePathAsync(h.FilePath, ct).ConfigureAwait(false);
                    if (ep != null)
                    {
                        h.LibraryShowId = ep.ShowId;
                        h.LibraryEpisodeId = ep.Id;
                        h.NextUpLabel = $"S{ep.Season} E{ep.EpisodeNumber}";
                        if (!string.IsNullOrWhiteSpace(ep.Title))
                            h.EpisodeTitle = ep.Title.Trim();
                    }
                }
                else if (string.Equals(h.MediaType, "Movie", StringComparison.OrdinalIgnoreCase))
                {
                    var movie = await repo.TryGetMovieByFilePathAsync(h.FilePath, ct).ConfigureAwait(false);
                    if (movie != null)
                        h.LibraryMovieId = movie.Id;
                }

                var backdropPath = await repo.TryGetBackdropPathForPlayedFileAsync(h.FilePath, h.MediaType, ct)
                    .ConfigureAwait(false);
                if (!string.IsNullOrWhiteSpace(backdropPath))
                    h.BackdropLocalPath = backdropPath;
              }
              catch (Exception) when (!ct.IsCancellationRequested)
              {
                  /* keep the row with whatever was filled in so far */
              }
            }

            return Results.Json(list.Select(ImageUrls.MapWatchHistory).ToList(), jsonSerializerOptions);
        });

        app.MapPost("/api/history", async (HistoryAddBody body, LibraryRepository repo, CancellationToken ct) =>
        {
            var id = await repo.AddToHistoryAsync(
                body.FilePath ?? "",
                body.Title ?? "",
                body.PosterPath,
                body.MediaType ?? "Movie",
                body.DurationSeconds,
                ct,
                body.SuppressContinueWatching == true).ConfigureAwait(false);
            FireTraktScrobble(app.Services, id, "start");
            return Results.Json(new { id });
        });

        app.MapPost("/api/history/{id:int}/stopped", async (int id, StoppedBody body, LibraryRepository repo, LibraryContext db, Microsoft.Extensions.Caching.Memory.IMemoryCache memoryCache, CancellationToken ct) =>
        {
            var stopped = body.StoppedAt.Kind == DateTimeKind.Unspecified
                ? DateTime.SpecifyKind(body.StoppedAt, DateTimeKind.Utc)
                : body.StoppedAt.ToUniversalTime();

            var h = await db.WatchHistories.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct).ConfigureAwait(false);
            if (h == null)
                return Results.NotFound();

            var started = h.StartedAt ?? h.OpenedAt;
            var sessionSeconds = Math.Max(0, (int)(stopped - started).TotalSeconds);

            if (body.PositionSeconds is >= 0 and var pos)
            {
                await repo.FinalizeWatchHistoryStoppedWithPositionAsync(id, stopped, pos, ct).ConfigureAwait(false);
            }
            else if (sessionSeconds > 0)
            {
                await repo.UpdateWatchHistoryAfterReturnAsync(id, stopped, sessionSeconds, ct).ConfigureAwait(false);
            }
            else
            {
                var hTracked = await db.WatchHistories.FirstOrDefaultAsync(x => x.Id == id, ct).ConfigureAwait(false);
                if (hTracked == null)
                    return Results.NotFound();
                if (hTracked.IsStopFinalized)
                    return Results.Ok();
                hTracked.StoppedAt = stopped;
                hTracked.IsStopFinalized = true;
                hTracked.LastHeartbeatAtUtc = stopped;
                await db.SaveChangesAsync(ct).ConfigureAwait(false);
            }

            FireTraktScrobble(app.Services, id, "stop");
            // A stopped session can be what finalizes an episode as watched (position near the end) —
            // see the /api/episodes/{id}/watch comment for why Home's "Up Next" row needs this cleared.
            HomeEndpoints.InvalidateHomeCaches(memoryCache);
            return Results.Ok();
        });

        app.MapPost("/api/history/{id:int}/progress", async (int id, HistoryProgressBody body, LibraryRepository repo, CancellationToken ct) =>
        {
            if (body.PositionSeconds < 0)
                return Results.BadRequest(new { error = "Invalid position." });

            await repo.UpdateWatchHistoryProgressAsync(id, body.PositionSeconds, body.DurationSeconds, body.MarkWatching ?? true,
                ct).ConfigureAwait(false);
            // Heartbeat: push paused progress to Trakt (throttled). Start is only sent once on session open —
            // re-sending start clears Trakt's saved playback position.
            FireTraktScrobble(app.Services, id, "pause");
            return Results.Ok();
        });

        app.MapDelete("/api/history/{id:int}", async (int id, LibraryRepository repo, CancellationToken ct) =>
        {
            var ok = await repo.RemoveContinueWatchingByHistoryIdAsync(id, ct).ConfigureAwait(false);
            return ok
                ? Results.Json(new { success = true }, jsonSerializerOptions)
                : Results.NotFound();
        });

        app.MapPost("/api/history/{id:int}/dismiss", async (int id, HistoryDismissBody? body, LibraryRepository repo,
            Microsoft.Extensions.Caching.Memory.IMemoryCache memoryCache, CancellationToken ct) =>
        {
            var mark = body?.MarkCompleted == true;
            var ok = await repo.ContinueWatchingDismissAsync(id, mark, ct, fromPlayback: body?.FromPlayback == true)
                .ConfigureAwait(false);
            if (mark)
                HomeEndpoints.InvalidateHomeCaches(memoryCache);
            return ok
                ? Results.Json(new { success = true }, jsonSerializerOptions)
                : Results.NotFound();
        });

        app.MapPost("/api/history/mark-watched", async (HttpRequest req, LibraryRepository repo,
            Microsoft.Extensions.Caching.Memory.IMemoryCache memoryCache, CancellationToken ct) =>
        {
            var body = await req.ReadFromJsonAsync<UnifiedWatchBody>(cancellationToken: ct).ConfigureAwait(false);
            if (body == null || body.TmdbId <= 0)
                return Results.Json(new { success = false, error = "tmdbId is required." }, jsonSerializerOptions, statusCode: 400);

            var source = string.IsNullOrWhiteSpace(body.Source) ? "manual" : body.Source.Trim().ToLowerInvariant();
            if (source is not ("streaming" or "manual"))
                source = "manual";

            await repo.RecordUnifiedWatchAsync(
                tmdbId: body.TmdbId,
                imdbId: body.ImdbId?.Trim(),
                mediaType: body.MediaType ?? "Movie",
                title: body.Title ?? "",
                posterUrl: body.PosterUrl?.Trim(),
                source: source,
                seasonNumber: body.SeasonNumber,
                episodeNumber: body.EpisodeNumber,
                estimatedSeconds: body.RuntimeMinutes > 0 ? body.RuntimeMinutes * 60 : 0,
                ct: ct,
                watchedAtUtc: body.WatchedAt?.ToUniversalTime()).ConfigureAwait(false);
            HomeEndpoints.InvalidateHomeCaches(memoryCache);

            return Results.Json(new { success = true }, jsonSerializerOptions);
        });

        app.MapPost("/api/history/unmark-watched", async (HttpRequest req, LibraryRepository repo,
            Microsoft.Extensions.Caching.Memory.IMemoryCache memoryCache, CancellationToken ct) =>
        {
            var body = await req.ReadFromJsonAsync<UnifiedWatchBody>(cancellationToken: ct).ConfigureAwait(false);
            if (body == null || body.TmdbId <= 0)
                return Results.Json(new { success = false, error = "tmdbId is required." }, jsonSerializerOptions, statusCode: 400);

            await repo.UnrecordUnifiedWatchAsync(
                tmdbId: body.TmdbId,
                mediaType: body.MediaType ?? "Movie",
                seasonNumber: body.SeasonNumber,
                episodeNumber: body.EpisodeNumber,
                ct: ct).ConfigureAwait(false);
            HomeEndpoints.InvalidateHomeCaches(memoryCache);

            return Results.Json(new { success = true }, jsonSerializerOptions);
        });

        app.MapGet("/api/history/watched-tmdb-ids", async (string? mediaType, LibraryRepository repo, CancellationToken ct) =>
        {
            var mt = string.IsNullOrWhiteSpace(mediaType) ? "Movie" : mediaType!;
            var set = await repo.GetWatchedTmdbIdsAsync(mt, ct).ConfigureAwait(false);
            return Results.Json(set.Order().ToArray(), jsonSerializerOptions);
        });

        // —— Rewatch runs for watch guides ——
        // A run is just a start date stored per guide; a title counts as rewatched when it has any
        // completed watch on/after that date (real playback included), or a "Rewatched" tick.
        static string RewatchKey(string guideId) => $"WatchGuideRewatchStart:{guideId.Trim()}";

        app.MapGet("/api/watch-guides/{guideId}/rewatch", async (string guideId, LibraryRepository repo, CancellationToken ct) =>
        {
            // All-time "how many times rewatched" per title — shown on each row, run or no run.
            var (movieCounts, seriesCounts) = await repo.GetRewatchCountsAsync(ct).ConfigureAwait(false);
            var raw = await repo.GetSettingAsync(RewatchKey(guideId), ct).ConfigureAwait(false);
            if (!DateTime.TryParse(raw, null, System.Globalization.DateTimeStyles.RoundtripKind, out var since))
                return Results.Json(new { active = false, movieCounts, seriesCounts }, jsonSerializerOptions);
            since = since.ToUniversalTime();
            var movies = await repo.GetTmdbIdsWatchedSinceAsync("Movie", since, ct).ConfigureAwait(false);
            var series = await repo.GetTmdbIdsWatchedSinceAsync("Series", since, ct).ConfigureAwait(false);
            return Results.Json(new
            {
                active = true,
                startedAt = since,
                movieIds = movies.Order().ToArray(),
                seriesIds = series.Order().ToArray(),
                movieCounts,
                seriesCounts,
            }, jsonSerializerOptions);
        });

        app.MapPost("/api/watch-guides/{guideId}/rewatch/start", async (string guideId, LibraryRepository repo, CancellationToken ct) =>
        {
            var key = RewatchKey(guideId);
            var existing = await repo.GetSettingAsync(key, ct).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(existing))
                await repo.SaveSettingAsync(key, DateTime.UtcNow.ToString("O"), ct).ConfigureAwait(false);
            return Results.Json(new { success = true }, jsonSerializerOptions);
        });

        // Ends the run (forgets the start date). The rewatch ticks stay in history — they were real watches.
        app.MapPost("/api/watch-guides/{guideId}/rewatch/end", async (string guideId, LibraryRepository repo, CancellationToken ct) =>
        {
            await repo.SaveSettingAsync(RewatchKey(guideId), "", ct).ConfigureAwait(false);
            return Results.Json(new { success = true }, jsonSerializerOptions);
        });

        app.MapPost("/api/watch-guides/{guideId}/rewatch/toggle", async (string guideId, RewatchToggleBody body,
            LibraryRepository repo, Microsoft.Extensions.Caching.Memory.IMemoryCache memoryCache, CancellationToken ct) =>
        {
            if (body.TmdbId <= 0)
                return Results.Json(new { success = false, error = "tmdbId is required." }, jsonSerializerOptions, statusCode: 400);
            var key = RewatchKey(guideId);
            var raw = await repo.GetSettingAsync(key, ct).ConfigureAwait(false);
            if (!DateTime.TryParse(raw, null, System.Globalization.DateTimeStyles.RoundtripKind, out var since))
            {
                // First tick starts the run.
                since = DateTime.UtcNow;
                await repo.SaveSettingAsync(key, since.ToString("O"), ct).ConfigureAwait(false);
            }
            since = since.ToUniversalTime();
            var mediaType = body.MediaType ?? "Movie";
            if (body.Rewatched)
                await repo.RecordRewatchAsync(body.TmdbId, mediaType, body.Title ?? "", body.PosterUrl?.Trim(), ct).ConfigureAwait(false);
            else
                await repo.RemoveRewatchesSinceAsync(body.TmdbId, mediaType, since, ct).ConfigureAwait(false);
            HomeEndpoints.InvalidateHomeCaches(memoryCache);
            return Results.Json(new { success = true }, jsonSerializerOptions);
        });

        // —— Skipped titles per watch guide ——
        // Stored as a JSON array of entry keys ("Movie:1726:0", "Series:84958:2" — season 0 = whole title)
        // so a skipped show season doesn't skip the other seasons.
        static string SkipKey(string guideId) => $"WatchGuideSkips:{guideId.Trim()}";

        async Task<List<string>> ReadSkipsAsync(LibraryRepository repo, string guideId, CancellationToken ct)
        {
            var raw = await repo.GetSettingAsync(SkipKey(guideId), ct).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(raw)) return new List<string>();
            try { return JsonSerializer.Deserialize<List<string>>(raw) ?? new List<string>(); }
            catch { return new List<string>(); }
        }

        app.MapGet("/api/watch-guides/{guideId}/skips", async (string guideId, LibraryRepository repo, CancellationToken ct) =>
            Results.Json(await ReadSkipsAsync(repo, guideId, ct).ConfigureAwait(false), jsonSerializerOptions));

        app.MapPost("/api/watch-guides/{guideId}/skips/toggle", async (string guideId, SkipToggleBody body,
            LibraryRepository repo, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(body.Key) || body.Key.Length > 64)
                return Results.Json(new { success = false, error = "key is required." }, jsonSerializerOptions, statusCode: 400);
            var skips = await ReadSkipsAsync(repo, guideId, ct).ConfigureAwait(false);
            skips.RemoveAll(k => string.Equals(k, body.Key, StringComparison.Ordinal));
            if (body.Skipped) skips.Add(body.Key);
            await repo.SaveSettingAsync(SkipKey(guideId), JsonSerializer.Serialize(skips), ct).ConfigureAwait(false);
            return Results.Json(skips, jsonSerializerOptions);
        });

        app.MapPost("/api/history/re-enrich", async (LibraryRepository repo, CancellationToken ct) =>
        {
            var updated = await repo.ReEnrichHistoryRowsAsync(ct).ConfigureAwait(false);
            return Results.Json(new { success = true, updatedRows = updated }, jsonSerializerOptions);
        });
    }
}
