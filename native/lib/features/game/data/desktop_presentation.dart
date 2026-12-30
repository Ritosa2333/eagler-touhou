import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show VoidCallback;

/// One interactive desktop launch. Older programs never announce support,
/// so their exit status remains authoritative.
class DesktopPresentation {
  DesktopPresentation(this.run, this._onFirstFrame);

  final String run;
  final VoidCallback? _onFirstFrame;
  final _done = Completer<void>();
  bool _opened = false;
  bool _presented = false;

  bool get cancelled => _opened && !_presented;

  void _finish() {
    if (!_done.isCompleted) _done.complete();
  }

  void _receive(String line) {
    if (!_opened) {
      _opened = line == 'EAGLER_PRESENT $run open';
    } else if (!_presented && line == 'EAGLER_PRESENT $run first') {
      _presented = true;
      _finish();
      _onFirstFrame?.call();
    }
  }

  StreamSubscription<String> observe(
    Stream<List<int>> output,
    void Function(Object) onError,
  ) => output
      .transform(const Utf8Decoder(allowMalformed: true))
      .transform(const LineSplitter())
      .listen(_receive, onDone: _finish, onError: onError);

  // exitCode can overtake the final stdout write. A helper may inherit the
  // pipe, so allow buffered receipts to arrive but never join the helper.
  Future<void> drain() =>
      _done.future.timeout(const Duration(milliseconds: 100), onTimeout: () {});
}
