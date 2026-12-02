import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

// Structural rules for `lib/`. docs/architecture.md describes the layout these
// rules protect; each allowlist below is a ceiling that only shrinks.

final _lib = Directory('lib');

/// Every Dart file under `lib/` except generated l10n output, keyed by its
/// path relative to `lib/` (posix separators).
final Map<String, String> _sources = {
  for (final entity in _lib.listSync(recursive: true))
    if (entity is File &&
        entity.path.endsWith('.dart') &&
        !_relative(entity.path).startsWith('l10n/generated/'))
      _relative(entity.path): entity.readAsStringSync(),
};

String _relative(String path) =>
    path.replaceAll(r'\', '/').replaceFirst(RegExp(r'^lib/'), '');

final _directive = RegExp(
  r'''^\s*(?:import|export)\s+['"]([^'"]+)['"]''',
  multiLine: true,
);

/// Project files imported or exported by [file], as `lib/`-relative paths.
/// External packages and `dart:` libraries are returned verbatim.
List<String> _imports(String file) {
  final base = Uri.parse('file:///lib/$file');
  return [
    for (final match in _directive.allMatches(_sources[file]!))
      if (match.group(1)! case final spec)
        if (spec.startsWith('dart:'))
          spec
        else if (spec.startsWith('package:touhouonline/'))
          spec.substring('package:touhouonline/'.length)
        else if (spec.startsWith('package:'))
          spec
        else
          base.resolve(spec).path.replaceFirst('/lib/', ''),
  ];
}

bool _isProject(String spec) =>
    !spec.startsWith('dart:') && !spec.startsWith('package:');

String? _feature(String path) {
  final parts = path.split('/');
  return parts.length > 2 && parts.first == 'features' ? parts[1] : null;
}

String? _layer(String path) {
  final parts = path.split('/');
  return parts.length > 3 && parts.first == 'features' ? parts[2] : null;
}

int _lineCount(String source) => source.split('\n').length - 1;

/// Facades that existed only to re-export moved code. Importers use the
/// feature paths directly.
const _removedShims = [
  'account.dart',
  'catalog.dart',
  'game_settings.dart',
  'inbox.dart',
  'library.dart',
  'messages.dart',
  'message_highlights.dart',
  'launcher_appearance.dart',
  'launcher_background.dart',
  'launcher_language.dart',
  'launcher_prism.dart',
  'launcher_rendering.dart',
  'launcher_select.dart',
  'launcher_wallpaper.dart',
  'lobby_directory.dart',
  'room_session.dart',
];

/// Cross-feature imports of another feature's `data/` or `presentation/` that
/// predate the rule. Importer -> imported. New edges fail; each entry is
/// removed when the shared type moves to `shared/` or the dependency inverts.
const _crossFeatureAllowlist = <String, Set<String>>{
  'features/account/data/account_api.dart': {
    'features/cloud_save/data/cloud_saves.dart',
    'features/game/data/game_file_archive.dart',
    'features/th09/data/th09_replay_match.dart',
  },
  'features/account/presentation/account_relationships.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/account/presentation/account_settings_layout.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/account/presentation/account_summary.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/account/presentation/account_web_page.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/account/presentation/desktop_account_button.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/appearance/presentation/launcher_background.dart': {
    'features/game/data/game_file_picker.dart',
  },
  'features/cloud_save/data/cloud_saves.dart': {
    'features/game/data/game_file_archive.dart',
  },
  'features/cloud_save/presentation/cloud_save_page.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_session.dart',
    'features/account/presentation/account_settings_layout.dart',
    'features/game/data/game_file_archive.dart',
    'features/game/data/game_preferences.dart',
    'features/game/data/game_user_files.dart',
    'features/game/presentation/game_file_feedback.dart',
    'features/library/presentation/game_artwork.dart',
    'features/site/presentation/site_documents.dart',
  },
  'features/game/data/game_file_archive.dart': {
    'features/th09/data/th09_replay_match.dart',
  },
  'features/game/data/game_resources.dart': {
    'features/lobby/data/site_manifest.dart',
  },
  'features/game/data/game_user_files.dart': {
    'features/cloud_save/data/cloud_saves.dart',
    'features/th09/data/th09_replay_match.dart',
  },
  'features/game/presentation/game_detail.dart': {
    'features/account/presentation/account_session.dart',
    'features/library/presentation/book_state.dart',
    'features/library/presentation/favorite_button.dart',
    'features/library/presentation/game_artwork.dart',
    'features/site/presentation/site_documents.dart',
  },
  'features/game/presentation/game_friends.dart': {
    'features/account/presentation/account_session.dart',
    'features/account/presentation/profile_identity.dart',
    'features/site/presentation/site_documents.dart',
  },
  'features/game/presentation/game_import_dialog.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/game/presentation/game_launcher.dart': {
    'features/library/presentation/game_play_history.dart',
  },
  'features/game/presentation/game_settings_controller.dart': {
    'features/room/presentation/room_session.dart',
  },
  'features/game/presentation/game_settings_page.dart': {
    'features/appearance/presentation/launcher_preferences.dart',
    'features/room/presentation/room_session.dart',
  },
  'features/inbox/presentation/announcement_controller.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/announcement_entry.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_avatar.dart',
  },
  'features/inbox/presentation/announcement_list.dart': {
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/conversation_controller.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/conversation_page_view.dart': {
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/conversation_pane.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_avatar.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/inbox_controller.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/inbox_list.dart': {
    'features/account/presentation/account_avatar.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/message_highlights.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_session.dart',
  },
  'features/inbox/presentation/message_preview.dart': {
    'features/account/data/account_api.dart',
  },
  'features/inbox/presentation/message_sign_in.dart': {
    'features/site/presentation/site_documents.dart',
  },
  'features/inbox/presentation/messages_page.dart': {
    'features/appearance/presentation/launcher_background.dart',
  },
  'features/library/presentation/book_sidebar.dart': {
    'features/appearance/presentation/launcher_background.dart',
    'features/lobby/presentation/lobby_selection.dart',
  },
  'features/library/presentation/game_card.dart': {
    'features/appearance/presentation/launcher_background.dart',
  },
  'features/library/presentation/game_row.dart': {
    'features/appearance/presentation/launcher_background.dart',
  },
  'features/lobby/presentation/lobby_page.dart': {
    'features/account/presentation/account_session.dart',
    'features/appearance/presentation/launcher_background.dart',
    'features/game/data/replay_manager.dart',
    'features/game/presentation/game_launcher.dart',
    'features/library/presentation/book_sidebar.dart',
    'features/library/presentation/book_state.dart',
    'features/library/presentation/game_artwork.dart',
    'features/library/presentation/game_row.dart',
    'features/network/presentation/network_check_dialog.dart',
    'features/room/presentation/room_options_fields.dart',
    'features/site/presentation/site_documents.dart',
    'features/th09/presentation/th09_rating_feed.dart',
  },
  'features/lobby/presentation/lobby_room_card.dart': {
    'features/account/presentation/account_avatar.dart',
    'features/account/presentation/account_session.dart',
    'features/library/presentation/game_artwork.dart',
    'features/th09/presentation/th09_player_card.dart',
  },
  'features/room/presentation/room_chat_pane.dart': {
    'features/appearance/presentation/launcher_preferences.dart',
  },
  'features/room/presentation/room_page.dart': {
    'features/account/presentation/account_avatar.dart',
    'features/account/presentation/account_session.dart',
    'features/account/presentation/profile_identity.dart',
    'features/appearance/presentation/launcher_background.dart',
    'features/appearance/presentation/launcher_preferences.dart',
    'features/game/data/game_preferences.dart',
    'features/game/data/touch_preferences.dart',
    'features/game/presentation/game_launcher.dart',
    'features/game/presentation/game_settings_page.dart',
    'features/library/presentation/game_artwork.dart',
    'features/lobby/presentation/lobby_directory.dart',
    'features/site/presentation/site_documents.dart',
    'features/th09/presentation/th09_player_card.dart',
    'features/th09/presentation/th09_rating_feed.dart',
  },
  'features/room/presentation/room_panel.dart': {
    'features/appearance/presentation/launcher_background.dart',
  },
  'features/room/presentation/room_quick_picker.dart': {
    'features/appearance/presentation/launcher_preferences.dart',
  },
  'features/site/presentation/site_navigation.dart': {
    'features/account/presentation/account_session.dart',
    'features/account/presentation/account_summary.dart',
    'features/appearance/presentation/launcher_appearance.dart',
    'features/appearance/presentation/launcher_language.dart',
    'features/appearance/presentation/launcher_preferences.dart',
  },
  'features/th09/presentation/th09_duel_replay_list.dart': {
    'features/account/data/account_api.dart',
    'features/game/data/replay_manager.dart',
    'features/game/presentation/game_launcher.dart',
  },
  'features/th09/presentation/th09_player_card.dart': {
    'features/account/data/account_api.dart',
    'features/account/presentation/account_avatar.dart',
    'features/account/presentation/profile_identity.dart',
    'features/site/presentation/site_documents.dart',
  },
  'features/th09/presentation/th09_rating_feed.dart': {
    'features/account/presentation/account_session.dart',
  },
};

