enum GameLaunchStatus {
  started,

  /// The user backed out before the Android game could report an exit.
  cancelled,
  nativeRuntimeUnavailable,
}
