import 'package:touhouonline/shared/domain/game.dart';

const quickChatVolumeKey = 'launcher.quick-chat-volume';

/// Relay access shared by the lobby directory and room sessions.
typedef RoomRelay = ({
  Uri endpoint,
  Uri origin,
  String member,
  Map<String, Game> products,
});

bool validRoomCode(String code) => RegExp(r'^[0-9]{4,8}$').hasMatch(code);

enum RoomMovement {
  normal,
  touch,
  cheat;

  static RoomMovement? parse(Object? value) => switch (value) {
    'normal' => normal,
    'touch' => touch,
    'cheat' => cheat,
    _ => null,
  };
}

final _invisible = RegExp(
  r'[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]',
);

/// Strips invisible control characters, trims and caps a Relay-provided label.
String cleanLabel(Object? value, int limit) => value is String
    ? String.fromCharCodes(
        value.replaceAll(_invisible, '').trim().runes.take(limit),
      )
    : '';
