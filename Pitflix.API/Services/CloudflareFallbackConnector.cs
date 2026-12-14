using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;

namespace Pitflix.API.Services;

/// <summary>
/// Connect step for HTTP clients that talk to Cloudflare-hosted sites (Torrentio, Comet).
///
/// Some ISPs drop TCP to part of Cloudflare's edge — e.g. 188.114.96.0/20, which is what DNS hands
/// out for torrentio.strem.fun / comet.stremio.ru — while the rest of the edge works fine. Every
/// Cloudflare edge IP serves every Cloudflare site (routing is by the TLS SNI / Host header, which
/// stay the real host name, so HTTPS still validates the real certificate). So when the DNS addresses
/// are Cloudflare's and none of them connects, try a few other edge IPs. The one that worked is
/// remembered per host, so only the first request after startup pays for the failed attempts.
/// </summary>
public static class CloudflareFallbackConnector
{
    private static readonly TimeSpan PerAddressTimeout = TimeSpan.FromSeconds(4);

    /// <summary>Spread across different Cloudflare ranges, so one blocked range doesn't take them all.</summary>
    private static readonly IPAddress[] FallbackEdges =
    [
        IPAddress.Parse("104.21.48.1"),
        IPAddress.Parse("104.18.1.1"),
        IPAddress.Parse("172.67.70.1"),
        IPAddress.Parse("104.17.1.1"),
        IPAddress.Parse("188.114.98.6"),
    ];

    private static readonly (IPAddress Network, int Prefix)[] CloudflareRanges =
    [
        Cidr("173.245.48.0", 20), Cidr("103.21.244.0", 22), Cidr("103.22.200.0", 22), Cidr("103.31.4.0", 22),
        Cidr("141.101.64.0", 18), Cidr("108.162.192.0", 18), Cidr("190.93.240.0", 20), Cidr("188.114.96.0", 20),
        Cidr("197.234.240.0", 22), Cidr("198.41.128.0", 17), Cidr("162.158.0.0", 15), Cidr("104.16.0.0", 13),
        Cidr("104.24.0.0", 14), Cidr("172.64.0.0", 13), Cidr("131.0.72.0", 22),
        Cidr("2400:cb00::", 32), Cidr("2606:4700::", 32), Cidr("2803:f800::", 32), Cidr("2405:b500::", 32),
        Cidr("2405:8100::", 32), Cidr("2a06:98c0::", 29), Cidr("2c0f:f248::", 32),
    ];

    private static readonly ConcurrentDictionary<string, IPAddress> WorkingEdgeByHost = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Last edge that worked for ANY host after its DNS addresses failed. The block is by IP
    /// range, not by site, so once one Cloudflare host needed the fallback the others will too — try
    /// this edge first instead of paying the dead-address timeouts again for every new host.</summary>
    private static volatile IPAddress? _sharedWorkingEdge;

    public static async ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        var host = context.DnsEndPoint.Host;
        var port = context.DnsEndPoint.Port;

        if (WorkingEdgeByHost.TryGetValue(host, out var remembered))
        {
            var s = await TryConnectAsync(remembered, port, ct).ConfigureAwait(false);
            if (s != null) return s;
            WorkingEdgeByHost.TryRemove(host, out _);
        }

        var resolved = await Dns.GetHostAddressesAsync(host, ct).ConfigureAwait(false);
        var allCloudflare = resolved.Length > 0 && resolved.All(IsCloudflare);

        // Candidate order: the edge that already worked for another host, then DNS's own addresses
        // (IPv4 only when there is any — most home networks have no working IPv6), then fallback edges.
        var candidates = new List<IPAddress>();
        if (allCloudflare && _sharedWorkingEdge is { } shared)
            candidates.Add(shared);
        var v4 = resolved.Where(a => a.AddressFamily == AddressFamily.InterNetwork).ToArray();
        candidates.AddRange((v4.Length > 0 ? v4 : resolved).Take(2));
        if (allCloudflare)
            candidates.AddRange(FallbackEdges);
        candidates = candidates.Distinct().ToList();

