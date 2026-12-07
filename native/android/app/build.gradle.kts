plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val runtimeAssets=layout.buildDirectory.dir("generated/native-runtime-assets")
val swappyExperiment=providers.gradleProperty("eaglerAndroidSwappy").orElse("OFF").get().equals("ON",ignoreCase=true)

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
        if(swappyExperiment) assets.srcDir("../../../common/android/assets")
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
            arguments.addAll(listOf("-DEAGLER_ANDROID_PORT=th10", "-DBUILD_TESTING=OFF", "-DEAGLER_ANDROID_ASSET_DIR=${runtimeAssets.get().asFile.absolutePath}"))
            arguments.add("-DEAGLER_ANDROID_SWAPPY_EXPERIMENT=${if(swappyExperiment) "ON" else "OFF"}")
            targets.add("th10")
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
