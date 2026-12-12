plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val runtimeAssets=layout.buildDirectory.dir("generated/native-runtime-assets")
val th09RoomManifest = providers.gradleProperty("eaglerTh09RoomManifest")
val th10mpRoomManifest = providers.gradleProperty("eaglerTh10mpRoomManifest")
val roomDeps = providers.gradleProperty("eaglerAndroidRoomDeps")
    .orElse(providers.gradleProperty("eaglerTh09RoomDeps"))

android {
    testBuildType="release"
    namespace = "com.touhouonline.touhouonline"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = "28.2.13676358"

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets.getByName("main") {
        java.srcDir("../../../common/android/sdl3/java")
        assets.srcDir("../../../common/fonts")
        assets.srcDir(runtimeAssets.get().asFile)
    }
    externalNativeBuild {
        cmake {
            path = file("../../../common/android/CMakeLists.txt")
            version = "3.31.6"
            buildStagingDirectory = file(providers.gradleProperty("eaglerCxxBuildDir").orElse("${rootProject.layout.buildDirectory.get()}/cxx").get())
        }
    }
    defaultConfig {
        testInstrumentationRunner="com.touhouonline.touhouonline.NativeGameDiagnostics"
        minSdk = flutter.minSdkVersion
        ndk {
            val requested = providers.gradleProperty("target-platform").orElse("android-arm64").get().split(",")
            abiFilters.clear()
            abiFilters.addAll(requested.mapNotNull { when (it) {
                "android-arm64" -> "arm64-v8a"
                "android-x64" -> "x86_64"
                else -> null
            } })
            require(abiFilters.isNotEmpty()) { "Native runtimes support android-arm64 and android-x64" }
        }
        externalNativeBuild { cmake {
            val runtimes = providers.gradleProperty("eaglerAndroidPorts").orElse("th10").get().split(",")
            require(runtimes.all { it in setOf("th08", "th09", "th10", "th10mp") }) { "Unsupported Android runtime" }
            arguments.addAll(listOf("-DEAGLER_ANDROID_PORT=${runtimes.joinToString(";")}", "-DBUILD_TESTING=OFF", "-DANDROID_STL=c++_shared", "-DEAGLER_ANDROID_ASSET_DIR=${runtimeAssets.get().asFile.absolutePath}"))
            val roomManifestPath = th09RoomManifest.orNull?.let { file(it).absolutePath }
            arguments.add("-DEAGLER_ANDROID_TH09_ROOM_MANIFEST=${roomManifestPath.orEmpty()}")
            val th10mpManifestPath = th10mpRoomManifest.orNull?.let { file(it).absolutePath }
            arguments.add("-DEAGLER_ANDROID_TH10MP_ROOM_MANIFEST=${th10mpManifestPath.orEmpty()}")
            if (roomManifestPath != null) {
                require("th09" in runtimes) { "th09 room identity requires its runtime" }
            }
            if ("th10mp" in runtimes) {
                require(th10mpManifestPath != null) { "th10mp requires its room identity" }
            }
            if (roomManifestPath != null || "th10mp" in runtimes) {
                require(roomDeps.isPresent) { "Android multiplayer requires its shared native dependencies" }
                arguments.add("-DEAGLER_ANDROID_ROOM_DEPS=${file(roomDeps.get()).absolutePath}")
            }
            targets.addAll(runtimes.map { if (it == "th10mp") "th10-mp" else it })
        } }

        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.touhouonline.touhouonline"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.

        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            // Flutter's NDK download stub adds its own build type. This App
            // builds a real runtime, using the same configuration from CLI/IDE.
            externalNativeBuild.cmake.arguments.removeAll {
                it.startsWith("-DCMAKE_BUILD_TYPE=") || it=="-Wno-dev" || it=="--no-warn-unused-cli"
            }
            externalNativeBuild.cmake.arguments.add("-DCMAKE_BUILD_TYPE=RelWithDebInfo")
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// CMake writes the pinned SDK license files before asset packaging.
androidComponents.onVariants { variant ->
    val suffix=variant.name.replaceFirstChar { it.uppercaseChar() }
    tasks.configureEach {
        if(name=="merge${suffix}Assets") dependsOn("externalNativeBuild${suffix}")
    }
}
