# SDL registers native methods and finds Java callbacks by exact names.
# Keep the SDK package as one contract, including callbacks absent from Java call sites.
-keep class org.libsdl.app.** { *; }
# The release test runner calls this shared dependency across the APK boundary.
-keep class androidx.tracing.** { *; }