        var (stream, winner) = await RaceConnectAsync(candidates, port, ct).ConfigureAwait(false);
        if (stream == null)
        {
            if (allCloudflare) _sharedWorkingEdge = null;
            throw new HttpRequestException($"Could not connect to {host}:{port} (blocked or offline).");
        }

        if (allCloudflare && !resolved.Contains(winner!))
        {
            WorkingEdgeByHost[host] = winner!;
            _sharedWorkingEdge = winner;
        }
        return stream;
    }

    /// <summary>Delay before starting the next candidate while earlier ones are still pending.</summary>
    private static readonly TimeSpan RaceStagger = TimeSpan.FromMilliseconds(300);

    /// <summary>
    /// Happy-Eyeballs-style race: start candidates in order, a new one every <see cref="RaceStagger"/>
    /// (or immediately when the previous one fails), and keep the first that connects. A blocked range
    /// used to cost the full per-address timeout for each DNS address in turn (~8 s on a cold start for
    /// Torrentio); now a working edge wins within a few hundred milliseconds.
    /// </summary>
    private static async Task<(Stream? Stream, IPAddress? Address)> RaceConnectAsync(
        IReadOnlyList<IPAddress> candidates, int port, CancellationToken ct)
    {
        using var raceCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var pending = new List<(Task<Stream?> Task, IPAddress Ip)>();
        var next = 0;
        try
        {
            while (next < candidates.Count || pending.Count > 0)
            {
                if (next < candidates.Count)
                {
                    var ip = candidates[next++];
                    pending.Add((TryConnectAsync(ip, port, raceCts.Token), ip));
                }

                var waitFor = pending.Select(p => (Task)p.Task).ToList();
                var stagger = next < candidates.Count ? Task.Delay(RaceStagger, ct) : null;
                if (stagger != null) waitFor.Add(stagger);

                var done = await Task.WhenAny(waitFor).ConfigureAwait(false);
                ct.ThrowIfCancellationRequested();
                if (done == stagger) continue;

                var finished = pending.First(p => p.Task == done);
                pending.Remove(finished);
                var stream = await finished.Task.ConfigureAwait(false);
                if (stream != null)
                    return (stream, finished.Ip);
                // Failed fast (refused/unreachable): loop starts the next candidate right away.
            }
            return (null, null);
        }
        finally
        {
            raceCts.Cancel();
            foreach (var (task, _) in pending)
                _ = task.ContinueWith(t =>
                {
                    if (t.IsCompletedSuccessfully) t.Result?.Dispose();
                    else _ = t.Exception; // observe, so losers don't surface as unobserved exceptions
                }, TaskScheduler.Default);
        }
    }

    private static async Task<Stream?> TryConnectAsync(IPAddress ip, int port, CancellationToken ct)
    {
        var socket = new Socket(ip.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(PerAddressTimeout);
        try
        {
            await socket.ConnectAsync(new IPEndPoint(ip, port), timeout.Token).ConfigureAwait(false);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            socket.Dispose();
            return null;
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    internal static bool IsCloudflare(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        var bytes = ip.GetAddressBytes();
        foreach (var (network, prefix) in CloudflareRanges)
        {
            var net = network.GetAddressBytes();
            if (net.Length != bytes.Length) continue;
            var full = prefix / 8;
            var rem = prefix % 8;
            var match = true;
            for (var i = 0; i < full && match; i++) match = bytes[i] == net[i];
            if (match && rem > 0)
            {
                var mask = (byte)(0xFF << (8 - rem));
                match = (bytes[full] & mask) == (net[full] & mask);
            }
            if (match) return true;
        }
        return false;
    }

    private static (IPAddress, int) Cidr(string ip, int prefix) => (IPAddress.Parse(ip), prefix);
}
