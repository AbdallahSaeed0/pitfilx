import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Filter chip used on Discover/Search ("All | Movies | Shows").
class FilterChipPill extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const FilterChipPill({
    super.key,
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: active,
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          height: 36,
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: BoxDecoration(
            color: active ? AppColors.textPrimary : AppColors.bgRaised,
            borderRadius: BorderRadius.circular(18),
          ),
          child: Text(
            label,
            style: AppTextStyles.dmSans(
              fontSize: 14,
              fontWeight: active ? FontWeight.w600 : FontWeight.w400,
              // Active chip bg is white — needs dark text to stay legible.
              color: active ? AppColors.bgBase : const Color(0xFFD4D4D4),
            ),
          ),
        ),
      ),
    );
  }
}

/// Static pill chip used for genre tags on Title Detail / Actor screens.
class GenreChip extends StatelessWidget {
  final String label;

  const GenreChip({super.key, required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(
        color: AppColors.border,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style: AppTextStyles.dmSans(
          fontSize: 12,
          color: Colors.white.withValues(alpha: 0.65),
        ),
      ),
    );
  }
}