/// Domain files that still import Flutter. `Game.load` reads the bundled
/// catalog through `rootBundle`; the catalog loader moves to `data/` and
/// `BookCategory` icons and labels move to `presentation/`.
const _domainFlutterAllowlist = {'shared/domain/game.dart'};

/// Presentation files that still use `dart:io` (cookies and file pickers in
/// widgets) before those calls move to `data/`.
const _presentationDartIoAllowlist = {
  'features/account/presentation/account_session.dart',
  'features/account/presentation/account_web_page.dart',
  'features/appearance/presentation/launcher_background.dart',
  'features/game/presentation/game_files_panel.dart',
  'features/game/presentation/game_launcher.dart',
  'features/game/presentation/game_settings_page.dart',
};

/// Files outside `core/network` and `features/*/data` that construct HTTP or
/// WebSocket clients directly.
const _clientConstructionAllowlist = <String>{};

/// Files over 400 lines, with their current line count as the ceiling. A file
/// may shrink, never grow. Once a file is at or below 400 lines it leaves this
/// list. Any file not listed must stay within 400 lines.
const _sizeCeilings = <String, int>{
  'core/network/network_diagnostics.dart': 500,
  'features/account/data/account_api.dart': 861,
  'features/account/presentation/account_web_page.dart': 452,
  'features/cloud_save/presentation/cloud_save_page.dart': 862,
  'features/game/data/game_user_files.dart': 854,
  'features/game/data/replay_manager.dart': 504,
  'features/game/domain/game_progress_catalog.dart': 867,
  'features/game/presentation/game_clear_matrix.dart': 670,
  'features/game/presentation/game_detail.dart': 740,
  'features/game/presentation/game_settings_page.dart': 660,
  'features/game/presentation/game_spell_archive.dart': 663,
  'features/game/presentation/gamepad_settings.dart': 415,
  'features/game/presentation/touch_layout_editor.dart': 890,
  'features/game/presentation/touch_layout_preview.dart': 441,
  'features/lobby/presentation/lobby_controller.dart': 406,
  'features/lobby/presentation/lobby_page.dart': 1109,
  'features/room/presentation/room_controller.dart': 611,
  'features/room/presentation/room_page.dart': 1162,
  'features/site/presentation/site_navigation.dart': 430,
};

