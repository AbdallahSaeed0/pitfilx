import 'dart:typed_data';

import 'package:photo_manager/photo_manager.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../models/my_device_folder.dart';
import '../models/my_device_video.dart';
import '../services/my_device_favorites_store.dart';
import '../services/my_device_media_edit.dart';
import '../services/my_device_resume_store.dart';
import '../services/my_device_scanner.dart';
import '../theme/app_theme.dart';
import '../widgets/widgets.dart';
import 'my_device_player_screen.dart';

class MyDeviceFolderVideosScreen extends StatefulWidget {
  final MyDeviceFolder folder;

  const MyDeviceFolderVideosScreen({super.key, required this.folder});

  @override
  State<MyDeviceFolderVideosScreen> createState() =>
      _MyDeviceFolderVideosScreenState();
}

class _MyDeviceFolderVideosScreenState
    extends State<MyDeviceFolderVideosScreen> {
  List<MyDeviceVideo>? _videos;
  String? _error;
  final Set<String> _selectedIds = {};

  bool get _selecting => _selectedIds.isNotEmpty;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _toggleSelected(String id) {
    setState(() {
      if (_selectedIds.contains(id)) {
        _selectedIds.remove(id);
      } else {
        _selectedIds.add(id);
      }
    });
  }

  void _clearSelection() => setState(_selectedIds.clear);

  bool get _allSelected =>
      _videos != null &&
      _videos!.isNotEmpty &&
      _selectedIds.length == _videos!.length;

  void _toggleSelectAll() {
    setState(() {
      if (_allSelected) {
        _selectedIds.clear();
      } else {
        _selectedIds
          ..clear()
          ..addAll(_videos!.map((v) => v.id));
      }
    });
  }

  List<MyDeviceVideo> get _selectedVideos => [
    for (final v in _videos ?? const <MyDeviceVideo>[])
      if (_selectedIds.contains(v.id)) v,
  ];

  Future<void> _shareSelected() async {
    final paths = await Future.wait(
      _selectedVideos.map((v) => v.resolveFilePath()),
    );
    final files = [
      for (final path in paths)
        if (path != null) XFile(path),
    ];
    if (files.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("Couldn't find those files to share.")),
      );
      return;
    }
    await SharePlus.instance.share(ShareParams(files: files));
  }

  Future<void> _moveSelected() async {
    final ids = _selectedIds.toList();
    final currentPath = _videos?.isNotEmpty == true
        ? _videos!.first.asset.relativePath
        : null;
    final target = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A1A),
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => _MoveToFolderSheet(
        count: ids.length,
        currentFolderId: widget.folder.id,
        currentRelativePath: currentPath,
      ),
    );
    if (target == null || !mounted) return;
    try {
      final moved = await MyDeviceMediaEdit.moveVideos(ids, target);
      if (!mounted) return;
      _selectedIds.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Moved $moved video${moved == 1 ? '' : 's'} to ${_folderLabel(target)}',
          ),
        ),
      );
      MyDeviceScanner.rescan();
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Couldn't move: $e")));
    }
  }

  Future<void> _deleteSelected() async {
    final count = _selectedIds.length;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.bgCard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          'Delete Videos',
          style: AppTextStyles.bebas(
            fontSize: 20,
            letterSpacing: 0.1,
            color: AppColors.destructive,
          ),
        ),
        content: Text(
          'This permanently deletes $count video${count == 1 ? '' : 's'} from your device. This cannot be undone.',
          style: AppTextStyles.dmSans(
            fontSize: 13,
            color: AppColors.textSecondary,
            height: 1.4,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(
              'Cancel',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(
              'Delete',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppColors.destructive,
              ),
            ),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final ids = _selectedIds.toList();
    try {
      await PhotoManager.editor.deleteWithIds(ids);
      MyDeviceFavoritesStore.favoriteIds.value = {
        ...MyDeviceFavoritesStore.favoriteIds.value,
      }..removeAll(ids);
      _selectedIds.clear();
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Couldn't delete: $e")));
    }
  }

  Future<void> _load() async {
    setState(() {
      _error = null;
      _videos = null;
    });
    try {
      final videos = await MyDeviceScanner.videosForFolder(widget.folder.id);
      if (!mounted) return;
      setState(() => _videos = videos);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_selecting,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _selecting) _clearSelection();
      },
      child: Scaffold(
        backgroundColor: AppColors.bgBase,
        body: SafeArea(
          child: Column(
            children: [
              _selecting ? _selectionHeader() : _folderHeader(),
              Expanded(child: _body()),
              if (_selecting)
                _SelectionActionBar(
                  onShare: _shareSelected,
                  onMove: _moveSelected,
                  onDelete: _deleteSelected,
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _folderHeader() {
    final count = _videos?.length;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 20, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _RoundButton(
            icon: Icons.arrow_back_ios_new_rounded,
            semanticLabel: 'Back to My Device',
            onTap: () => Navigator.of(context).pop(),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 14, 0, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'My Device / ${widget.folder.name}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTextStyles.dmSans(
                    fontSize: 12,
                    color: AppColors.textMuted,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  widget.folder.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppTextStyles.bebas(
                    fontSize: 44,
                    letterSpacing: 0.01,
                  ).copyWith(height: 0.95),
                ),
                if (count != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    '$count video${count == 1 ? '' : 's'} · long-press to select',
                    style: AppTextStyles.dmSans(
                      fontSize: 13,
                      color: AppColors.textMuted,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _selectionHeader() {
    return Container(
      padding: const EdgeInsets.fromLTRB(8, 10, 16, 10),
      decoration: const BoxDecoration(
        color: AppColors.bgCard,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        children: [
          IconButton(
            onPressed: _clearSelection,
            tooltip: 'Exit selection',
            icon: const Icon(Icons.close_rounded, color: AppColors.textPrimary),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: Text(
              '${_selectedIds.length} selected',
              style: AppTextStyles.dmSans(
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          OutlinedButton(
            onPressed: _toggleSelectAll,
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.textPrimary,
              side: const BorderSide(color: AppColors.borderInput),
              shape: const StadiumBorder(),
              minimumSize: const Size(0, 40),
              textStyle: AppTextStyles.dmSans(
                fontSize: 13,
                fontWeight: FontWeight.w600,
              ),
            ),
            child: Text(_allSelected ? 'Clear' : 'Select all'),
          ),
        ],
      ),
    );
  }

  Widget _body() {
    if (_error != null) {
      return ErrorRetry(
        message: "Couldn't load videos: $_error",
        onRetry: _load,
      );
    }
    if (_videos == null) {
      return const Center(
        child: CircularProgressIndicator(color: AppColors.accent),
      );
    }
    if (_videos!.isEmpty) {
      return const EmptyState(
        icon: Icons.movie_outlined,
        message: 'No videos in this folder.',
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(12, 16, 12, 24),
      itemCount: _videos!.length,
      separatorBuilder: (_, _) => const SizedBox(height: 4),
      itemBuilder: (context, i) => _VideoRow(
        video: _videos![i],
        allVideos: _videos!,
        index: i,
        onChanged: _load,
        selecting: _selecting,
        selected: _selectedIds.contains(_videos![i].id),
        onToggleSelected: () => _toggleSelected(_videos![i].id),
      ),
    );
  }
}

class _VideoRow extends StatelessWidget {
  final MyDeviceVideo video;
  final List<MyDeviceVideo> allVideos;
  final int index;

  /// Reloads the folder's video list — called after a rename (title changes)
  /// or delete (row disappears entirely).
  final VoidCallback onChanged;

  final bool selecting;
  final bool selected;
  final VoidCallback onToggleSelected;

  const _VideoRow({
    required this.video,
    required this.allVideos,
    required this.index,
    required this.onChanged,
    required this.selecting,
    required this.selected,
    required this.onToggleSelected,
  });

  String _formatDuration(Duration d) {
    final hours = d.inHours;
    final minutes = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return hours > 0 ? '$hours:$minutes:$seconds' : '$minutes:$seconds';
  }

  String _formatSize(int? bytes) {
    if (bytes == null) return '';
    if (bytes < 1024 * 1024) return '${(bytes / 1024).round()} KB';
    if (bytes < 1024 * 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }

  Future<void> _openMenu(BuildContext context) async {
    final action = await showModalBottomSheet<_VideoAction>(
      context: context,
      backgroundColor: AppColors.bgCard,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (context) => _VideoActionsSheet(video: video),
    );
    if (action == null || !context.mounted) return;
    switch (action) {
      case _VideoAction.favorite:
        MyDeviceFavoritesStore.toggle(video.id);
      case _VideoAction.share:
        await _share();
      case _VideoAction.rename:
        await _rename(context);
      case _VideoAction.info:
        await _showInfo(context);
      case _VideoAction.delete:
        await _delete(context);
    }
  }

  Future<void> _share() async {
    final path = await video.resolveFilePath();
    if (path == null) return;
    await SharePlus.instance.share(ShareParams(files: [XFile(path)]));
  }

  Future<void> _rename(BuildContext context) async {
    final controller = TextEditingController(text: video.title);
    final newName = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.bgCard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          'Rename',
          style: AppTextStyles.bebas(fontSize: 20, letterSpacing: 0.1),
        ),
        content: TextField(
          controller: controller,
          autofocus: true,
          style: AppTextStyles.dmSans(fontSize: 14),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: AppColors.bgBase,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(8),
              borderSide: BorderSide.none,
            ),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 10,
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(
              'Cancel',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(controller.text.trim()),
            child: Text(
              'Rename',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppColors.accent,
              ),
            ),
          ),
        ],
      ),
    );
    if (newName == null || newName.isEmpty || newName == video.title) return;
    if (!context.mounted) return;
    try {
      await MyDeviceMediaEdit.renameVideo(video.id, newName);
      onChanged();
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Couldn't rename: $e")));
    }
  }

  Future<void> _showInfo(BuildContext context) async {
    final path = await video.resolveFilePath();
    final sizeBytes = await video.resolveFileSizeBytes();
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.bgCard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          'Info',
          style: AppTextStyles.bebas(fontSize: 20, letterSpacing: 0.1),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _InfoRow(label: 'Name', value: video.title),
            _InfoRow(label: 'Duration', value: _formatDuration(video.duration)),
            _InfoRow(label: 'Size', value: _formatSize(sizeBytes)),
            _InfoRow(
              label: 'Modified',
              value:
                  '${video.modifiedAt.year}-${video.modifiedAt.month.toString().padLeft(2, '0')}-${video.modifiedAt.day.toString().padLeft(2, '0')}',
            ),
            _InfoRow(label: 'Path', value: path ?? 'Unavailable'),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(
              'Close',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _delete(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.bgCard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          'Delete Video',
          style: AppTextStyles.bebas(
            fontSize: 20,
            letterSpacing: 0.1,
            color: AppColors.destructive,
          ),
        ),
        content: Text(
          'This permanently deletes "${video.title}" from your device. This cannot be undone.',
          style: AppTextStyles.dmSans(
            fontSize: 13,
            color: AppColors.textSecondary,
            height: 1.4,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(
              'Cancel',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(
              'Delete',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppColors.destructive,
              ),
            ),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    try {
      // PhotoManager.editor.deleteWithIds handles the Android scoped-storage
      // consent flow itself (system confirmation on API 30+, a
      // RecoverableSecurityException prompt on 29) — unlike rename, which
      // needed a hand-rolled native channel since photo_manager has no
      // rename API. See MyDeviceMediaEdit's doc comment.
      await PhotoManager.editor.deleteWithIds([video.id]);
      MyDeviceFavoritesStore.favoriteIds.value = {
        ...MyDeviceFavoritesStore.favoriteIds.value,
      }..remove(video.id);
      onChanged();
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Couldn't delete: $e")));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? const Color(0xFF1E1630) : Colors.transparent,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: selecting
            ? onToggleSelected
            : () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => MyDevicePlayerScreen(
                    videos: allVideos,
                    initialIndex: index,
                  ),
                ),
              ),
        onLongPress: selecting ? null : onToggleSelected,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
          child: Row(
            children: [
              if (selecting) ...[
                _SelectCircle(selected: selected),
                const SizedBox(width: 12),
              ],
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 120,
                  height: 68,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      _VideoThumbnail(assetId: video.id),
                      Positioned(
                        right: 6,
                        bottom: 6,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xCC0A0A0A),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            _formatDuration(video.duration),
                            style: AppTextStyles.dmSans(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      _ResumeBar(video: video),
                      ValueListenableBuilder<Set<String>>(
                        valueListenable: MyDeviceFavoritesStore.favoriteIds,
                        builder: (context, favorites, _) {
                          if (!favorites.contains(video.id)) {
                            return const SizedBox.shrink();
                          }
                          return const Positioned(
                            top: 4,
                            left: 4,
                            child: Icon(
                              Icons.star_rounded,
                              size: 16,
                              color: AppColors.star,
                            ),
                          );
                        },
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
                      video.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: AppTextStyles.dmSans(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    FutureBuilder<int?>(
                      future: video.resolveFileSizeBytes(),
                      builder: (context, snapshot) {
                        final label = _formatSize(snapshot.data);
                        if (label.isEmpty) return const SizedBox.shrink();
                        return Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(
                            label,
                            style: AppTextStyles.dmSans(
                              fontSize: 12,
                              color: AppColors.textMuted,
                            ),
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ),
              if (!selecting)
                IconButton(
                  onPressed: () => _openMenu(context),
                  tooltip: 'Video options',
                  icon: const Icon(
                    Icons.more_vert,
                    color: AppColors.textMuted,
                    size: 20,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Thin accent bar along a thumbnail's bottom edge for a video with a saved
/// resume position (MyDeviceResumeStore — local prefs only).
class _ResumeBar extends StatelessWidget {
  final MyDeviceVideo video;

  const _ResumeBar({required this.video});

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Duration?>(
      future: MyDeviceResumeStore.loadPosition(video.id),
      builder: (context, snapshot) {
        final pos = snapshot.data;
        final total = video.duration.inMilliseconds;
        if (pos == null || total <= 0 || pos.inMilliseconds <= 0) {
          return const SizedBox.shrink();
        }
        return Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Align(
            alignment: Alignment.centerLeft,
            child: FractionallySizedBox(
              widthFactor: (pos.inMilliseconds / total).clamp(0.0, 1.0),
              child: Container(height: 3, color: AppColors.brand),
            ),
          ),
        );
      },
    );
  }
}

class _SelectCircle extends StatelessWidget {
  final bool selected;

  const _SelectCircle({required this.selected});

  @override
  Widget build(BuildContext context) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 140),
      width: 26,
      height: 26,
      decoration: BoxDecoration(
        color: selected ? AppColors.brand : Colors.transparent,
        shape: BoxShape.circle,
        border: selected
            ? null
            : Border.all(color: AppColors.textFaint, width: 2),
      ),
      child: selected
          ? const Icon(Icons.check_rounded, size: 16, color: AppColors.textPrimary)
          : null,
    );
  }
}

class _RoundButton extends StatelessWidget {
  final IconData icon;
  final String semanticLabel;
  final VoidCallback onTap;

  const _RoundButton({
    required this.icon,
    required this.semanticLabel,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: semanticLabel,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          width: 44,
          height: 44,
          decoration: const BoxDecoration(
            color: AppColors.bgRaised,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, size: 20, color: AppColors.textPrimary),
        ),
      ),
    );
  }
}

/// Bottom bar while selecting: Share / Move to folder / Delete.
class _SelectionActionBar extends StatelessWidget {
  final VoidCallback onShare;
  final VoidCallback onMove;
  final VoidCallback onDelete;

  const _SelectionActionBar({
    required this.onShare,
    required this.onMove,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    Widget action(
      IconData icon,
      String label,
      VoidCallback onTap, {
      bool destructive = false,
    }) {
      final fg = destructive ? const Color(0xFFFCA5A5) : AppColors.textPrimary;
      return Expanded(
        child: Material(
          color: destructive ? const Color(0xFF3A1616) : AppColors.bgRaised,
          borderRadius: BorderRadius.circular(16),
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: onTap,
            child: SizedBox(
              height: 60,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(icon, size: 20, color: fg),
                  const SizedBox(height: 4),
                  Text(
                    label,
                    style: AppTextStyles.dmSans(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: fg,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      margin: const EdgeInsets.fromLTRB(12, 6, 12, 10),
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: const Color(0xFF1A1A1A),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: const Color(0xFF2E2E2E)),
      ),
      child: Row(
        children: [
          action(Icons.share_outlined, 'Share', onShare),
          const SizedBox(width: 6),
          action(Icons.drive_file_move_outline, 'Move to folder', onMove),
          const SizedBox(width: 6),
          action(
            Icons.delete_outline_rounded,
            'Delete',
            onDelete,
            destructive: true,
          ),
        ],
      ),
    );
  }
}

/// "My Device/Anime/" → "Anime".
String _folderLabel(String relativePath) {
  final parts = relativePath.split('/').where((p) => p.isNotEmpty).toList();
  return parts.isEmpty ? relativePath : parts.last;
}

/// Picks where to move the selected videos: another My Device folder (by its
/// MediaStore RELATIVE_PATH) or a new folder beside the current one. Pops
/// the chosen relative path ("Movies/Anime/"), or null.
class _MoveToFolderSheet extends StatefulWidget {
  final int count;
  final String currentFolderId;
  final String? currentRelativePath;

  const _MoveToFolderSheet({
    required this.count,
    required this.currentFolderId,
    required this.currentRelativePath,
  });

  @override
  State<_MoveToFolderSheet> createState() => _MoveToFolderSheetState();
}

class _MoveToFolderSheetState extends State<_MoveToFolderSheet> {
  List<({String name, String path})>? _targets;

  @override
  void initState() {
    super.initState();
    _loadTargets();
  }

  Future<void> _loadTargets() async {
    final folders = MyDeviceScanner.folders.value
        .where((f) => f.id != widget.currentFolderId && f.firstVideoId != null)
        .toList();
    final paths = await Future.wait(
      folders.map((f) async {
        final asset = await AssetEntity.fromId(f.firstVideoId!);
        return asset?.relativePath;
      }),
    );
    final seen = <String>{};
    final targets = <({String name, String path})>[];
    for (var i = 0; i < folders.length; i++) {
      final path = paths[i];
      if (path == null || path.isEmpty || path == widget.currentRelativePath) {
        continue;
      }
      if (!seen.add(path)) continue;
      targets.add((name: folders[i].name, path: path));
    }
    if (mounted) setState(() => _targets = targets);
  }

  Future<void> _newFolder() async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: AppColors.bgCard,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          'New folder',
          style: AppTextStyles.bebas(fontSize: 22, letterSpacing: 0.04),
        ),
        content: TextField(
          controller: controller,
          autofocus: true,
          style: AppTextStyles.dmSans(fontSize: 14),
          decoration: InputDecoration(
            hintText: 'Folder name',
            isDense: true,
            filled: true,
            fillColor: AppColors.bgBase,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide.none,
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(
              'Cancel',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(controller.text.trim()),
            child: Text(
              'Create',
              style: AppTextStyles.dmSans(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppColors.brandText,
              ),
            ),
          ),
        ],
      ),
    );
    final clean = name?.replaceAll(RegExp(r'[\\/:*?"<>|]'), '').trim();
    if (clean == null || clean.isEmpty || !mounted) return;
    // Beside the current folder (same parent), or under Movies/ when the
    // current folder's location is unknown.
    final current = widget.currentRelativePath;
    var parent = 'Movies/';
    if (current != null) {
      final parts = current.split('/').where((p) => p.isNotEmpty).toList();
      if (parts.length > 1) {
        parent = '${parts.sublist(0, parts.length - 1).join('/')}/';
      } else if (parts.length == 1) {
        parent = '${parts.first}/';
      }
    }
    Navigator.of(context).pop('$parent$clean/');
  }

  @override
  Widget build(BuildContext context) {
    final targets = _targets;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                decoration: BoxDecoration(
                  color: AppColors.textFaint,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Move ${widget.count == 1 ? '1 video' : '${widget.count} videos'} to…',
              style: AppTextStyles.dmSans(
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              'Files are moved on your phone storage',
              style: AppTextStyles.dmSans(fontSize: 13, color: AppColors.textMuted),
            ),
            const SizedBox(height: 10),
            if (targets == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.brand),
                ),
              )
            else
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(context).size.height * 0.5,
                ),
                child: ListView(
                  shrinkWrap: true,
                  children: [
                    for (final t in targets)
                      ListTile(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                        leading: Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color: AppColors.bgRaised,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(
                            Icons.folder_outlined,
                            size: 20,
                            color: Color(0xFFD4D4D4),
                          ),
                        ),
                        title: Text(
                          t.name,
                          style: AppTextStyles.dmSans(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        subtitle: Text(
                          t.path,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTextStyles.dmSans(
                            fontSize: 12,
                            color: AppColors.textMuted,
                          ),
                        ),
                        onTap: () => Navigator.of(context).pop(t.path),
                      ),
                  ],
                ),
              ),
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: OutlinedButton.icon(
                onPressed: _newFolder,
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.textPrimary,
                  side: const BorderSide(color: AppColors.textFaint),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                  textStyle: AppTextStyles.dmSans(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                icon: const Icon(Icons.create_new_folder_outlined, size: 20),
                label: const Text('New folder'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  final String label;
  final String value;

  const _InfoRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: AppTextStyles.dmSans(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: AppColors.textMuted,
            ),
          ),
          Text(
            value,
            style: AppTextStyles.dmSans(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }
}

enum _VideoAction { favorite, share, rename, info, delete }

class _VideoActionsSheet extends StatelessWidget {
  final MyDeviceVideo video;

  const _VideoActionsSheet({required this.video});

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ValueListenableBuilder<Set<String>>(
              valueListenable: MyDeviceFavoritesStore.favoriteIds,
              builder: (context, favorites, _) {
                final isFavorite = favorites.contains(video.id);
                return _ActionTile(
                  icon: isFavorite ? Icons.star : Icons.star_border,
                  label: isFavorite
                      ? 'Remove from Favorites'
                      : 'Add to Favorites',
                  onTap: () => Navigator.of(context).pop(_VideoAction.favorite),
                );
              },
            ),
            _ActionTile(
              icon: Icons.share_outlined,
              label: 'Share',
              onTap: () => Navigator.of(context).pop(_VideoAction.share),
            ),
            _ActionTile(
              icon: Icons.edit_outlined,
              label: 'Rename',
              onTap: () => Navigator.of(context).pop(_VideoAction.rename),
            ),
            _ActionTile(
              icon: Icons.info_outline,
              label: 'Info',
              onTap: () => Navigator.of(context).pop(_VideoAction.info),
            ),
            _ActionTile(
              icon: Icons.delete_outline,
              label: 'Delete',
              destructive: true,
              onTap: () => Navigator.of(context).pop(_VideoAction.delete),
            ),
          ],
        ),
      ),
    );
  }
}

class _ActionTile extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool destructive;

  const _ActionTile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.destructive = false,
  });

  @override
  Widget build(BuildContext context) {
    final color = destructive ? AppColors.destructive : AppColors.textPrimary;
    return ListTile(
      leading: Icon(icon, color: color, size: 20),
      title: Text(
        label,
        style: AppTextStyles.dmSans(
          fontSize: 14,
          fontWeight: FontWeight.w500,
          color: color,
        ),
      ),
      onTap: onTap,
    );
  }
}

class _VideoThumbnail extends StatelessWidget {
  final String assetId;

  const _VideoThumbnail({required this.assetId});

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Uint8List?>(
      future: _loadThumbnail(assetId),
      builder: (context, snapshot) {
        final bytes = snapshot.data;
        if (bytes == null) {
          return const ColoredBox(
            color: AppColors.avatarBg,
            child: Icon(
              Icons.movie_outlined,
              color: AppColors.textFaint,
              size: 18,
            ),
          );
        }
        return Image.memory(bytes, fit: BoxFit.cover);
      },
    );
  }

  static Future<Uint8List?> _loadThumbnail(String assetId) async {
    final asset = await AssetEntity.fromId(assetId);
    return asset?.thumbnailDataWithSize(const ThumbnailSize(200, 200));
  }
}
