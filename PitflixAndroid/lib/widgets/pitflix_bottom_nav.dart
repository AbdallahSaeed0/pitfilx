import 'package:flutter/material.dart';
import '../services/my_device_settings.dart';
import '../theme/app_theme.dart';

enum MainTab { home, discover, stats, profile, myDevice }

class PitflixBottomNav extends StatelessWidget {
  final MainTab active;
  final ValueChanged<MainTab> onChanged;

  const PitflixBottomNav({
    super.key,
    required this.active,
    required this.onChanged,
  });

  static const _items = [
    (tab: MainTab.home, label: 'Home', icon: Icons.home_outlined),
    (tab: MainTab.discover, label: 'Discover', icon: Icons.explore_outlined),
    (tab: MainTab.stats, label: 'Stats', icon: Icons.bar_chart_rounded),
    (tab: MainTab.profile, label: 'Profile', icon: Icons.person_outline_rounded),
  ];

  static const _myDeviceItem = (
    tab: MainTab.myDevice,
    label: 'My Device',
    icon: Icons.smartphone_outlined,
  );

  @override
  Widget build(BuildContext context) {
    // My Device only ever appears once the user has opted in via Settings —
    // see MyDeviceSettings' doc comment. Reactive so toggling it in Settings
    // shows/hides the tab immediately without needing to relaunch.
    return ValueListenableBuilder<bool>(
      valueListenable: MyDeviceSettings.enabled,
      builder: (context, myDeviceEnabled, _) {
        final items = [
          ..._items,
          if (myDeviceEnabled) _myDeviceItem,
        ];
        final safeBottom = MediaQuery.of(context).padding.bottom;
        // Floating pill ("Cinematic Noir" redesign). Still sits in the
        // Scaffold's bottomNavigationBar slot rather than overlaying the
        // body, so no screen's bottom padding has to change.
        return Container(
          color: AppColors.bgBase,
          padding: EdgeInsets.fromLTRB(12, 6, 12, 10 + safeBottom),
          child: Container(
            height: AppSpacing.bottomNavHeight,
            decoration: BoxDecoration(
              color: const Color(0xFF161616),
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              children: [
                for (final item in items)
                  Expanded(
                    child: Semantics(
                      button: true,
                      selected: item.tab == active,
                      label: item.label,
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => onChanged(item.tab),
                        child: _NavItem(
                          icon: item.icon,
                          label: item.label,
                          active: item.tab == active,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }
}


class _NavItem extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;

  const _NavItem({
    required this.icon,
    required this.label,
    required this.active,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      mainAxisSize: MainAxisSize.min,
      children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
          width: 48,
          height: 30,
          decoration: BoxDecoration(
            color: active ? AppColors.brand : Colors.transparent,
            borderRadius: BorderRadius.circular(15),
          ),
          child: Icon(
            icon,
            size: 21,
            color: active ? AppColors.textPrimary : AppColors.iconInactive,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.fade,
          softWrap: false,
          style: AppTextStyles.navLabel(active: active),
        ),
      ],
    );
  }
}
