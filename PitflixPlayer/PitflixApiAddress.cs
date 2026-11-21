namespace PitflixPlayer;

/// <summary>
/// Where the Pitflix API is. It normally listens on 5280, but the desktop app moves it to another free
/// port when 5280 is taken, and passes the address down as <c>PITFLIX_LISTEN_URLS</c> (set by the app
/// when it launches this player, and inherited when the API launches it).
/// </summary>
internal static class PitflixApiAddress
{
    public static string Origin { get; } = Resolve();

    private static string Resolve()
    {
        var raw = Environment.GetEnvironmentVariable("PITFLIX_LISTEN_URLS");
        var first = raw?.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .FirstOrDefault();
        if (!string.IsNullOrEmpty(first) && Uri.TryCreate(first, UriKind.Absolute, out var uri))
            return $"{uri.Scheme}://{uri.Authority}";
        return "http://localhost:5280";
    }
}
