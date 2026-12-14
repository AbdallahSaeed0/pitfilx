import 'package:flutter/material.dart';
import '../data/mock_data.dart';
import '../models/cast_member.dart';
import '../models/episode.dart';
import '../models/season.dart';
import '../models/social_activity_item.dart';
import '../models/title_item.dart';
import '../services/ratings_service.dart';
import '../services/session_stats_store.dart';
import '../services/social_service.dart';
import '../services/tmdb_service.dart';
import '../services/user_library_service.dart';
import '../theme/app_theme.dart';
import '../utils/favorites.dart';
import '../utils/title_actions_sheet.dart';
import '../widgets/widgets.dart';
import 'actor_screen.dart';
import '../widgets/pitflix_network_image.dart';

class TitleDetailSeriesScreen extends StatefulWidget {
  final TitleItem title;

  const TitleDetailSeriesScreen({super.key, required this.title});

  @override
  State<TitleDetailSeriesScreen> createState() =>
      _TitleDetailSeriesScreenState();
}

class _TitleDetailSeriesScreenState extends State<TitleDetailSeriesScreen> {
  int _tab = 0; // 0 Episodes, 1 About
  int? _expandedSeason;
  TitleItem? _enriched;
  Map<String, dynamic>? _ratings;

  /// True while the full TMDB detail lookup (episodes/cast/overview) is in
  /// flight — drives the loading skeleton below so a first open (or any
  /// open TMDB hasn't answered yet for) reads as "loading", not blank.
  /// Mirrors initState's own `shouldEnrich` condition.
  late bool _enriching =
      widget.title.needsDetailEnrichment ||
      (widget.title.seasons.isEmpty &&
          widget.title.tmdbId != null &&
          widget.title.tmdbId! > 0);

  /// Local overrides on top of the TMDB-sourced seasons (episode watch
  /// status/libraryId merged in, plus any in-session rating/rewatch/watched
  /// edits from the episode popup) — null until the first override happens,
  /// at which point it takes over from `t.seasons` entirely.
  List<Season>? _seasonsOverride;

  String? _favoritesListId;
  bool? _isFavorite;

  // Per-account custom poster/backdrop — see the movie screen's identical
  // fields for why these are re-applied on top of `_enriched` independently
  // of whichever async fetch (TMDB enrichment vs. Supabase) resolves last.
  String? _customPosterPath;
  String? _customBackdropPath;

  @override
  void initState() {
    super.initState();
    final inProgress = widget.title.seasons.where((s) => s.isInProgress);
    _expandedSeason = inProgress.isNotEmpty ? inProgress.first.number : null;
    // Real (TMDB-only) titles have no season/episode data yet — land on the
    // About tab instead of an empty Episodes list.
    if (widget.title.seasons.isEmpty) {
      _tab = 1;
    }
    final shouldEnrich =
        widget.title.needsDetailEnrichment ||
        (widget.title.seasons.isEmpty &&
            widget.title.tmdbId != null &&
            widget.title.tmdbId! > 0);
    if (shouldEnrich) {
      TmdbService.fetchDetails(widget.title.tmdbId!, TitleKind.show).then((
        full,
      ) {
        if (!mounted) return;
        if (full == null) {
          setState(() => _enriching = false);
          return;
        }
        setState(() {
          _enriched = _applyCustomArtwork(full);
          _enriching = false;
          if (full.seasons.isNotEmpty) {
            _tab = 0;
            _expandedSeason ??= full.seasons.first.number;
          }
        });
        _mergeWatchedEpisodes(full.seasons);
        // Home's Up Next / Currently Watching hand over summary items with a
        // 0 TMDB rating, which left this page with no ratings at all — fetch
        // again now that the real score is known.
        if (widget.title.rating <= 0 && full.rating > 0) {
          _loadRatings(full.rating);
        }
      });
    } else {
      _mergeWatchedEpisodes(widget.title.seasons);
    }
    if (widget.title.tmdbId != null) {
      _loadFavorite();
      _loadCustomArtwork();
      _loadRatings(widget.title.rating);
    }
  }

