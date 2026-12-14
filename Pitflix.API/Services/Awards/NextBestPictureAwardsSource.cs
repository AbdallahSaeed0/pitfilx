using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Pitflix.API.Services.Awards;

/// <summary>
/// Extra award groups (SAG, Critics Choice, DGA, PGA, WGA, Spirit, Gotham, critics' circles, guilds…) read
/// from Next Best Picture's Awards Database (awards.nextbestpicture.com).
///
/// Their terms allow personal, non-commercial use but ask that the database not be copied or passed off as
/// ours. So nothing here bulk-downloads: a season is fetched only when the user opens it (the HTTP client's
/// <c>PersistentHttpCacheHandler</c> keeps the answer on disk and refreshes it in the background at most
/// every 12 h, only when it's opened again), it is never part of the awards preload, and every edition says
/// where it came from (<see cref="AwardEditionFileDto.DataSource"/> + a link in the UI).
///
/// Award ids are <c>nbp-{code}</c>. Groups the app already ships curated data for (Oscars, BAFTA, Golden
/// Globes) are left out so the hub doesn't list them twice.
/// </summary>
public sealed class NextBestPictureAwardsSource
{
    public const string HttpClientName = "NextBestPicture";
    public const string IdPrefix = "nbp-";
    public const string SiteUrl = "https://awards.nextbestpicture.com/";
    public const string DataSourceLabel = "Awards Database by Next Best Picture";

    /// <summary>Their group code → our curated award id; these stay on the app's own data.</summary>
    private static readonly HashSet<string> CoveredLocally = new(StringComparer.OrdinalIgnoreCase)
    {
        "oscars", "bafta", "golden-globes",
    };

    private static readonly string[] Palette =
    {
        "#8b5cf6", "#14b8a6", "#e11d48", "#0ea5e9", "#f59e0b", "#22c55e", "#ec4899", "#6366f1",
        "#84cc16", "#f97316", "#06b6d4", "#a855f7",
    };

    private static readonly Regex TrailingTmdbId = new(@"-(\d+)/?$", RegexOptions.Compiled);

    private readonly IHttpClientFactory _http;
    private readonly ILogger<NextBestPictureAwardsSource> _log;

    public NextBestPictureAwardsSource(IHttpClientFactory http, ILogger<NextBestPictureAwardsSource> log)
    {
        _http = http;
        _log = log;
    }

    public sealed record Group(int Id, string Code, string Name, string? Acronym)
    {
        public string AwardId => IdPrefix + Code;
    }

    public static bool Owns(string awardId) => awardId.StartsWith(IdPrefix, StringComparison.OrdinalIgnoreCase);

    public async Task<IReadOnlyList<Group>> GetGroupsAsync(CancellationToken ct)
    {
        using var doc = await GetJsonAsync("api/awards/filters?group=all", ct).ConfigureAwait(false);
        if (doc == null || !doc.RootElement.TryGetProperty("groups", out var groups) ||
            groups.ValueKind != JsonValueKind.Array)
            return Array.Empty<Group>();

        var list = new List<Group>();
        foreach (var g in groups.EnumerateArray())
        {
            var code = Str(g, "code");
            var name = Str(g, "name");
            if (!g.TryGetProperty("id", out var idEl) || !idEl.TryGetInt32(out var id) ||
                string.IsNullOrWhiteSpace(code) || string.IsNullOrWhiteSpace(name) || CoveredLocally.Contains(code))
                continue;
            list.Add(new Group(id, code, name, Str(g, "acronym")));
        }

        return list;
    }

    public async Task<Group?> FindGroupAsync(string awardId, CancellationToken ct)
    {
        if (!Owns(awardId))
            return null;
        var code = awardId[IdPrefix.Length..];
        return (await GetGroupsAsync(ct).ConfigureAwait(false))
            .FirstOrDefault(g => g.Code.Equals(code, StringComparison.OrdinalIgnoreCase));
    }

