// The example feature: a list of notes, added and deleted offline too. Copy it for a feature of your own.
plugins {
    alias(libs.plugins.rentals.android.feature)
}

android { namespace = "com.rudnam.rentals.feature.notes" }

dependencies {
    testImplementation(libs.robolectric)
}
