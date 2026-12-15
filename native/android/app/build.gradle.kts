import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val runtimeAssets=layout.buildDirectory.dir("generated/native-runtime-assets")
val catalogFile = layout.projectDirectory.file("../../../common/android/assets/android-runtimes.json")
@Suppress("UNCHECKED_CAST")
val runtimeCatalog = JsonSlurper().parseText(providers.fileContents(catalogFile).asText.get()) as Map<String, Any?>
@Suppress("UNCHECKED_CAST")
val androidRuntimes = runtimeCatalog.getValue("runtimes") as Map<String, Map<String, Any?>>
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
        assets.srcDir(catalogFile.asFile.parentFile)
        assets.srcDir(runtimeAssets.get().asFile)
    }
    sourceSets.getByName("test").resources.srcDir(catalogFile.asFile.parentFile)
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
            val runtimes = providers.gradleProperty("eaglerAndroidPorts")
                .orElse(runtimeCatalog.getValue("defaultRuntime") as String).get().split(",")
            require(runtimes.all { it in androidRuntimes }) { "Unsupported Android runtime" }
            require(runtimes.distinct().size == runtimes.size) { "Duplicate Android runtime" }
            arguments.addAll(listOf("-DEAGLER_ANDROID_PORT=${runtimes.joinToString(";")}", "-DBUILD_TESTING=OFF", "-DANDROID_STL=c++_shared", "-DEAGLER_ANDROID_ASSET_DIR=${runtimeAssets.get().asFile.absolutePath}"))
            var withRooms = false
            for ((runtime, entry) in androidRuntimes) {
                val room = entry.getValue("room") as String
                val property = "eagler${runtime.replaceFirstChar { it.uppercaseChar() }}RoomManifest"
                val manifestPath = providers.gradleProperty(property).orNull?.let { file(it).absolutePath }
                if (room == "none") {
                    require(manifestPath == null) { "$runtime does not support rooms" }
                    continue
                }
                require(room == "optional" || room == "required") { "Invalid room policy for $runtime" }
                require(manifestPath == null || runtime in runtimes) { "$property requires the $runtime runtime" }
                require(room != "required" || runtime !in runtimes || manifestPath != null) {
                    "$runtime requires $property"
                }
                arguments.add("-DEAGLER_ANDROID_${runtime.uppercase()}_ROOM_MANIFEST=${manifestPath.orEmpty()}")
                withRooms = withRooms || manifestPath != null
            }
            if (withRooms) {
                require(roomDeps.isPresent) { "Android multiplayer requires its shared native dependencies" }
                arguments.add("-DEAGLER_ANDROID_ROOM_DEPS=${file(roomDeps.get()).absolutePath}")
            }
            targets.addAll(runtimes.map { androidRuntimes.getValue(it).getValue("target") as String })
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

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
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
