plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.medicalcompanion.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.medicalcompanion.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 4
        versionName = "1.3"
        // The app shows the live website; all app logic stays on the server.
        buildConfigField("String", "APP_URL", "\"https://medical-companion-ten.vercel.app\"")
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with the local debug key so the APK installs directly (no Play Store).
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.biometric:biometric:1.1.0")
}
