# Android app

The Android app is a native app (Kotlin, Jetpack Compose, Material 3, following Android's recommended architecture): signing in, and the notes example. It talks to the same API as the website (`web/`), which stays for browsers; nothing of the website is inside the app.

- Package `com.rudnam.rentals`, which can't change once the app is published. `scripts/new-app.sh` renames it for a new app.
- It talks to https://rentals.rudnam.com (`rentals.server` in `gradle.properties`, or `-Prentals.server=…`).
- App changes reach phones only with a new build. Server changes reach them at once, so keep the API compatible with the last release and with older builds still in use: add fields and endpoints; don't rename or remove them.
- Signing key: `keystore/rentals.jks` (alias `rentals`), with its passwords in `keystore/keystore.properties`. The folder is git-ignored and exists only on the owner's machine and in the `android-release` GitHub environment. **Back it up somewhere safe**: without it, no update installs over the app.

## Build

You need JDK 21 (`JAVA_HOME`) and the Android SDK (`ANDROID_HOME`; `build.sh` uses `~/Android/Sdk` if it's unset).

```sh
./android/build.sh            # android/rentals.aab (Play Store) and android/rentals.apk
./android/build.sh install    # and install the APK on the phone plugged in (USB debugging on)
```

It runs the unit tests, then builds both files and signs them with the key.

While working on the app, open `android/` in Android Studio, or `cd android && ./gradlew installDebug`. A debug build needs no signing key. It installs beside the real app as **Rentals Preview** (`com.rudnam.rentals.preview`) and talks to the same server. `./gradlew installPreview` installs the same thing as a release build (R8, not debuggable), which runs as fast as the real app; a debuggable Compose app is several times slower.

To run it against `./preview.sh` in the emulator: `./gradlew installDebug -Prentals.server=http://10.0.2.2:8081` (10.0.2.2 is this machine as the emulator sees it), with a debug-only network security config that allows plain HTTP to 10.0.2.2 (in `app/src/debug`; don't commit it). Sign in as the preview user.

### Tests and CI

```sh
cd android && ./gradlew testDebugUnitTest                                   # every module's tests, on the JVM
cd android && ./gradlew :feature:notes:testDebugUnitTest --tests '*Notes*'  # one module, some tests
cd android && ./gradlew testDebugUnitTest -Proborazzi.test.record=true      # and draw every screen
```

The tests are ViewModels against fake repositories (`core/testing`), the repositories against a mock server and an in-memory database, and screenshots of every screen (light, dark, Japanese) drawn with Robolectric and Roborazzi into each module's `build/outputs/roborazzi/`. `./verify.sh` doesn't run them: it tests the server and the website.

CI's `android` job (`.github/workflows/ci.yml`) runs on every push and pull request:

```sh
cd android && ./gradlew assembleRelease assemblePreview testDebugUnitTest lintNative --continue -Proborazzi.test.record=true
```

That is the tests, the screenshots (kept a week as the `native-screenshots` artifact), Android Lint, an unsigned release APK (`android-apk`, which checks R8's shrinking) and the preview build (`rentals-preview-apk`). On a pull request it also:

- publishes the preview APK as a pre-release (`android-pr-<number>`) and comments with its link, which a phone can open to install **Rentals Preview** beside the real app. It's signed with `android/preview.jks`, which is committed with the password `android` because it protects nothing; every build has the same key, so each installs over the last and keeps its sign-in.
- attaches the screenshots to the `ci-pr-<number>` pre-release, which `./ci-results.sh <number>` downloads into `ci-results/pr-<number>/` (this works from a Claude Code cloud session, where `gh run download` is blocked).

`android-preview-cleanup.yml` deletes both pre-releases when the pull request closes.

A machine without the memory for Gradle can sign CI's unsigned APK instead of building: `./android/build.sh sign app-release-unsigned.apk` (makes `android/rentals.apk`).

## Releases and updates

The site offers the APK at `/download/rentals.apk` while the server's `ANDROID_APK` file exists, and `GET /api/downloads` tells the app its `versionCode`, read from the APK itself, with the `changelog` entries newer than `?since=<versionCode>` (from `assets/changelog.json` inside the APK). The app checks when it starts and when it comes back into view; when there's a newer build, it shows what's new and offers **Update**, which downloads the APK in the phone's browser. A copy installed from the Play Store gets its updates from Play instead.

Every release needs a higher `versionCode`. `build.sh` takes it from `version.sh`: one above the APK the site offers, and never below the floor in `app/build.gradle.kts`. `RENTALS_VERSION_CODE` and `RENTALS_VERSION_NAME` override both. The name is `versionName` there plus the code, e.g. `1.0.12`.

**Release notes** come from `## What's new` (and optional `## 新機能`) bullet lists in the descriptions of the pull requests merged since the last `android-*` release (`changelog.py`). Pull requests without those headings are left out, so technical changes stay internal.

**Publishing** uploads the APK to the deploy bucket's `downloads/rentals/` and copies it onto the server (rudnam-infra's `rudnam-downloads`, which puts it in `downloads/` beside the app's `docker-compose.yml`). No restart is needed:

```sh
./android/build.sh && ./android/publish.sh    # by hand, signed in with aws login --profile rudnam-ec2
```

**GitHub Actions does it for you.** `.github/workflows/android-release.yml` builds, signs and publishes a release once CI passes on `main` for a pull request labelled `android-release`, or when you run it by hand (Actions › Android release). `android-release-label.yml` adds the label to every pull request that changes the app (not only its tests or docs); remove it to merge without a release. Dependabot's Gradle updates come with the label. The release keeps the `.apk` and `.aab` as a GitHub release, `android-<versionCode>`, and sends the `.aab` to the Play Store (below). Until the repository has `AWS_DEPLOY_ROLE_ARN` (README.md, "Put a new app on AWS"), it skips publishing on the site.

It needs, once, an **`android-release` environment** (Settings › Environments) limited to the `main` branch, with:

| Kind | Name | Value |
|---|---|---|
| Secret | `ANDROID_KEYSTORE_BASE64` | `base64 -w0 android/keystore/rentals.jks` |
| Secret | `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD` | `storePassword` and `keyPassword` from `keystore/keystore.properties` |
| Variable | `ANDROID_UPLOAD_CERT_SHA256` | The key's certificate, 64 hex digits without colons: the SHA256 line of `keytool -list -v -keystore android/keystore/rentals.jks -alias rentals` |

The release checks the APK is signed with that certificate before publishing it.

### Play Store

With Play App Signing, Google holds the key that signs what Play delivers, and `keystore/rentals.jks` is the *upload* key. So a copy from Play and the APK from the site are signed differently and don't install over each other: to switch, uninstall one first.

The very first `.aab` has to be uploaded by hand in the Play Console; the API only takes later ones. After that, the **Play upload** workflow (`android-play.yml`, called by Android release) sends each release's `.aab` with `play-upload.sh` to internal testing, or to the track the environment's `PLAY_TRACK` variable names (`alpha` is closed testing). Promoting a build is done in the Play Console. To send a release again: Actions › Play upload › Run workflow, on `main`, with its tag.

It uses no key: the job trades GitHub's OIDC token for a short-lived Google one (workload identity federation). In Google Cloud, create a workload identity provider that accepts this repository's tokens only in the `android-release` environment on `refs/heads/main`, and a service account it may act as (`roles/iam.workloadIdentityUser`). In the Play Console (Users and permissions), let the service account release the app to testing tracks. Then add to the `android-release` environment:

| Kind | Name | Value |
|---|---|---|
| Variable | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>` |
| Variable | `PLAY_SERVICE_ACCOUNT` | The service account's email |
| Variable | `PLAY_TRACK` | Optional: the track's ID. Unset, internal testing |

Without the first two, the upload only warns, and you upload the `.aab` from the GitHub release by hand.

## How the app is built

One activity, Compose screens with a ViewModel each, data flowing one way, an offline-first data layer, and Hilt putting it together.

| Module | What it is |
|---|---|
| `app` | The activity, the scaffold and navigation (`RentalsApp`), the update notice, and `RentalsApplication`. |
| `feature/signin` | Signing in: email and password, creating an account, Google in a Custom Tab, and the demo. |
| `feature/notes` | **The example**: the notes list, as on the website. |
| `core/model` | The app's types, in plain Kotlin. |
| `core/network` | The API client; it signs requests in as the app (below). |
| `core/database` | Room (`RentalsDatabase`): the phone's copy of the server's answers. |
| `core/data` | Repositories, offline first: screens read the database, and a refresh brings it up to date from the server. Changes go to the server first. Also the update check (`/api/downloads`). |
| `core/datastore` | The session token (encrypted with an Android Keystore key) and the user's preferences. |
| `core/designsystem`, `core/ui` | The theme (the website's colours and font, converted by `fonts.py`) and shared pieces of screens. |
| `core/common`, `core/testing` | Dispatchers and the clock, injected; fakes and sample data for tests. |

Versions are in `gradle/libs.versions.toml`, and the shared module setup in `build-logic`. Strings are resources in English and Japanese (`values-ja`), worded as the website's.

**To add a screen** for a feature: its calls in `core/network`, a repository in `core/data` (and a table in `core/database` if it should work offline), the screen and its ViewModel in a new `feature/<name>` module (included in `settings.gradle.kts`), its strings in both languages, and a test that draws it.

**To remove the example**, delete `feature/notes`, its line in `settings.gradle.kts`, and the notes parts of `core/*` and `app`'s navigation.

## How the app signs in

The app is not a browser, so it signs in with a bearer token rather than the website's cookie: it sends `X-App-Client` when signing in, keeps the token it gets back, and sends it as `Authorization: Bearer <token>` with every request. App sessions last a year. A 401 means the session has ended, and the app goes back to signing in. `internal/account/app.go` explains the server's side.

**Sign in with Google** can't happen inside an app (Google refuses), so the app opens the phone's browser in a Custom Tab, like OAuth for native apps (RFC 8252, RFC 7636). It keeps a random secret and opens `/api/auth/google?app_challenge=<its hash>`. When Google sends the browser back, the server redirects it to `com.rudnam.rentals://auth?code=…`, which Android hands to the app, and the app trades the code and the secret for a session token (`POST /api/auth/app-token`). The preview build adds `app_variant=preview` and comes back to `com.rudnam.rentals.preview://`. This needs `ANDROID_PACKAGE` (and `ANDROID_CERT_FINGERPRINTS`) set on the server, which also publishes `/.well-known/assetlinks.json`.

Emailed links (confirming an address, choosing a new password) open the website, which has its own sign-in.