  void _loadRatings(double tmdbRating) {
    RatingsService.fetch(
      widget.title.tmdbId!,
      TitleKind.show,
      tmdbRating,
    ).then((data) {
      if (mounted) setState(() => _ratings = data);
    });
  }

  Future<void> _loadCustomArtwork() async {
    try {
      final row = await UserLibraryService.fetchCustomArtwork(
        widget.title.tmdbId!,
        'series',
      );
      if (!mounted || row == null) return;
      _customPosterPath = row['custom_poster_path'] as String?;
      _customBackdropPath = row['custom_backdrop_path'] as String?;
      setState(
        () => _enriched = _applyCustomArtwork(_enriched ?? widget.title),
      );
    } catch (_) {
      // Custom artwork is decorative — falls back to the TMDB default.
    }
  }

  TitleItem _applyCustomArtwork(TitleItem t) => t.copyWith(
    posterPath: _customPosterPath,
    backdropPath: _customBackdropPath,
  );

  Future<void> _loadFavorite() async {
    try {
      final listId = await findFavoritesListId();
      if (listId == null || !mounted) return;
      final isFav = await UserLibraryService.isInList(
        listId,
        widget.title.tmdbId!,
        'series',
      );
      if (!mounted) return;
      setState(() {
        _favoritesListId = listId;
        _isFavorite = isFav;
      });
    } catch (_) {
      // Decorative — heart button just stays hidden if this fails.
    }
  }

  Future<void> _toggleFavorite() async {
    final listId = _favoritesListId;
    final tmdbId = widget.title.tmdbId;
    if (listId == null || tmdbId == null || _isFavorite == null) return;
    final newValue = !_isFavorite!;
    setState(() => _isFavorite = newValue);
    try {
      if (newValue) {
        final t = _enriched ?? widget.title;
        await UserLibraryService.addToList(
          listId,
          tmdbId: tmdbId,
          mediaType: 'series',
          title: t.name,
          posterPath: t.posterPath,
        );
        SocialService.logActivity(
          action: SocialActivityAction.addedToFavorites,
          tmdbId: tmdbId,
          mediaType: 'series',
          title: t.name,
          posterPath: t.posterPath,
        );
      } else {
        await UserLibraryService.removeFromList(listId, tmdbId, 'series');
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _isFavorite = !newValue);
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Couldn't update favorite: $e")));
    }
  }

  /// Cross-references TMDB-sourced [seasons] against this account's real
  /// per-episode watch status (keyed by TMDB show id + season/episode
  /// number — see UserLibraryService.fetchEpisodeWatchStatuses).
  Future<void> _mergeWatchedEpisodes(List<Season> seasons) async {
    final tmdbId = widget.title.tmdbId;
    if (tmdbId == null || seasons.isEmpty) return;
    try {
      final watchStatuses = await UserLibraryService.fetchEpisodeWatchStatuses(
        tmdbId,
      );
      if (watchStatuses.isEmpty || !mounted) return;
      setState(() {
        _seasonsOverride = seasons.map((season) {
          var updated = season;
          for (final ep in season.episodes) {
            final rewatchCount = watchStatuses['${season.number}-${ep.number}'];
            if (rewatchCount == null) continue;
            updated = updated.replaceEpisode(
              ep.number,
              (e) => e.copyWith(watched: true, rewatchCount: rewatchCount),
            );
          }
          return updated;
        }).toList();
      });
    } catch (_) {
      // Decorative enhancement only — episodes still show fine without it,
      // just without real watched-status persistence.
    }
  }

  /// Logs a real activity_events row for the whole series (not the
  /// individual episode) — matches how the desktop/other-friends' feeds
  /// think about "watched"/"rated" a show. Also upserts the account's
  /// watch_records row (Stats source data).
  void _logEpisodeActivity(Episode updated) {
    final tmdbId = widget.title.tmdbId;
    if (tmdbId == null) return;
    final t = _enriched ?? widget.title;
    SocialService.logActivity(
      action: updated.rating != null
          ? SocialActivityAction.rated
          : SocialActivityAction.watched,
      tmdbId: tmdbId,
      mediaType: 'series',
      title: t.name,
      posterPath: t.posterPath,
      rating: updated.rating,
    );
    UserLibraryService.logWatched(
      tmdbId: tmdbId,
      mediaType: 'series',
      title: t.name,
      posterPath: t.posterPath,
      genres: t.genres,
      releaseYear: t.year > 0 ? t.year : null,
      rating: updated.rating,
      estimatedMinutes: updated.durationMinutes,
      status: 'watching',
    );
  }

