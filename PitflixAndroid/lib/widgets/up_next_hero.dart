import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import '../models/title_item.dart';
import '../services/tmdb_service.dart';
import '../services/user_library_service.dart';
import '../theme/app_theme.dart';
import 'poster_gradients.dart';

/// Full-bleed "Up Next" hero at the top of Home's Shows tab ("Cinematic
/// Noir" redesign): the most recently watched show's backdrop, its next
/// episode and overall progress, with a one-tap "Mark watched".
///
/// Tracking only — this app never plays library titles (only My Device
/// plays local files), so there is deliberately no Play/Resume here.
class UpNextHero extends StatefulWidget {
  final TitleItem item;
  final int? nextSeason;
  final int? nextEpisode;

  /// Total/watched episode counts for the progress line; [watchedCount] may
  /// be known before [totalEpisodes] (which needs a TMDB call).
  final int watchedCount;
  final int? totalEpisodes;

  final VoidCallback onOpen;

  const UpNextHero({
    super.key,
    required this.item,
    required this.nextSeason,
    required this.nextEpisode,
    required this.watchedCount,
    required this.totalEpisodes,
    required this.onOpen,
  });

  static const double height = 400;

  @override
  State<UpNextHero> createState() => _UpNextHeroState();
}

class _UpNextHeroState extends State<UpNextHero> {
  String? _backdropUrl;
  bool _marking = false;

  @override
  void initState() {
    super.initState();
    _resolveBackdrop();
  }

  @override
  void didUpdateWidget(UpNextHero old) {
    super.didUpdateWidget(old);
    if (old.item.tmdbId != widget.item.tmdbId ||
        old.item.backdropPath != widget.item.backdropPath) {
      _backdropUrl = null;
      _resolveBackdrop();
    }
  }

  Future<void> _resolveBackdrop() async {
    // A custom backdrop the account picked wins over TMDB's.
    final custom = TmdbService.backdropUrl(widget.item.backdropPath);
    if (custom != null) {
      setState(() => _backdropUrl = custom);
      return;
    }
    final id = widget.item.tmdbId;
    if (id == null) return;
    final path = await TmdbService.fetchShowBackdropPath(id);
    if (!mounted || widget.item.tmdbId != id) return;
    final url = TmdbService.backdropUrl(path);
    if (url != null) setState(() => _backdropUrl = url);
  }

  String? get _episodeLabel {
    final s = widget.nextSeason, e = widget.nextEpisode;
    if (s == null || e == null) return null;
    return 'S$s · E$e';
  }

  Future<void> _markWatched() async {
    final id = widget.item.tmdbId;
    final s = widget.nextSeason, e = widget.nextEpisode;
    if (id == null || s == null || e == null || _marking) return;
    setState(() => _marking = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await UserLibraryService.setEpisodeWatched(id, s, e, watched: true);
      messenger.showSnackBar(
        SnackBar(
          content: Text('Marked S$s E$e of ${widget.item.name} watched'),
          action: SnackBarAction(
            label: 'Undo',
            onPressed: () => UserLibraryService.setEpisodeWatched(
              id,
              s,
              e,
              watched: false,
            ),
          ),
        ),
      );
    } catch (_) {
      messenger.showSnackBar(
        const SnackBar(content: Text("Couldn't mark that episode. Try again.")),
      );
    } finally {
      if (mounted) setState(() => _marking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final total = widget.totalEpisodes;
    final progress = (total != null && total > 0)
        ? (widget.watchedCount / total).clamp(0.0, 1.0)
        : null;
    final progressText = total != null
        ? '${widget.watchedCount} of $total episodes watched'
        : '${widget.watchedCount} episodes watched';
    final label = _episodeLabel;

    return GestureDetector(
      onTap: widget.onOpen,
      child: SizedBox(
        height: UpNextHero.height,
        child: Stack(
          fit: StackFit.expand,
          children: [
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: PosterGradients.of(widget.item.gradientSeed),
              ),
            ),
            if (_backdropUrl != null)
              CachedNetworkImage(
                imageUrl: _backdropUrl!,
                fit: BoxFit.cover,
                alignment: Alignment.topCenter,
                fadeInDuration: const Duration(milliseconds: 200),
                errorWidget: (_, _, _) => const SizedBox.shrink(),
                placeholder: (_, _) => const SizedBox.shrink(),
              ),
            // Scrim: keeps the title/buttons readable over any backdrop and
            // fades the image into the page background.
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    Color(0x000A0A0A),
                    Color(0x330A0A0A),
                    Color(0xE60A0A0A),
                    AppColors.bgBase,
                  ],
                  stops: [0, 0.35, 0.78, 1],
                ),
              ),
            ),
            Positioned(
              left: AppSpacing.screenPadding,
              right: AppSpacing.screenPadding,
              bottom: 8,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    label == null ? 'UP NEXT' : 'UP NEXT · $label',
                    style: AppTextStyles.dmSans(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 12 * 0.12,
                      color: const Color(0xFFD4D4D4),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    widget.item.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AppTextStyles.bebas(
                      fontSize: 52,
                      letterSpacing: 0.01,
                    ).copyWith(height: 0.92),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    progressText,
                    style: AppTextStyles.dmSans(
                      fontSize: 14,
                      color: const Color(0xFFD4D4D4),
                    ),
                  ),
                  if (progress != null) ...[
                    const SizedBox(height: 10),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(2),
                      child: LinearProgressIndicator(
                        value: progress,
                        minHeight: 4,
                        backgroundColor: Colors.white.withValues(alpha: 0.2),
                        valueColor: const AlwaysStoppedAnimation(
                          AppColors.brand,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: FilledButton.icon(
                            onPressed: (label == null || _marking)
                                ? null
                                : _markWatched,
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.brand,
                              foregroundColor: AppColors.textPrimary,
                              disabledBackgroundColor: AppColors.brand
                                  .withValues(alpha: 0.5),
                              disabledForegroundColor: AppColors.textPrimary
                                  .withValues(alpha: 0.7),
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
                            label: Text(
                              label == null
                                  ? 'All caught up'
                                  : 'Mark ${label.replaceAll(' · ', ' ')} watched',
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Material(
                        color: Colors.white.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(14),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: widget.onOpen,
                          child: const SizedBox(
                            width: 48,
                            height: 48,
                            child: Icon(
                              Icons.info_outline_rounded,
                              color: AppColors.textPrimary,
                              semanticLabel: 'Show details',
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
