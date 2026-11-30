import 'package:dio/dio.dart';

/// Shared transport defaults for launcher HTTP clients.
///
/// Callers decide the response type and timeout. The client never follows
/// redirects implicitly: account endpoints treat every non-2xx status as an
/// application error with a server code.
Dio createLauncherDio({Duration connectTimeout = const Duration(seconds: 10)}) {
  return Dio(
    BaseOptions(
      connectTimeout: connectTimeout,
      followRedirects: false,
      validateStatus: (_) => true,
    ),
  );
}
