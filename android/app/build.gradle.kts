plugins {
    alias(libs.plugins.rentals.android.application)
    alias(libs.plugins.compose)
    alias(libs.plugins.rentals.hilt)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.roborazzi)
}

android {
    namespace = "com.rudnam.rentals"

    defaultConfig {
        applicationId = "com.rudnam.rentals"
        // Every release needs a higher versionCode: the app offers a build with a higher one as
        // an update. build.sh sets it from version.sh (one above the published APK); the number
        // here is the floor.
        versionCode = (System.getenv("RENTALS_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("RENTALS_VERSION_NAME") ?: "1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    androidResources {
        // English and Japanese, nothing else: Android's per-app language lists only these.
        generateLocaleConfig = true
    }

    // Signed with keystore/rentals.jks (git-ignored, see README.md); build.sh passes its
    // passwords in from keystore/keystore.properties. Without them, release builds come out unsigned.
    signingConfigs {
        // The key for pull-request previews ("Rentals Preview", beside the real app): kept in
        // the repo with a plain password because it protects nothing, so every CI build is signed
        // alike and installs over the last one without losing the sign-in.
        create("preview") {
            storeFile = rootProject.file("preview.jks")
            keyAlias = "preview"
            storePassword = "android"
            keyPassword = "android"
        }
        create("release") {
            storeFile = rootProject.file("keystore/rentals.jks")
            keyAlias = "rentals"
            storePassword = System.getenv("RENTALS_KEYSTORE_PASSWORD")
            keyPassword = System.getenv("RENTALS_KEY_PASSWORD")
        }
    }

    buildTypes {
        // A debug build installs beside the real app, as "Rentals Preview" (src/debug), so it
        // can be tried without uninstalling anything. It talks to the same server.
        debug {
            applicationIdSuffix = ".preview"
        }
        release {
            if (System.getenv("RENTALS_KEYSTORE_PASSWORD") != null) signingConfig = signingConfigs.getByName("release")
            // R8: shrinks, optimizes and obfuscates. The libraries bring their own keep rules.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        // What CI builds for a pull request: the release build (a debuggable Compose app is
        // several times slower), installed beside the real app as "Rentals Preview", signed
        // with the preview key.
        create("preview") {
            initWith(getByName("release"))
            applicationIdSuffix = ".preview"
            signingConfig = signingConfigs.getByName("preview")
            matchingFallbacks += "release"
        }
    }

    // The preview's name and the rest of src/debug's resources.
    sourceSets.getByName("preview").res.srcDir("src/debug/res")

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":core:model"))
    implementation(project(":core:data"))
    implementation(project(":core:datastore"))
    implementation(project(":core:designsystem"))
    implementation(project(":core:ui"))
    implementation(project(":feature:signin"))
    implementation(project(":feature:notes"))

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.hilt.lifecycle.viewmodel.compose)
    implementation(libs.kotlinx.serialization.json)
    // The outbox's worker is made by Hilt (RentalsApplication).
    implementation(libs.androidx.work.runtime)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

    testImplementation(project(":core:testing"))
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.robolectric)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
