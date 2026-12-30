enum GameLaunchStatus {
  started,

  /// Closed before the first frame, or backed out before Android reported exit.
  cancelled,
  nativeRuntimeUnavailable,
}
