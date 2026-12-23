// The app's look on Material 3: the website's colours, Inter, shapes, icons and shared components.
plugins {
    alias(libs.plugins.rentals.android.library.compose)
}

android { namespace = "com.rudnam.rentals.core.designsystem" }

dependencies {
    api(platform(libs.androidx.compose.bom))
    api(libs.androidx.compose.material3)
    api(libs.androidx.compose.ui)
}
