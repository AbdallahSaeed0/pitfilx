using Microsoft.EntityFrameworkCore;
using Pitflix.Core.Database;
using Pitflix.Core.Models;
using Xunit;

namespace Pitflix.Tests;

/// <summary>"Move to folder…" on a movie: the file (or the movie's own folder) moves on disk and the
/// library row, watch history and scan log follow it, so nothing needs re-matching.</summary>
public sealed class MoveMovieToFolderTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "pitflix-move-" + Guid.NewGuid().ToString("N"));
    private readonly LibraryContext _db;
    private readonly LibraryRepository _repo;

    public MoveMovieToFolderTests()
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

    private string Touch(string relative)
    {
        var p = Path.Combine(_dir, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, "x");
        return p;
    }

    private async Task<Movie> AddMovieAsync(string path, int tmdbId = 49538, string title = "X-Men: First Class")
    {
        var movie = new Movie { TmdbId = tmdbId, Title = title, FilePath = path, IsMatched = true, WatchStatus = WatchStatuses.Watching };
        _db.Movies.Add(movie);
        _db.WatchHistories.Add(new WatchHistory { FilePath = path, Title = title, MediaType = "Movie", OpenedAt = DateTime.UtcNow });
        _db.ScanLogs.Add(new ScanLog { FilePath = path, Status = "Matched", TmdbId = tmdbId, MatchedTitle = title });
        await _db.SaveChangesAsync();
        return movie;
    }

    [Fact]
    public async Task MovieAloneInItsFolder_MovesWholeFolderAndKeepsState()
    {
        var video = Touch(Path.Combine("Movies", "X-Men First Class (2011)", "xmen.mkv"));
        var sub = Touch(Path.Combine("Movies", "X-Men First Class (2011)", "Subs", "ar.srt"));
        var dest = Path.Combine(_dir, "Marvel");
        Directory.CreateDirectory(dest);
        var movie = await AddMovieAsync(video);

        var r = await _repo.MoveMovieToFolderAsync(movie.Id, dest);

        Assert.True(r.Success, r.Message);
        var newVideo = Path.Combine(dest, "X-Men First Class (2011)", "xmen.mkv");
        Assert.True(File.Exists(newVideo));
        Assert.True(File.Exists(Path.Combine(dest, "X-Men First Class (2011)", "Subs", "ar.srt")));
        Assert.False(File.Exists(video));
        Assert.False(File.Exists(sub));

        _db.ChangeTracker.Clear();
        var m = await _db.Movies.SingleAsync();
        Assert.Equal(newVideo, m.FilePath);
        Assert.Equal(WatchStatuses.Watching, m.WatchStatus);
        Assert.Equal(49538, m.TmdbId);
        Assert.Equal(newVideo, (await _db.WatchHistories.SingleAsync()).FilePath);
        var log = await _db.ScanLogs.SingleAsync();
        Assert.Equal(newVideo, log.FilePath);
        Assert.Equal("Matched", log.Status);
    }

    [Fact]
    public async Task MovieSharingAFolder_MovesOnlyItsFileAndSidecars()
    {
        var video = Touch(Path.Combine("Loose", "xmen.mkv"));
        Touch(Path.Combine("Loose", "xmen.ar.srt"));
        var other = Touch(Path.Combine("Loose", "other.mkv"));
        var dest = Path.Combine(_dir, "Marvel");
        Directory.CreateDirectory(dest);
        var movie = await AddMovieAsync(video);
        _db.Movies.Add(new Movie { TmdbId = 2, Title = "Other", FilePath = other, IsMatched = true });
        await _db.SaveChangesAsync();

        var r = await _repo.MoveMovieToFolderAsync(movie.Id, dest);

        Assert.True(r.Success, r.Message);
        Assert.True(File.Exists(Path.Combine(dest, "xmen.mkv")));
        Assert.True(File.Exists(Path.Combine(dest, "xmen.ar.srt")));
        Assert.True(File.Exists(other)); // the other movie stays put
        _db.ChangeTracker.Clear();
        Assert.Equal(Path.Combine(dest, "xmen.mkv"), (await _db.Movies.SingleAsync(m => m.Id == movie.Id)).FilePath);
    }

    [Fact]
    public async Task RefusesToOverwriteOrMoveIntoItself()
    {
        var video = Touch(Path.Combine("Movies", "X (2011)", "x.mkv"));
        var movie = await AddMovieAsync(video);
        var dest = Path.Combine(_dir, "Marvel");
        Touch(Path.Combine("Marvel", "X (2011)", "existing.txt"));

        var clash = await _repo.MoveMovieToFolderAsync(movie.Id, dest);
        Assert.False(clash.Success);
        Assert.True(File.Exists(video));

        var inside = await _repo.MoveMovieToFolderAsync(movie.Id, Path.Combine(_dir, "Movies", "X (2011)"));
        Assert.False(inside.Success);
        Assert.True(File.Exists(video));
    }

    [Fact]
    public async Task WrapIt_NowMovesWatchHistoryWithTheFile()
    {
        var video = Touch(Path.Combine("Loose", "xmen.mkv"));
        var other = Touch(Path.Combine("Loose", "other.mkv"));
        var movie = await AddMovieAsync(video);
        _db.Movies.Add(new Movie { TmdbId = 2, Title = "Other", FilePath = other, IsMatched = true });
        await _db.SaveChangesAsync();

        var r = await _repo.WrapMovieFileIntoFolderAsync(movie.Id);

        Assert.True(r.Success, r.Message);
        _db.ChangeTracker.Clear();
        var newPath = (await _db.Movies.SingleAsync(m => m.Id == movie.Id)).FilePath;
        Assert.NotEqual(video, newPath);
        Assert.Equal(newPath, (await _db.WatchHistories.SingleAsync()).FilePath);
    }
}
