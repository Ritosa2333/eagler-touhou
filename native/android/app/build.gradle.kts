import groovy.json.JsonSlurper
import java.security.MessageDigest

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val catalogFile = layout.projectDirectory.file("../../../common/android/assets/android-runtimes.json")
@Suppress("UNCHECKED_CAST")
val runtimeCatalog = JsonSlurper().parseText(providers.fileContents(catalogFile).asText.get()) as Map<String, Any?>
@Suppress("UNCHECKED_CAST")
val androidRuntimes = runtimeCatalog.getValue("runtimes") as Map<String, Map<String, Any?>>
val roomDeps = providers.gradleProperty("eaglerAndroidRoomDeps")
    .orElse(providers.gradleProperty("eaglerTh09RoomDeps"))

val selectedAbis = providers.gradleProperty("target-platform").orElse("android-arm64").get()
    .split(",").mapNotNull { when (it) {
        "android-arm64" -> "arm64-v8a"
        "android-x64" -> "x86_64"
        else -> null
    } }.toSet()
require(selectedAbis.isNotEmpty()) { "Native runtimes support android-arm64 and android-x64" }
val runtimes = providers.gradleProperty("eaglerAndroidPorts")
    .orElse(runtimeCatalog.getValue("defaultRuntime") as String).get().split(",")
require(runtimes.all { it in androidRuntimes }) { "Unsupported Android runtime" }

val roomManifests = androidRuntimes.filterValues { it.getValue("room") != "none" }
    .mapValues { (runtime, entry) ->
        val property = "eagler${runtime.replaceFirstChar { it.uppercaseChar() }}RoomManifest"
        val manifest = providers.gradleProperty(property).orNull?.let { layout.projectDirectory.file(it) }
        require(manifest == null || runtime in runtimes) { "$property requires the $runtime runtime" }
        require(entry.getValue("room") != "required" || runtime !in runtimes || manifest != null) {
            "$runtime requires $property"
        }
        manifest
    }

// Each CMake cache only tracks the notices and room files it generated.
// Reusing another selection's directory can ship stale files on switching back.
val assetKey = MessageDigest.getInstance("SHA-256").apply {
    update(selectedAbis.sorted().joinToString(",").toByteArray())
    update(runtimes.joinToString(",", prefix = "/").toByteArray())
    for ((runtime, manifest) in roomManifests) {
        if (manifest == null) continue
        val contents = providers.fileContents(manifest).asBytes.orNull
            ?: error("Missing Android room manifest for $runtime at ${manifest.asFile}")
        update("/$runtime/${contents.size}/".toByteArray())
        update(contents)
    }
}.digest().take(12).joinToString("") { "%02x".format(it) }
val runtimeAssets = layout.buildDirectory.dir("generated/native-runtime-assets/$assetKey")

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
            abiFilters.clear()
            abiFilters.addAll(selectedAbis)
        }
        externalNativeBuild { cmake {
            arguments.addAll(listOf("-DEAGLER_ANDROID_PORT=${runtimes.joinToString(";")}", "-DBUILD_TESTING=OFF", "-DANDROID_STL=c++_shared", "-DEAGLER_ANDROID_ASSET_DIR=${runtimeAssets.get().asFile.absolutePath}"))
            // Keep local source paths opt-in and use the CMake names.
            val localInputs = listOf(
                "TH98PORT_DIR", "FETCHCONTENT_SOURCE_DIR_ZLIB", "TH03_SOURCE",
                "TH04_EMULATORS_SOURCE", "TH04_DOSBOX_X_SOURCE",
                "WABT_ROOT", "SIMDE_INCLUDE_DIR", "TH20_EMCC", "TH20_EMXX",
            )
            for (name in localInputs) {
                providers.gradleProperty(name).orNull?.takeIf { it.isNotBlank() }?.let { path ->
                    arguments.add("-D$name=${file(path).absolutePath}")
                }
            }
            for ((runtime, manifest) in roomManifests) {
                arguments.add("-DEAGLER_ANDROID_${runtime.uppercase()}_ROOM_MANIFEST=${manifest?.asFile?.absolutePath.orEmpty()}")
            }
            if (roomManifests.values.any { it != null }) {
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