  void _onEpisodeUpdated(Season season, Episode updated) {
    final original = season.episodes.firstWhere(
      (e) => e.number == updated.number,
    );
    final tmdbId = widget.title.tmdbId;
    if (updated.watched != original.watched) {
      if (tmdbId != null) {
        UserLibraryService.setEpisodeWatched(
          tmdbId,
          season.number,
          updated.number,
          watched: updated.watched,
        );
      }
    }
    if (updated.rewatchCount != original.rewatchCount) {
      if (tmdbId != null) {
        UserLibraryService.setEpisodeRewatchCount(
          tmdbId,
          season.number,
          updated.number,
          updated.rewatchCount,
        );
      }
    }
    setState(() {
      final base = _seasonsOverride ?? (_enriched ?? widget.title).seasons;
      _seasonsOverride = base
          .map(
            (s) => s.number == season.number
                ? s.replaceEpisode(updated.number, (_) => updated)
                : s,
          )
          .toList();
    });
  }

  /// Upserts this show's `watch_records` row with `status: 'watching'` —
  /// without this, shows progressed via the quick mark-watched controls
  /// (rather than the episode rating sheet, which already does this via
  /// [_logEpisodeActivity]) never get a `watch_records` row at all, so they
  /// can never appear in Home's Currently Watching list even though the
  /// account has clearly started them.
  void _markShowWatching() {
    final tmdbId = widget.title.tmdbId;
    if (tmdbId == null) return;
    final t = _enriched ?? widget.title;
    UserLibraryService.logWatched(
      tmdbId: tmdbId,
      mediaType: 'series',
      title: t.name,
      posterPath: t.posterPath,
      genres: t.genres,
      releaseYear: t.year > 0 ? t.year : null,
      status: 'watching',
    );
  }

  /// Marks a single episode watched — persists to this account.
  Future<void> _markEpisodeWatched(Season season, Episode episode) async {
    final tmdbId = widget.title.tmdbId;
    if (tmdbId != null) {
      try {
        await UserLibraryService.setEpisodeWatched(
          tmdbId,
          season.number,
          episode.number,
          watched: true,
        );
        _markShowWatching();
      } catch (_) {
        // Best-effort — still reflect the change locally below.
      }
    }
    if (!mounted) return;
    _onEpisodeUpdated(season, episode.copyWith(watched: true));
  }

  /// Marks every episode in [season] watched in one go — persists each in
  /// parallel, then applies the result locally.
  Future<void> _markSeasonWatched(Season season) async {
    final tmdbId = widget.title.tmdbId;
    final toMark = season.episodes.where((e) => !e.watched).toList();
    if (tmdbId != null && toMark.isNotEmpty) {
      try {
        await Future.wait(
          toMark.map(
            (e) => UserLibraryService.setEpisodeWatched(
              tmdbId,
              season.number,
              e.number,
              watched: true,
            ),
          ),
        );
        _markShowWatching();
      } catch (_) {
        // Best-effort — still reflect the change locally below.
      }
    }
    if (!mounted) return;
    setState(() {
      final base = _seasonsOverride ?? (_enriched ?? widget.title).seasons;
      _seasonsOverride = base
          .map(
            (s) => s.number != season.number
                ? s
                : Season(
                    number: s.number,
                    name: s.name,
                    episodes: s.episodes
                        .map((e) => e.copyWith(watched: true))
                        .toList(),
                  ),
          )
          .toList();
    });
  }

