// The server's API (the API table in the repository's README.md): requests, answers, and signing them in as the app.
plugins {
    alias(libs.plugins.rentals.android.library)
    alias(libs.plugins.rentals.hilt)
    alias(libs.plugins.kotlin.serialization)
}

/**
 * The server the app talks to: rentals.server in gradle.properties, or
 * -Prentals.server=https://… for another (a local server, say).
 */
val server: String = providers.gradleProperty("rentals.server").orNull ?: error("rentals.server is missing from gradle.properties")

android {
    namespace = "com.rudnam.rentals.core.network"
    buildFeatures.buildConfig = true
    defaultConfig {
        buildConfigField("String", "SERVER", "\"${server.trimEnd('/')}\"")
    }
}

dependencies {
    api(project(":core:model"))
    implementation(project(":core:datastore"))
    implementation(libs.kotlinx.coroutines.android)
    api(libs.kotlinx.serialization.json)
    api(libs.retrofit.core)
    implementation(libs.retrofit.kotlinx.serialization)
    api(libs.okhttp)
    implementation(libs.androidx.core.ktx)
}