    public static AwardCatalogEntryDto ToCatalogEntry(Group g) => new()
    {
        Id = g.AwardId,
        Name = g.Name,
        Subtitle = string.IsNullOrWhiteSpace(g.Acronym) || g.Name.Contains(g.Acronym, StringComparison.Ordinal)
            ? "via Next Best Picture"
            : $"{g.Acronym} · via Next Best Picture",
        Accent = Palette[Math.Abs(StableHash(g.Code)) % Palette.Length],
    };

    public async Task<IReadOnlyList<int>> ListYearsAsync(string awardId, CancellationToken ct)
    {
        var group = await FindGroupAsync(awardId, ct).ConfigureAwait(false);
        if (group == null)
            return Array.Empty<int>();
        using var doc = await GetJsonAsync($"api/awards?group={group.Id}", ct).ConfigureAwait(false);
        if (doc == null || !doc.RootElement.TryGetProperty("seasons", out var seasons) ||
            seasons.ValueKind != JsonValueKind.Array)
            return Array.Empty<int>();

        var years = new List<int>();
        foreach (var s in seasons.EnumerateArray())
        {
            if (int.TryParse(Str(s, "key"), NumberStyles.None, CultureInfo.InvariantCulture, out var y) &&
                (!s.TryGetProperty("n", out var n) || !n.TryGetInt32(out var count) || count > 0))
                years.Add(y);
        }

        return years.Distinct().OrderByDescending(y => y).ToList();
    }

    public async Task<AwardEditionFileDto?> TryLoadEditionAsync(string awardId, int year, CancellationToken ct)
    {
        var group = await FindGroupAsync(awardId, ct).ConfigureAwait(false);
        if (group == null)
            return null;
        using var doc = await GetJsonAsync($"api/awards?group={group.Id}&season={year}", ct).ConfigureAwait(false);
        var file = doc == null ? null : ParseEdition(doc.RootElement, awardId, year);
        // Their edition label ("84th Annual (2027)") doesn't name the award; the edition header needs it.
        if (file != null && (file.Label == null || !file.Label.Contains(group.Name, StringComparison.OrdinalIgnoreCase)))
            file.Label = string.IsNullOrWhiteSpace(file.Label) ? group.Name : $"{group.Name} · {file.Label}";
        return file;
    }

    /// <summary>Maps one season of <c>/api/awards</c> onto the app's edition shape. Public for tests.</summary>
    public static AwardEditionFileDto? ParseEdition(JsonElement root, string awardId, int year)
    {
        if (!root.TryGetProperty("list", out var list) || list.ValueKind != JsonValueKind.Array)
            return null;

        var key = year.ToString(CultureInfo.InvariantCulture);
        var file = new AwardEditionFileDto
        {
            AwardId = awardId,
            Year = year,
            DataSource = DataSourceLabel,
        };

        foreach (var season in list.EnumerateArray())
        {
            if (Str(season, "key") != key || !season.TryGetProperty("groups", out var groups))
                continue;
            foreach (var g in groups.EnumerateArray())
            {
                file.Label ??= Str(g, "edition");
                if (!g.TryGetProperty("categories", out var cats))
                    continue;
                foreach (var c in cats.EnumerateArray())
                {
                    var cat = new AwardCategoryFileDto
                    {
                        Id = c.TryGetProperty("id", out var cid) ? cid.ToString() : Str(c, "name") ?? "",
                        Name = Str(c, "name") ?? "",
                    };
                    if (c.TryGetProperty("entries", out var entries))
                    {
                        foreach (var e in entries.EnumerateArray())
                        {
                            var nominee = ParseEntry(e);
                            if (nominee != null)
                                cat.Nominees.Add(nominee);
                        }
                    }

                    // Winners first, like the curated editions.
                    cat.Nominees = cat.Nominees.OrderByDescending(n => n.Winner).ToList();
                    if (cat.Nominees.Count > 0)
                        file.Categories.Add(cat);
                }
            }
        }

        return file.Categories.Count == 0 ? null : file;
    }

