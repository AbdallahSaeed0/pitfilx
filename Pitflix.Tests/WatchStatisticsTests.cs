using Pitflix.Core.Database;
using Pitflix.Core.Models;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Pitflix.Tests;

/// <summary>Stats page numbers built from watch history (GetWatchStatisticsBundleAsync).</summary>
public sealed class WatchStatisticsTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "pitflix-stats-" + Guid.NewGuid().ToString("N"));
    private readonly LibraryContext _db;
    private readonly LibraryRepository _repo;
    private static readonly DateTime Base = DateTime.UtcNow.Date.AddDays(-2).AddHours(12);

    public WatchStatisticsTests()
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

    /// <summary>An in-app session: opened at <paramref name="opened"/>, watched for
    /// <paramref name="wallMinutes"/>, furthest position <paramref name="positionSec"/>.</summary>
    private void AddSession(string path, int? tmdbId, DateTime opened, int wallMinutes, int positionSec,
        int durationSec, string mediaType = "Movie")
    {
        _db.WatchHistories.Add(new WatchHistory
        {
            FilePath = path, Title = Path.GetFileNameWithoutExtension(path), MediaType = mediaType, TmdbId = tmdbId,
            Source = "local", OpenedAt = opened, StartedAt = opened, StoppedAt = opened.AddMinutes(wallMinutes),
            EstimatedSeconds = positionSec, LastExplicitPositionSeconds = positionSec,
            MaxKnownPositionSeconds = positionSec, FileDurationSeconds = durationSec, IsStopFinalized = true,
        });
    }

    [Fact]
    public async Task ResumedSessions_CountOnlyNewProgress_NotThePositionAgain()
    {
        // A 2 h movie watched in three sittings: 0→40 min, 40→80 min, 80→120 min.
        const string path = @"F:\Movies\Heat.mkv";
        AddSession(path, 949, Base, 40, 40 * 60, 7200);
        AddSession(path, 949, Base.AddHours(3), 40, 80 * 60, 7200);
        AddSession(path, 949, Base.AddHours(6), 40, 120 * 60, 7200);
        await _db.SaveChangesAsync();

        var stats = await _repo.GetWatchStatisticsBundleAsync();

        // Old code summed the positions: 40 + 80 + 120 = 240 min.
        Assert.Equal(120, stats.TotalWatchTimeMinutes);
        Assert.Equal(120, stats.MovieWatchTimeMinutes);
        Assert.Equal(0, stats.RewatchSessionsApprox);
    }

    [Fact]
    public async Task SessionGain_IsCappedByWallClock()
    {
        // Seeked straight to 90 min and closed after 5 minutes.
        AddSession(@"F:\Movies\Seek.mkv", 1, Base, 5, 90 * 60, 7200);
        await _db.SaveChangesAsync();

        var stats = await _repo.GetWatchStatisticsBundleAsync();

        Assert.Equal(5, stats.TotalWatchTimeMinutes);
    }

    [Fact]
    public async Task WatchingAgainAfterFinishing_IsARewatch()
    {
        const string path = @"F:\Movies\Alien.mkv";
        AddSession(path, 348, Base, 120, 7195, 7200);
        AddSession(path, 348, Base.AddDays(1), 30, 1800, 7200);
        await _db.SaveChangesAsync();

        var stats = await _repo.GetWatchStatisticsBundleAsync();

        Assert.Equal(1, stats.RewatchSessionsApprox);
        Assert.Equal((7195 + 1800) / 60, stats.TotalWatchTimeMinutes);
    }

    [Fact]
    public async Task FilesWithoutATitle_AreLeftOutOfStats()
    {
        // Personal file played from My Device: no TMDB id.
        AddSession(@"H:\Clips\clip1.mp4", null, Base, 30, 1800, 1900);
        AddSession(@"F:\Movies\Heat.mkv", 949, Base, 60, 3600, 7200);
        await _db.SaveChangesAsync();

        var stats = await _repo.GetWatchStatisticsBundleAsync();

        Assert.Equal(60, stats.TotalWatchTimeMinutes);
        Assert.Equal(60, stats.MovieWatchTimeMinutes);
    }

    [Fact]
    public async Task ImportedEpisodes_DoNotMakeAMarathon()
    {
        // A TV Time-style import: 40 episodes all stamped on the same day.
        for (var ep = 1; ep <= 40; ep++)
        {
            _db.WatchHistories.Add(new WatchHistory
            {
                FilePath = "", Title = $"Arrow S01E{ep:00}", MediaType = "Series", TmdbId = 1412, Source = "manual",
                SeasonNumber = 1, EpisodeNumber = ep, IsCompleted = true, OpenedAt = Base, EstimatedSeconds = 2400,
            });
        }
        // A real 3-episode evening.
        for (var ep = 1; ep <= 3; ep++)
            AddSession($@"F:\Series\Dark\S01E0{ep}.mkv", 70523, Base.AddMinutes(ep * 50), 50, 3000, 3000, "Series");
        await _db.SaveChangesAsync();

        var stats = await _repo.GetWatchStatisticsBundleAsync();

        Assert.Equal(3, stats.LongestMarathonEpisodes);
        Assert.Equal(40 * 40 + 3 * 50, stats.TotalWatchTimeMinutes);
    }
}
