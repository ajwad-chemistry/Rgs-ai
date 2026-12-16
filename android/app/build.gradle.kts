plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional default page URL baked into debug builds by the GitHub Action.
// The user can always override it from the in-app settings dialog.
val defaultAppUrl = (System.getenv("NAYRA_APP_URL") ?: "")
    .trim()
    .replace("\\", "\\\\")
    .replace("\"", "\\\"")

android {
    namespace = "ai.nayra.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.nayra.app"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "DEFAULT_APP_URL", "\"$defaultAppUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    // WebViewAssetLoader gives the bundled PWA a real HTTPS origin so that
    // service workers, localStorage and relative /api/ URLs behave correctly.
    implementation("androidx.webkit:webkit:1.12.1")
}