  /// Scans [seasons] in order for the first unwatched episode — drives the
  /// dynamic "Continue Tracking" card instead of a static mock field.
  ({Season season, Episode episode})? _findNextUnwatched(List<Season> seasons) {
    for (final season in seasons) {
      for (final ep in season.episodes) {
        if (!ep.watched) return (season: season, episode: ep);
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final t = _enriched ?? widget.title;
    final seasons = _seasonsOverride ?? t.seasons;
    return Scaffold(
      backgroundColor: AppColors.bgBase,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            TitleHeroHeader(
              title: t.name,
              metaLine:
                  '${t.year} · ${t.seasons.length} Seasons · ${t.network}',
              rating: t.rating,
              gradientSeed: t.gradientSeed,
              imageUrl: TmdbService.backdropUrl(t.backdropPath),
              posterUrl: TmdbService.posterUrl(t.posterPath),
              progress: _overallProgress(seasons),
              isFavorite: _isFavorite,
              onFavoriteToggled: _toggleFavorite,
              onMorePressed: () => showTitleActionsSheet(
                context,
                t,
                (updated) => setState(() => _enriched = updated),
              ),
            ),
            SegmentedTabBar(
              tabs: const ['Episodes', 'About'],
              activeIndex: _tab,
              onChanged: (i) => setState(() => _tab = i),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Ratings land from their own MDBList fetch after the
                    // page is already up; revealing them via [_RevealSection]
                    // animates the layout open instead of hard-popping the row
                    // in and shoving the tab content down.
                    _RevealSection(
                      visible: _ratings != null,
                      child: _ratings == null
                          ? const SizedBox.shrink()
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                RatingsRow(ratings: _ratings!),
                                const SizedBox(height: 18),
                              ],
                            ),
                    ),
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 200),
                      transitionBuilder: (child, anim) =>
                          FadeTransition(opacity: anim, child: child),
                      child: _enriching
                          ? const KeyedSubtree(
                              key: ValueKey('loading'),
                              child: _DetailLoadingSkeleton(),
                            )
                          : KeyedSubtree(
                              key: ValueKey(_tab),
                              child: _tab == 0
                                  ? _buildEpisodesTab(t, seasons)
                                  : _buildAboutTab(t),
                            ),
                    ),
                  ],
                ),
              ),
            ),
            const PushedScreenBottomNav(active: MainTab.discover),
          ],
        ),
      ),
    );
  }

  /// Watched / total across every season; null when there are no episodes
  /// (hides the header's progress bar).
  double? _overallProgress(List<Season> seasons) {
    final total = seasons.fold<int>(0, (n, s) => n + s.episodes.length);
    if (total == 0) return null;
    final watched = seasons.fold<int>(0, (n, s) => n + s.watchedCount);
    return watched / total;
  }

  Future<void> _openEpisodeSheet(TitleItem t, Season season, Episode ep) async {
    final updated = await showEpisodeActionsSheet(
      context,
      episode: ep,
      label: 'S${season.number} · E${ep.number}',
      cast: t.cast,
    );
    if (updated != null) {
      SessionStatsStore.logRating(updated.rating, null, isShow: true);
      SessionStatsStore.logReaction(updated.reaction, isShow: true);
      _logEpisodeActivity(updated);
      _onEpisodeUpdated(season, updated);
    }
  }

  void _toggleEpisodeWatched(Season season, Episode ep) {
    if (ep.watched) {
      // _onEpisodeUpdated persists the change (watched flag differs).
      _onEpisodeUpdated(season, ep.copyWith(watched: false));
    } else {
      _markEpisodeWatched(season, ep);
    }
  }

  Widget _buildEpisodesTab(TitleItem t, List<Season> seasons) {
    final unreleased = t.isUnreleased;
    final next = unreleased ? null : _findNextUnwatched(seasons);
    final total = seasons.fold<int>(0, (n, s) => n + s.episodes.length);
    final watched = seasons.fold<int>(0, (n, s) => n + s.watchedCount);
    final selected = seasons.isEmpty
        ? null
        : seasons.firstWhere(
            (s) => s.number == _expandedSeason,
            orElse: () => seasons.first,
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (unreleased) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.bgCard,
              borderRadius: BorderRadius.circular(AppSpacing.cardRadiusMax),
            ),
            child: Text(
              'COMING SOON',
              textAlign: TextAlign.center,
              style: AppTextStyles.bebas(
                fontSize: 18,
                letterSpacing: 0.1,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          const SizedBox(height: 18),
        ],
        if (!unreleased && total > 0) ...[
          _ProgressSummary(watched: watched, total: total),
          const SizedBox(height: 12),
        ],
        if (next != null) ...[
          _NextEpisodeActions(
            label: 'S${next.season.number} E${next.episode.number}',
            episodeTitle: next.episode.title,
            onMarkWatched: () => _markEpisodeWatched(next.season, next.episode),
            onDetails: () => _openEpisodeSheet(t, next.season, next.episode),
          ),
          const SizedBox(height: 22),
        ],
        if (seasons.length > 1) ...[
          SizedBox(
            height: 40,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: seasons.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final season = seasons[i];
                return _SeasonChip(
                  season: season,
                  selected: season.number == selected?.number,
                  onTap: () =>
                      setState(() => _expandedSeason = season.number),
                );
              },
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (selected != null) ...[
          Row(
            children: [
              Expanded(
                child: Text(
                  '${selected.name} · ${selected.watchedCount} of ${selected.episodes.length} watched',
                  style: AppTextStyles.dmSans(
                    fontSize: 13,
                    color: AppColors.textMuted,
                  ),
                ),
              ),
              if (!unreleased && !selected.isComplete)
                _MarkAllButton(onTap: () => _markSeasonWatched(selected)),
            ],
          ),
          const SizedBox(height: 8),
          for (final ep in selected.episodes)
            _EpisodeRow(
              episode: ep,
              isNext:
                  next != null &&
                  next.season.number == selected.number &&
                  next.episode.number == ep.number,
              onTap: unreleased ? null : () => _openEpisodeSheet(t, selected, ep),
              onToggleWatched: unreleased
                  ? null
                  : () => _toggleEpisodeWatched(selected, ep),
            ),
        ],
      ],
    );
  }

  Widget _buildAboutTab(TitleItem t) {
    return TitleAboutSection(
      overview: t.overview,
      cast: t.cast.isNotEmpty
          ? t.cast
          : t.castActorIds
                .map(MockData.actorById)
                .map(CastMember.fromMockActor)
                .toList(),
      crew: t.crew,
      genres: t.genres,
      onCastTap: (member) => _openActor(context, member),
      onCrewTap: (member) => _openActor(context, member),
    );
  }
}

