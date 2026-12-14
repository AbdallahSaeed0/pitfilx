import '../models/title_item.dart';
import 'mdblist_service.dart';
import 'tmdb_service.dart';

/// Assembles the multi-platform ratings map `RatingsRow` expects
/// (`tmdbRating`, `imdbRating`, `rtCritics`, `rtAudience`, `metacritic`,
/// `letterboxd`) straight from TMDB + MDBList — no desktop backend involved.
/// Replaces the old LocalBackendService.fetchRatings call, which needed the
/// phone on the same Wi-Fi/LAN as a running desktop app.
abstract class RatingsService {
  // Cross-platform scores barely move minute to minute, but the detail
  // screens re-requested them from MDBList on every open (including reopening
  // a title you just backed out of). A short TTL cache makes every open after
  // the first one within the window instant — same idea as
  // TmdbService._detailsCache. Not account-specific, so no need to clear on
  // sign-out; [clearCache] exists only for the Settings "Clear Cache" action.
  static final Map<String, ({Map<String, dynamic> value, DateTime at})> _cache =
      {};
  static const Duration _ttl = Duration(minutes: 30);

  static void clearCache() => _cache.clear();

  static Future<Map<String, dynamic>> fetch(
    int tmdbId,
    TitleKind kind,
    double tmdbRating,
  ) async {
    final cacheKey = '${kind.name}-$tmdbId';
    final cached = _cache[cacheKey];
    if (cached != null && DateTime.now().difference(cached.at) < _ttl) {
      return cached.value;
    }
    final result = <String, dynamic>{
      if (tmdbRating > 0) 'tmdbRating': tmdbRating,
    };
    try {
      // Movies: MDBList takes the TMDB id directly (`tm=`). Shows: `tm=` is
      // read as a movie id (wrong title or nothing), so resolve the IMDb id
      // through TMDB first and look that up instead.
      var mdb = kind == TitleKind.show
          ? null
          : await MdbListService.fetchRatings(tmdbId: tmdbId);
      if (kind == TitleKind.show) {
        final imdbId = await TmdbService.fetchImdbId(tmdbId, kind);
        if (imdbId != null) {
          mdb = await MdbListService.fetchRatings(imdbId: imdbId);
        }
      }
      if (mdb?.imdbScore != null) {
        result['imdbRating'] = mdb!.imdbScore!.toStringAsFixed(1);
      }
      if (mdb?.rtCritics != null) {
        result['rtCritics'] = '${mdb!.rtCritics!.round()}%';
      }
      if (mdb?.rtAudience != null) {
        result['rtAudience'] = '${mdb!.rtAudience!.round()}%';
      }
      if (mdb?.metacritic != null) {
        result['metacritic'] = '${mdb!.metacritic!.round()}';
      }
      if (mdb?.letterboxd != null) {
        result['letterboxd'] = mdb!.letterboxd!.toStringAsFixed(1);
      }
    } catch (_) {
      // Falls back to whatever's already in `result` (TMDB score alone).
    }
    // Not cached when empty — a miss (no key yet, offline, rate-limited)
    // shouldn't hide ratings for the next 30 minutes.
    if (result.isNotEmpty) {
      _cache[cacheKey] = (value: result, at: DateTime.now());
    }
    return result;
  }
}
