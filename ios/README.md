# iOS app (not started)

There is nothing to build here yet: an iOS app needs Xcode, which runs only on a Mac. This folder records the decisions that let one be added later without changing the server or the Android app.

## Already in place

- **The API is the only thing the apps share.** Each client (web, Android, iOS) is a separate front end over `/api`, listed in the README's API table. Keep business rules on the server, and keep the API backward compatible (CLAUDE.md), so an iOS app written later fits the server as it is.
- **Native sign-in is not Android-specific.** An app sends the `X-App-Client` header when signing in, gets the session token in the JSON answer, and sends it back as `Authorization: Bearer <token>` (`internal/account/app.go`). An iOS app uses the same calls.
- **Google sign-in returns to the app by URL scheme.** The server redirects to `<ANDROID_PACKAGE>://auth?code=…`. On iOS, `ASWebAuthenticationSession` with that callback scheme receives it, and the app trades the code for a token at `POST /api/auth/app-token`, as Android does.

## Rule to keep now

Use the same identifier for the Android package and the iOS bundle ID (e.g. `com.rudnam.<app>`), so one URL scheme serves both apps and no server setting has to be split later.

## When you have a Mac

1. In Xcode, create a SwiftUI app in this folder with that bundle ID, and register the URL scheme (Info → URL Types).
2. Call the API with `URLSession`; keep the token in the Keychain, not `UserDefaults`.
3. For Password AutoFill and universal links, serve `/.well-known/apple-app-site-association` next to `assetlinks.json` in `internal/server/server.go`, with a setting such as `IOS_APP_ID` (`<team id>.<bundle id>`). It is a few lines of Go.
4. Publishing needs the Apple Developer Program (99 USD a year). TestFlight puts builds on your iPhone; GitHub's macOS runners can build and upload them from CI.