    private static AwardNomineeFileDto? ParseEntry(JsonElement e)
    {
        var people = Names(e, "people", "name");
        string? filmTitle = null;
        int? tmdbId = null;
        if (e.TryGetProperty("films", out var films) && films.ValueKind == JsonValueKind.Array)
        {
            foreach (var f in films.EnumerateArray())
            {
                filmTitle = Str(f, "title");
                // Film links end in the TMDB movie id: /films/the-odyssey-1368337/
                var m = TrailingTmdbId.Match(Str(f, "href") ?? "");
                if (m.Success && int.TryParse(m.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var id))
                    tmdbId = id;
                break;
            }
        }

        var song = Str(e, "song");
        var lead = !string.IsNullOrWhiteSpace(song)
            ? $"“{song}”"
            : people.Count > 0 ? string.Join(", ", people) : null;

        // Same "Who — Film" shape the curated person categories use (the UI splits on the dash).
        var title = (lead, filmTitle) switch
        {
            (not null, not null) => $"{lead} — {filmTitle}",
            (null, not null) => filmTitle,
            (not null, null) => lead,
            _ => Str(e, "citation"),
        };
        if (string.IsNullOrWhiteSpace(title))
            return null;

        return new AwardNomineeFileDto
        {
            Title = title,
            MediaType = "movie",
            TmdbId = tmdbId,
            Winner = string.Equals(Str(e, "result"), "winner", StringComparison.OrdinalIgnoreCase),
        };
    }

    private async Task<JsonDocument?> GetJsonAsync(string relative, CancellationToken ct)
    {
        try
        {
            var client = _http.CreateClient(HttpClientName);
            using var resp = await client.GetAsync(relative, ct).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                _log.LogWarning("Next Best Picture {Path} returned {Status}", relative, (int)resp.StatusCode);
                return null;
            }

            await using var s = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
            return await JsonDocument.ParseAsync(s, cancellationToken: ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _log.LogWarning(ex, "Next Best Picture {Path} failed", relative);
            return null;
        }
    }

    private static List<string> Names(JsonElement e, string arrayProp, string nameProp)
    {
        var names = new List<string>();
        if (e.TryGetProperty(arrayProp, out var arr) && arr.ValueKind == JsonValueKind.Array)
            foreach (var p in arr.EnumerateArray())
                if (Str(p, nameProp) is { Length: > 0 } n)
                    names.Add(n);
        return names;
    }

    private static string? Str(JsonElement e, string prop) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString()
            : null;

    private static int StableHash(string s)
    {
        unchecked
        {
            var h = 17;
            foreach (var ch in s)
                h = h * 31 + ch;
            return h;
        }
    }
}

/// <summary>Curated files for the app's own ceremonies, Next Best Picture for <c>nbp-*</c> ids.</summary>
public sealed class CompositeAwardsDataProvider : IAwardsDataProvider
{
    private readonly FileAwardsDataProvider _files;
    private readonly NextBestPictureAwardsSource _nbp;

    public CompositeAwardsDataProvider(FileAwardsDataProvider files, NextBestPictureAwardsSource nbp)
    {
        _files = files;
        _nbp = nbp;
    }

    public Task<IReadOnlyList<int>> ListYearsAsync(string awardId, CancellationToken ct) =>
        NextBestPictureAwardsSource.Owns(awardId) ? _nbp.ListYearsAsync(awardId, ct) : _files.ListYearsAsync(awardId, ct);

    public Task<AwardEditionFileDto?> TryLoadEditionAsync(string awardId, int year, CancellationToken ct) =>
        NextBestPictureAwardsSource.Owns(awardId)
            ? _nbp.TryLoadEditionAsync(awardId, year, ct)
            : _files.TryLoadEditionAsync(awardId, year, ct);

    /// <summary>Year tiles for remote groups use the season number + branded placeholder: fetching every
    /// season just to read its label would be exactly the bulk download their terms ask us not to do.</summary>
    public Task<AwardEditionBannerDto?> TryLoadEditionBannerAsync(string awardId, int year, CancellationToken ct) =>
        NextBestPictureAwardsSource.Owns(awardId)
            ? Task.FromResult<AwardEditionBannerDto?>(null)
            : _files.TryLoadEditionBannerAsync(awardId, year, ct);
}
