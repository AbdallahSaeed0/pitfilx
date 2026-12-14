import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import 'circle_icon_button.dart';
import 'poster_gradients.dart';
import 'pitflix_network_image.dart';

/// Backdrop hero used by Title Detail (series & movie): dark gradient
/// placeholder, back/more circular buttons, title, and meta line + rating.
class TitleHeroHeader extends StatelessWidget {
  final String title;
  final String metaLine;
  final double rating;
  final int gradientSeed;
  final String?
  imageUrl; // real TMDB backdrop; falls back to the gradient on null/error
  final String? posterUrl; // small corner thumbnail; hidden if null
  final double height;
  final VoidCallback? onMorePressed;

  /// Null hides the favorite button entirely (still loading which list it
  /// belongs to); non-null shows a filled/outline heart reflecting state.
  final bool? isFavorite;
  final VoidCallback? onFavoriteToggled;

  /// 0.0-1.0 overall watch progress (e.g. episodes watched / total for a
  /// series); null hides the bar entirely (movies, or series with no
  /// episode data yet).
  final double? progress;

  const TitleHeroHeader({
    super.key,
    required this.title,
    required this.metaLine,
    required this.rating,
    required this.gradientSeed,
    this.imageUrl,
    this.posterUrl,
    this.height = 290,
    this.onMorePressed,
    this.isFavorite,
    this.onFavoriteToggled,
    this.progress,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: height,
      width: double.infinity,
      child: Stack(
        fit: StackFit.expand,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: PosterGradients.of(gradientSeed),
            ),
          ),
          if (imageUrl != null)
            PitflixNetworkImage(
              imageUrl!,
              fit: BoxFit.cover,
              errorBuilder: (context, error, stackTrace) =>
                  const SizedBox.shrink(),
              // Nothing while it loads, so the gradient underneath shows through — same effect the
              // old loadingBuilder had.
              placeholder: const SizedBox.shrink(),
            ),
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.bottomCenter,
                end: Alignment.topCenter,
                colors: [
                  AppColors.bgBase.withValues(alpha: 1),
                  AppColors.bgBase.withValues(alpha: 0.7),
                  AppColors.bgBase.withValues(alpha: 0),
                ],
                stops: const [0, 0.4, 0.85],
              ),
            ),
          ),
          Positioned(
            top: 14,
            left: 16,
            child: CircleIconButton(
              icon: Icons.arrow_back_ios_new,
              onTap: () => Navigator.of(context).pop(),
            ),
          ),
          Positioned(
            top: 14,
            right: 16,
            child: Row(
              children: [
                if (isFavorite != null) ...[
                  CircleIconButton(
                    icon: isFavorite! ? Icons.favorite : Icons.favorite_border,
                    onTap: onFavoriteToggled,
                  ),
                  const SizedBox(width: 8),
                ],
                CircleIconButton(icon: Icons.more_horiz, onTap: onMorePressed),
              ],
            ),
          ),
          Positioned(
            left: 20,
            right: 20,
            bottom: 16,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                if (posterUrl != null) ...[
                  ClipRRect(
                    borderRadius: BorderRadius.circular(
                      AppSpacing.posterRadius,
                    ),
                    child: SizedBox(
                      width: 84,
                      height: 126,
                      child: PitflixNetworkImage(
                        posterUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stackTrace) =>
                            const SizedBox.shrink(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 14),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTextStyles.bebas(
                          fontSize: 40,
                          letterSpacing: 0.01,
                        ).copyWith(height: 0.95),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              metaLine,
                              overflow: TextOverflow.ellipsis,
                              style: AppTextStyles.dmSans(
                                fontSize: 13,
                                color: const Color(0xFFB5B5B5),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.bgRaised,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.star_rounded,
                                  size: 13,
                                  color: AppColors.star,
                                ),
                                const SizedBox(width: 3),
                                Text(
                                  '$rating',
                                  style: AppTextStyles.dmSans(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      if (progress != null) ...[
                        const SizedBox(height: 8),
                        Container(
                          height: 4,
                          clipBehavior: Clip.antiAlias,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(2),
                          ),
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              const ColoredBox(color: AppColors.progressTrack),
                              Align(
                                alignment: Alignment.centerLeft,
                                child: FractionallySizedBox(
                                  widthFactor: progress!.clamp(0.0, 1.0),
                                  child: const ColoredBox(
                                    color: AppColors.brand,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