/// Smoothly reveals a section that arrives asynchronously (the ratings row)
/// rather than hard-popping it into the layout and shoving the tab content
/// down. Height animates from zero and the content fades in together; while
/// [visible] is false it occupies no vertical space.
class _RevealSection extends StatelessWidget {
  final bool visible;
  final Widget child;

  const _RevealSection({required this.visible, required this.child});

  @override
  Widget build(BuildContext context) {
    return AnimatedSize(
      duration: const Duration(milliseconds: 240),
      curve: Curves.easeOutCubic,
      alignment: Alignment.topCenter,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 240),
        opacity: visible ? 1 : 0,
        child: visible
            ? child
            : const SizedBox(width: double.infinity, height: 0),
      ),
    );
  }
}

/// Shown in place of the Episodes/About tab content while TMDB's full
/// detail lookup (seasons/cast/overview) is still in flight — makes a slow
/// first open read as "loading" instead of an empty-looking page.
class _DetailLoadingSkeleton extends StatelessWidget {
  const _DetailLoadingSkeleton();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Loading details…',
          style: AppTextStyles.dmSans(fontSize: 12, color: AppColors.textMuted),
        ),
        const SizedBox(height: 12),
        const ListRowsSkeleton(
          count: 4,
          rowHeight: 64,
          padding: EdgeInsets.zero,
        ),
      ],
    );
  }
}

void _openActor(BuildContext context, CastMember member) {
  Navigator.of(context).push(
    MaterialPageRoute(
      builder: (_) => member.tmdbPersonId != null
          ? ActorScreen.real(castMember: member)
          : ActorScreen.mock(actor: MockData.actorById(member.mockActorId!)),
    ),
  );
}

