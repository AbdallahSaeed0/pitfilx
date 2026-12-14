using System.Text.Json;
using Pitflix.API.Services.Awards;
using Xunit;

namespace Pitflix.API.Tests;

public class NextBestPictureAwardsSourceTests
{
    private const string Season = """
    {
      "list": [
        { "key": "2025", "groups": [ { "edition": "OLD", "categories": [] } ] },
        { "key": "2026", "groups": [ {
          "edition": "84th Annual (2027)",
          "categories": [
            { "id": 133, "name": "Best Director", "entries": [
              { "result": "nominee", "people": [ { "name": "Christopher Nolan" } ],
                "films": [ { "title": "The Odyssey", "href": "/films/the-odyssey-1368337/" } ] },
              { "result": "winner", "people": [ { "name": "Olivia Wilde" } ],
                "films": [ { "title": "The Invite", "href": "/films/the-invite-950028/" } ] }
            ] },
            { "id": 128, "name": "Best Picture", "entries": [
              { "result": "nominee", "people": [], "films": [ { "title": "Fjord", "href": "/films/fjord-1401459/" } ] }
            ] },
            { "id": 142, "name": "Best Song", "entries": [
              { "result": "nominee", "song": "La Nieve", "people": [ { "name": "Raül Refree" } ],
                "films": [ { "title": "La Bola Negra", "href": "/films/la-bola-negra-1422041/" } ] }
            ] },
            { "id": 143, "name": "Lifetime Achievement", "entries": [
              { "result": "winner", "people": [ { "name": "Sylvester Stallone" } ], "films": [] }
            ] },
            { "id": 999, "name": "Empty", "entries": [] }
          ]
        } ] }
      ]
    }
    """;

    private static AwardEditionFileDto Parse()
    {
        using var doc = JsonDocument.Parse(Season);
        return NextBestPictureAwardsSource.ParseEdition(doc.RootElement, "nbp-test", 2026)!;
    }

    [Fact]
    public void Picks_the_requested_season_and_drops_empty_categories()
    {
        var e = Parse();
        Assert.Equal("84th Annual (2027)", e.Label);
        Assert.Equal(new[] { "133", "128", "142", "143" }, e.Categories.Select(c => c.Id));
        Assert.Equal(NextBestPictureAwardsSource.DataSourceLabel, e.DataSource);
    }

    [Fact]
    public void Reads_tmdb_id_from_film_link_and_puts_winner_first()
    {
        var director = Parse().Categories[0].Nominees;
        Assert.True(director[0].Winner);
        Assert.Equal("Olivia Wilde — The Invite", director[0].Title);
        Assert.Equal(950028, director[0].TmdbId);
        Assert.Equal(1368337, director[1].TmdbId);
        Assert.All(director, n => Assert.Equal("movie", n.MediaType));
    }

    [Fact]
    public void Film_only_song_and_person_only_entries_get_readable_titles()
    {
        var e = Parse();
        Assert.Equal("Fjord", e.Categories[1].Nominees[0].Title);
        Assert.Equal("“La Nieve” — La Bola Negra", e.Categories[2].Nominees[0].Title);
        var honorary = e.Categories[3].Nominees[0];
        Assert.Equal("Sylvester Stallone", honorary.Title);
        Assert.Null(honorary.TmdbId);
    }

    [Fact]
    public void Missing_season_returns_null()
    {
        using var doc = JsonDocument.Parse(Season);
        Assert.Null(NextBestPictureAwardsSource.ParseEdition(doc.RootElement, "nbp-test", 1999));
    }

    [Fact]
    public void Ids_are_prefixed_and_owned()
    {
        var entry = NextBestPictureAwardsSource.ToCatalogEntry(new NextBestPictureAwardsSource.Group(14, "dga", "Directors Guild of America (DGA)", "DGA"));
        Assert.Equal("nbp-dga", entry.Id);
        Assert.True(NextBestPictureAwardsSource.Owns(entry.Id));
        Assert.False(NextBestPictureAwardsSource.Owns("academy-awards"));
        Assert.Equal("via Next Best Picture", entry.Subtitle); // acronym already in the name
    }
}
