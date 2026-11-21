using Microsoft.EntityFrameworkCore;
using Pitflix.Core.Database;
using Pitflix.Core.Models;
using Xunit;

namespace Pitflix.Tests;

/// <summary>Watch-guide rewatch ticks: they add a new watch, count from the run's start, and undoing
/// one never removes the original watch history.</summary>
public sealed class RewatchTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "pitflix-rewatch-" + Guid.NewGuid().ToString("N"));
    private readonly LibraryContext _db;
    private readonly LibraryRepository _repo;

    public RewatchTests()
    {
        Directory.CreateDirectory(_dir);
        var options = new DbContextOptionsBuilder<LibraryContext>()
            .UseSqlite($"Data Source={Path.Combine(_dir, "lib.db")};Pooling=False")
            .Options;
        _db = new LibraryContext(options);
        _db.Database.EnsureCreated();
        _repo = new LibraryRepository(_db);
    }

    public void Dispose()
    {
        _db.Dispose();
        try { Directory.Delete(_dir, recursive: true); } catch { /* temp cleanup */ }
    }

    private async Task AddOriginalWatchAsync(int tmdbId, DateTime when)
    {
        _db.WatchHistories.Add(new WatchHistory
        {
            FilePath = "", Title = "X", MediaType = "Movie", TmdbId = tmdbId, IsCompleted = true,
            OpenedAt = when, Source = "manual",
        });
        await _db.SaveChangesAsync();
    }

    [Fact]
    public async Task Rewatch_CountsSinceStart_AndUndoKeepsOriginalWatch()
    {
        await AddOriginalWatchAsync(299534, DateTime.UtcNow.AddYears(-3));
        var start = DateTime.UtcNow.AddSeconds(-1);

        Assert.DoesNotContain(299534, await _repo.GetTmdbIdsWatchedSinceAsync("Movie", start));

        await _repo.RecordRewatchAsync(299534, "Movie", "Avengers: Endgame", null);
        Assert.Contains(299534, await _repo.GetTmdbIdsWatchedSinceAsync("Movie", start));
        Assert.Contains(299534, await _repo.GetWatchedTmdbIdsAsync("Movie"));

        var removed = await _repo.RemoveRewatchesSinceAsync(299534, "Movie", start);
        Assert.Equal(1, removed);
        Assert.DoesNotContain(299534, await _repo.GetTmdbIdsWatchedSinceAsync("Movie", start));
        // The original watch is still there: the title still counts as watched.
        Assert.Contains(299534, await _repo.GetWatchedTmdbIdsAsync("Movie"));
        Assert.Equal(1, await _db.WatchHistories.CountAsync());
    }

    [Fact]
    public async Task RealWatchAfterStart_CountsAsRewatched_AndIsNotRemovedByUndo()
    {
        var start = DateTime.UtcNow.AddMinutes(-5);
        await AddOriginalWatchAsync(24428, DateTime.UtcNow); // e.g. actually played it during the run

        Assert.Contains(24428, await _repo.GetTmdbIdsWatchedSinceAsync("Movie", start));
        Assert.Equal(0, await _repo.RemoveRewatchesSinceAsync(24428, "Movie", start));
        Assert.Contains(24428, await _repo.GetTmdbIdsWatchedSinceAsync("Movie", start));
    }

    [Fact]
    public async Task RewatchCount_FollowsLibraryMovieCounter_AndCountsTicksOtherwise()
    {
        _db.Movies.Add(new Movie { TmdbId = 299534, Title = "Avengers: Endgame", FilePath = "e.mkv", RewatchCount = 2 });
        await _db.SaveChangesAsync();
        var start = DateTime.UtcNow.AddSeconds(-1);

        await _repo.RecordRewatchAsync(299534, "Movie", "Avengers: Endgame", null); // library movie: 2 -> 3
        await _repo.RecordRewatchAsync(84958, "Series", "Loki", null);              // not in library: 1 tick
        await _repo.RecordRewatchAsync(84958, "Series", "Loki", null);              // 2 ticks

        var (movies, series) = await _repo.GetRewatchCountsAsync();
        Assert.Equal(3, movies[299534]);
        Assert.Equal(2, series[84958]);
        _db.ChangeTracker.Clear();
        Assert.Equal(3, (await _db.Movies.SingleAsync()).RewatchCount);

        await _repo.RemoveRewatchesSinceAsync(299534, "Movie", start); // undo -> back to 2
        _db.ChangeTracker.Clear();
        Assert.Equal(2, (await _db.Movies.SingleAsync()).RewatchCount);
        Assert.Equal(2, (await _repo.GetRewatchCountsAsync()).Movies[299534]);
    }

    [Fact]
    public async Task Rewatch_IsNotSkippedWhenAlreadyWatchedToday()
    {
        await _repo.RecordUnifiedWatchAsync(1726, null, "Movie", "Iron Man", null, "streaming", null, null, 0);
        await _repo.RecordRewatchAsync(1726, "Movie", "Iron Man", null);
        Assert.Equal(2, await _db.WatchHistories.CountAsync(h => h.TmdbId == 1726));
    }
}