void main() {
  test('main.dart stays a bootstrap entry', () {
    expect(_lineCount(_sources['main.dart']!), lessThanOrEqualTo(150));
  });

  test('removed export shims stay removed', () {
    for (final shim in _removedShims) {
      expect(_sources.containsKey(shim), isFalse, reason: 'lib/$shim');
    }
  });

  test('prism_ui stays removed', () {
    final offenders = [
      for (final file in _sources.keys)
        if (_imports(file)
            .any((target) => target.startsWith('package:prism_ui/')))
          file,
    ];
    expect(offenders, isEmpty);
  });

  test('no file only re-exports other files', () {
    const generatedBarrels = {'l10n/strings.dart'};
    final barrels = [
      for (final entry in _sources.entries)
        if (!generatedBarrels.contains(entry.key) &&
            entry.value
                .split('\n')
                .map((line) => line.trim())
                .where((line) => line.isNotEmpty && !line.startsWith('//'))
                .every((line) => line.startsWith('export ')))
          entry.key,
    ];
    expect(barrels, isEmpty);
  });

  test('tests live in feature folders', () {
    final loose = [
      for (final entity in Directory('test').listSync())
        if (entity is File &&
            entity.path.endsWith('_test.dart') &&
            !entity.path.endsWith('architecture_test.dart'))
          entity.path,
    ];
    expect(loose, isEmpty);
  });

  test('core does not import features', () {
    final offenders = [
      for (final file in _sources.keys)
        if (file.startsWith('core/'))
          for (final target in _imports(file))
            if (_isProject(target) && target.startsWith('features/'))
              '$file -> $target',
    ];
    expect(offenders, isEmpty);
  });

  test('shared does not import features', () {
    final offenders = [
      for (final file in _sources.keys)
        if (file.startsWith('shared/'))
          for (final target in _imports(file))
            if (_isProject(target) && target.startsWith('features/'))
              '$file -> $target',
    ];
    expect(offenders, isEmpty);
  });

  test('features only import another feature through domain', () {
    final used = <String, Set<String>>{};
    final offenders = <String>[];
    for (final file in _sources.keys) {
      final feature = _feature(file);
      if (feature == null) continue;
      for (final target in _imports(file)) {
        if (!_isProject(target)) continue;
        final other = _feature(target);
        if (other == null || other == feature) continue;
        if (_layer(target) == 'domain') continue;
        if (_crossFeatureAllowlist[file]?.contains(target) ?? false) {
          used.putIfAbsent(file, () => {}).add(target);
        } else {
          offenders.add('$file -> $target');
        }
      }
    }
    expect(offenders, isEmpty);
    final stale = [
      for (final entry in _crossFeatureAllowlist.entries)
        for (final target in entry.value)
          if (!(used[entry.key]?.contains(target) ?? false))
            '${entry.key} -> $target',
    ];
    expect(
      stale,
      isEmpty,
      reason: 'Remove resolved entries from the allowlist',
    );
  });

  test('domain layers stay pure Dart', () {
    final offenders = [
      for (final file in _sources.keys)
        if ((_layer(file) == 'domain' || file.startsWith('shared/domain/')) &&
            !_domainFlutterAllowlist.contains(file))
          for (final target in _imports(file))
            if (target.startsWith('package:flutter/') ||
                target.startsWith('package:dio/') ||
                target.startsWith('package:shared_preferences/') ||
                target == 'dart:io' ||
                target == 'dart:ui')
              '$file -> $target',
    ];
    expect(offenders, isEmpty);
  });

  test('presentation does not reach transport or storage', () {
    final offenders = [
      for (final file in _sources.keys)
        if (_layer(file) == 'presentation')
          for (final target in _imports(file))
            if (target.startsWith('package:dio/') ||
                target.startsWith('package:shared_preferences/') ||
                target.startsWith('package:flutter_secure_storage/') ||
                target == 'dart:io' &&
                    !_presentationDartIoAllowlist.contains(file) ||
                _isProject(target) &&
                    _layer(target) == 'data' &&
                    _feature(target) != _feature(file) &&
                    !(_crossFeatureAllowlist[file]?.contains(target) ?? false))
              '$file -> $target',
    ];
    expect(offenders, isEmpty);
  });

  test('platform clients are built in core and data', () {
    final offenders = [
      for (final entry in _sources.entries)
        if (!entry.key.startsWith('core/network/') &&
            _layer(entry.key) != 'data' &&
            !_clientConstructionAllowlist.contains(entry.key) &&
            RegExp(r'\b(HttpClient\(|WebSocket\.connect\(|Dio\()')
                .hasMatch(entry.value))
          entry.key,
    ];
    expect(offenders, isEmpty);
  });

  test('lib root only keeps main.dart', () {
    final loose = [
      for (final file in _sources.keys)
        if (!file.contains('/')) file,
    ];
    expect(loose, ['main.dart']);
  });

  test('dio and shared_preferences stay behind core', () {
    final dio = [
      for (final file in _sources.keys)
        if (!file.startsWith('core/network/') &&
            _layer(file) != 'data' &&
            _imports(file).any((t) => t.startsWith('package:dio/')))
          file,
    ];
    final storage = [
      for (final file in _sources.keys)
        if (!file.startsWith('core/storage/') &&
            _imports(file).any(
              (t) =>
                  t.startsWith('package:shared_preferences/') ||
                  t.startsWith('package:flutter_secure_storage/'),
            ))
          file,
    ];
    expect(dio, isEmpty);
    expect(storage, isEmpty);
  });

  test('files stay within their size ceiling', () {
    final offenders = <String>[];
    for (final entry in _sources.entries) {
      final lines = _lineCount(entry.value);
      final ceiling = _sizeCeilings[entry.key] ?? 400;
      if (lines > ceiling) offenders.add('${entry.key}: $lines > $ceiling');
    }
    expect(offenders, isEmpty);
    final stale = [
      for (final entry in _sizeCeilings.entries)
        if (!_sources.containsKey(entry.key) ||
            _lineCount(_sources[entry.key]!) <= 400)
          entry.key,
    ];
    expect(
      stale,
      isEmpty,
      reason: 'Drop files at or under 400 lines from the ceiling list',
    );
  });
}
