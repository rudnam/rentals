// Signing in: email and password, a new account, Google (in the phone's browser), and the demo.
plugins {
    alias(libs.plugins.rentals.android.feature)
}

android { namespace = "com.rudnam.rentals.feature.signin" }

dependencies {
    implementation(libs.androidx.browser)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.navigation.testing)
}