class _ProgressSummary extends StatelessWidget {
  final int watched;
  final int total;

  const _ProgressSummary({required this.watched, required this.total});

  @override
  Widget build(BuildContext context) {
    final fraction = total == 0 ? 0.0 : (watched / total).clamp(0.0, 1.0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Your progress',
                style: AppTextStyles.dmSans(
                  fontSize: 13,
                  color: AppColors.textMuted,
                ),
              ),
            ),
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: '$watched',
                    style: AppTextStyles.dmSans(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  TextSpan(
                    text: ' of $total watched',
                    style: AppTextStyles.dmSans(
                      fontSize: 13,
                      color: AppColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(3),
          child: LinearProgressIndicator(
            value: fraction,
            minHeight: 6,
            backgroundColor: AppColors.progressTrack,
            valueColor: const AlwaysStoppedAnimation(AppColors.brand),
          ),
        ),
      ],
    );
  }
}

/// Primary "Mark S2 E5 watched" + a details button (rate/react/rewatch via
/// the episode sheet). Tracking only: this app never plays library titles.
class _NextEpisodeActions extends StatefulWidget {
  final String label;
  final String episodeTitle;
  final Future<void> Function() onMarkWatched;
  final VoidCallback onDetails;

  const _NextEpisodeActions({
    required this.label,
    required this.episodeTitle,
    required this.onMarkWatched,
    required this.onDetails,
  });

  @override
  State<_NextEpisodeActions> createState() => _NextEpisodeActionsState();
}

class _NextEpisodeActionsState extends State<_NextEpisodeActions> {
  bool _marking = false;

  Future<void> _handleMark() async {
    setState(() => _marking = true);
    try {
      await widget.onMarkWatched();
    } finally {
      if (mounted) setState(() => _marking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: SizedBox(
                height: 50,
                child: FilledButton.icon(
                  onPressed: _marking ? null : _handleMark,
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.brand,
                    foregroundColor: AppColors.textPrimary,
                    disabledBackgroundColor: AppColors.brand.withValues(
                      alpha: 0.5,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                    textStyle: AppTextStyles.dmSans(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  icon: _marking
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.textPrimary,
                          ),
                        )
                      : const Icon(Icons.check_rounded, size: 20),
                  label: Text('Mark ${widget.label} watched'),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Material(
              color: AppColors.bgRaised,
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: widget.onDetails,
                child: const SizedBox(
                  width: 50,
                  height: 50,
                  child: Icon(
                    Icons.star_outline_rounded,
                    color: AppColors.textPrimary,
                    semanticLabel: 'Rate or review this episode',
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          'Up next: ${widget.episodeTitle}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: AppTextStyles.dmSans(fontSize: 13, color: AppColors.textMuted),
        ),
      ],
    );
  }
}

class _SeasonChip extends StatelessWidget {
  final Season season;
  final bool selected;
  final VoidCallback onTap;

  const _SeasonChip({
    required this.season,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final fg = selected ? AppColors.bgBase : const Color(0xFFD4D4D4);
    final label = season.number == 0 ? 'Specials' : 'Season ${season.number}';
    return Semantics(
      button: true,
      selected: selected,
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: BoxDecoration(
            color: selected ? AppColors.textPrimary : AppColors.bgRaised,
            borderRadius: BorderRadius.circular(20),
          ),
          alignment: Alignment.center,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: AppTextStyles.dmSans(
                  fontSize: 14,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                  color: fg,
                ),
              ),
              if (season.isComplete && season.episodes.isNotEmpty) ...[
                const SizedBox(width: 6),
                Icon(
                  Icons.check_rounded,
                  size: 15,
                  color: selected ? const Color(0xFF047857) : AppColors.success,
                  semanticLabel: 'complete',
                ),
              ] else if (season.isInProgress) ...[
                const SizedBox(width: 6),
                Text(
                  '${season.watchedCount}/${season.episodes.length}',
                  style: AppTextStyles.dmSans(fontSize: 12, color: fg),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _MarkAllButton extends StatelessWidget {
  final VoidCallback onTap;

  const _MarkAllButton({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return TextButton.icon(
      onPressed: onTap,
      style: TextButton.styleFrom(
        foregroundColor: AppColors.brandText,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        minimumSize: const Size(0, 40),
        textStyle: AppTextStyles.dmSans(fontSize: 13, fontWeight: FontWeight.w600),
      ),
      icon: const Icon(Icons.done_all_rounded, size: 16),
      label: const Text('Mark season'),
    );
  }
}

class _EpisodeRow extends StatelessWidget {
  final Episode episode;
  final bool isNext;
  final VoidCallback? onTap;

  /// Null hides the watched toggle (unreleased show).
  final VoidCallback? onToggleWatched;

  const _EpisodeRow({
    required this.episode,
    required this.onTap,
    this.isNext = false,
    this.onToggleWatched,
  });

  @override
  Widget build(BuildContext context) {
    final watched = episode.watched;
    final stillUrl = TmdbService.stillUrl(episode.stillPath);
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Material(
        color: isNext ? AppColors.bgCard : Colors.transparent,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: SizedBox(
                    width: 120,
                    height: 68,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: PosterGradients.of(episode.number % 6),
                          ),
                        ),
                        if (stillUrl != null)
                          Opacity(
                            opacity: watched ? 0.6 : 1,
                            child: PitflixNetworkImage(
                              stillUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (context, error, stackTrace) =>
                                  const SizedBox.shrink(),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isNext
                            ? 'E${episode.number} · UP NEXT'
                            : 'E${episode.number}',
                        style: AppTextStyles.dmSans(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          letterSpacing: 12 * 0.06,
                          color: isNext
                              ? AppColors.brandText
                              : AppColors.textMuted,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        episode.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTextStyles.dmSans(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 8,
                        runSpacing: 4,
                        children: [
                          Text(
                            '${episode.durationMinutes} min',
                            style: AppTextStyles.dmSans(
                              fontSize: 12,
                              color: AppColors.textMuted,
                            ),
                          ),
                          if (episode.rating != null)
                            _MetaBadge(
                              icon: Icons.star_rounded,
                              text: '${episode.rating}',
                              color: AppColors.star,
                            ),
                          if (episode.rewatchCount > 0)
                            _MetaBadge(
                              icon: Icons.replay,
                              text: '×${episode.rewatchCount}',
                              color: AppColors.textMuted,
                            ),
                          if (episode.reaction != null)
                            Text(
                              episode.reaction!,
                              style: AppTextStyles.dmSans(
                                fontSize: 12,
                                color: AppColors.textMuted,
                              ),
                            ),
                          if (episode.favoritePerson != null)
                            _MetaBadge(
                              icon: Icons.favorite,
                              text: episode.favoritePerson!.name,
                              color: AppColors.destructive,
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (onToggleWatched != null)
                  _WatchedToggle(watched: watched, onTap: onToggleWatched!),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 36px round check on the right of an episode row; 48px tap target.
class _WatchedToggle extends StatelessWidget {
  final bool watched;
  final VoidCallback onTap;

  const _WatchedToggle({required this.watched, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      checked: watched,
      label: watched ? 'Watched, tap to unmark' : 'Mark watched',
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: SizedBox(
          width: 48,
          height: 48,
          child: Center(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 160),
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color: watched ? AppColors.success : Colors.transparent,
                shape: BoxShape.circle,
                border: watched
                    ? null
                    : Border.all(color: AppColors.textFaint, width: 2),
              ),
              child: watched
                  ? const Icon(
                      Icons.check_rounded,
                      size: 20,
                      color: AppColors.bgBase,
                    )
                  : null,
            ),
          ),
        ),
      ),
    );
  }
}

class _MetaBadge extends StatelessWidget {
  final IconData icon;
  final String text;
  final Color color;

  const _MetaBadge({
    required this.icon,
    required this.text,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: color),
        const SizedBox(width: 2),
        Text(text, style: AppTextStyles.dmSans(fontSize: 12, color: color)),
      ],
    );
  }
}
