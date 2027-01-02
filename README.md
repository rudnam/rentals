# Rentals

A web app with a Go API, a React frontend, and SQLite, shipped as one Docker image.

- **Backend:** Go, standard library plus one SQLite driver (`modernc.org/sqlite`, pure Go, so the binary stays static). Queries are plain SQL in each feature's `queries.sql`, turned into typed Go by [sqlc](https://sqlc.dev).
- **Frontend:** React + TypeScript, bundled by Vite and embedded in the Go binary. An introduction page at `/` and the app at `/app/`, the app in English and Filipino. Installable as a PWA.
- **Database:** SQLite, in WAL mode, in the file `/data/app.db` on the app's volume; in production, Litestream on the host streams every change to S3. Migrations are embedded SQL files, applied on startup.
- **Packaging:** one small, non-root Docker image (under 20 MB) with no shell.
- **Android:** a native app (Kotlin, Jetpack Compose, Material 3) on the same API, with sign-in and the notes example (see [android/README.md](android/README.md)). The website stays for browsers; nothing of it is inside the app.
- **iOS:** not started; [ios/README.md](ios/README.md) lists what is ready for it.

## Quick start

You need Docker. Node is only needed for frontend hot reload.

```sh
cp .env.example .env            # the defaults run it on this machine only
docker compose up -d --build    # http://localhost:8080
```

## The three commands

| Command | What it does | When |
|---|---|---|
| `./verify.sh` | Go vet, Go unit and integration tests, and browser tests, in throwaway containers | Before every commit or deploy. CI runs it too. |
| `./preview.sh` | Builds the working tree (or `--ref <branch>`) and runs it privately at http://localhost:8081 with a fresh database of sample data | To **see** a change, e.g. what an AI just did, before deploying it |
| `docker compose up -d --build` | Builds and (re)starts the local stack at http://localhost:8080 | To use it on this machine |

### Previewing a change before you deploy it

```sh
./preview.sh                          # what's in the working tree right now
./preview.sh --ref ai/new-feature     # a branch, without checking it out
./preview.sh --restore app.db        # with a copy of production data (see Backups)
./preview.sh down                     # stop it and delete its data
PREVIEW_MINUTES=0 ./preview.sh        # keep it until `down` (default: it stops after 120 minutes)
```

Sign in as `preview@example.com` / `preview-password`. A fresh preview comes with some sample data (`e2e/seed`, which adds it through the API). The preview runs exactly the image production would run, in its own Compose project with its own database, so it cannot touch the live app or its data. `/healthz` shows which version you are looking at. It cleans up after itself: it stops, data and all, after two hours, when a pull request from the branch it shows is merged (it asks GitHub every minute, through the `gh` CLI if it is signed in), or when the Claude Code session in that folder ends. `verify.sh` tears its stack down when it exits, and clears what a killed run left before it starts. Both share one Go module and build cache per app (Docker volumes `rentals-gomod` and `rentals-gobuild`), so a run compiles only what changed.

You can also skip running anything: `./verify.sh` saves screenshots of the main screens at phone and desktop width in `e2e/test-results/`, and CI attaches them to every push and pull request as the `e2e-results` artifact. On a pull request, `./ci-results.sh <number>` downloads them and the Android app's screens into `ci-results/pr-<number>/` (this works from a Claude Code cloud session, where `gh run download` is blocked).

### Frontend hot reload

With the local stack running (Quick start), start Vite's dev server. It forwards `/api` to `localhost:8080`:

```sh
cd web && npm install && npm run dev  # http://localhost:5173 (the introduction), /index.html (the app)
```

After Go changes, run `docker compose up -d --build` again.

## Production

Production runs on AWS: one EC2 instance behind CloudFront, shared with the other rudnam apps. The infrastructure, backups and server access are in [rudnam/rudnam-infra](https://github.com/rudnam/rudnam-infra).

- **Deploy:** push to `main`. CI (`.github/workflows/ci.yml`) runs `./verify.sh`, builds the image, pushes it to ECR and starts it on the instance with `deploy/aws.yml`. A failed check stops the deploy.
- **Android app:** released separately, when a pull request labelled `android-release` is merged and CI passes (android/README.md, "Releases and updates"). The server offers the APK and tells installed copies about updates.
- **Roll back:** Actions → CI → **Run workflow** on `main`, with the full SHA of an earlier commit. It reuses that commit's image, or rebuilds it.
- **Settings and secrets:** the production `.env` is the SSM parameter `/rudnam/rentals/env`, not a file in this repo.
- **Backups:** Litestream on the host streams the database to S3 as it changes (30 days of history, restore-tested every night), and the disk is snapshotted daily (7 days). `litestream restore` gives an `app.db` (rudnam-infra README), and `./preview.sh --restore app.db` runs a change against it.
- **Migrations** run on startup and only go forward, and a deploy briefly runs the old and new versions side by side. So every migration must keep the previous release working: adding a table, a nullable column or a column with a default is safe; renaming or dropping a column takes two releases (stop using it, then drop it). Don't roll back past a commit that changed the schema.

### Put a new app on AWS

Until these steps are done, CI only verifies: the deploy job waits for the repository's `AWS_DEPLOY_ROLE_ARN` variable.

1. In rudnam-infra, add the app to `apps` in `terraform/variables.tf` with `live = false`, then `terraform plan` and `apply`. That creates its ECR repository and lets the deploy role and the server use it.
2. Store its production settings: `.env.example`'s variables with real values, as the SecureString `/rudnam/rentals/env` (rudnam-infra README, "App secrets").
3. Give the repository the deploy credentials: `scripts/rotate-github-key.sh` in rudnam-infra (it covers every app in `apps`), then set the variables `AWS_DEPLOY_ROLE_ARN` and `DEPLOY_BUCKET` from `terraform output`.
4. Push to `main` and check the deploy job.
5. Set `live = true`, plan and apply. That points the app's DNS name at CloudFront and adds it to Caddy.
6. For the Android app's download, `rudnam-downloads` in rudnam-infra must know the app, so it copies `downloads/rentals/` from the deploy bucket into `downloads/` beside the app's Compose files (where `ANDROID_APK` points). Then set up the `android-release` environment (android/README.md, "Releases and updates").

## Contributing

1. Fork the repository (or branch, if you have write access) and run it locally (Quick start).
2. Make the change, following `CLAUDE.md` (it applies to people too).
3. Run `./verify.sh` until it prints `VERIFY PASSED`, and look at the change with `./preview.sh`.
4. Open a pull request against `main`. CI runs the same checks and attaches screenshots; nothing deploys until it is merged.

You never need production credentials: pull requests, including ones from forks, run without them.

## Configuration

All settings are environment variables (read in `internal/config`).

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_PATH` | `/data/app.db` | The SQLite database file. Keep the default in production: the host's backups expect it there. |
| `ADDR` | `:8080` | Listen address |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. Logs are JSON on stdout. |
| `COOKIE_SECURE` | `true` | Send the session cookie over HTTPS only. Set `false` only for local http. |
| `TRUST_PROXY` | `false` | Read the client IP from the last `X-Forwarded-For` entry, which the reverse proxy adds. Enable only when the app is reachable solely through that proxy. `docker-compose.yml` enables it; `deploy/local.yml` turns it off. |
| `PUBLIC_ORIGIN` | empty | The site's public address, e.g. `https://app.example.com`. Accepted by the CSRF check even if a proxy changes `Host`. |
| `ALLOW_SIGNUP` | `true` | Set `false` to stop new accounts being created. |
| `AUTH_RATE_LIMIT` | `10` | Sign-in and sign-up attempts per minute per client IP. |
| `ANDROID_PACKAGE`, `ANDROID_CERT_FINGERPRINTS` | empty | The Android app's package and signing certificates: Google sign-in returns to `<package>://`, and `/.well-known/assetlinks.json` lists them. See [android/README.md](android/README.md). |
| `ANDROID_APK` | empty | The Android app's APK (`docker-compose.yml` sets `/downloads/rentals.apk`). While the file exists, the site offers it at `/download/rentals.apk`, and copies of the app installed from it are told its version and update from it. Without the setting or the file, nothing is offered. See [android/README.md](android/README.md). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | Show "Continue with Google" on the sign-in page. Needs `PUBLIC_ORIGIN`. See [Sign in with Google](#sign-in-with-google). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` | empty, `587` | Email a link to confirm each new account's address, and links to reset forgotten passwords (port 587 with STARTTLS, or 465). `MAIL_FROM` is e.g. `Rentals <no-reply@example.com>`. Needs `PUBLIC_ORIGIN`. Without these, nobody is asked to confirm, and "Forgot your password?" isn't offered. |

### Sign in with Google

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create a project, set up the OAuth consent screen (External; it asks only for the email address, so Google doesn't need to verify the app), then create an **OAuth client ID** of type *Web application*.
2. Add the authorized redirect URI `https://<your domain>/api/auth/google/callback`, the same origin as `PUBLIC_ORIGIN`.
3. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and redeploy.

A Google sign-in uses the account with the same email if there is one. If that account's email was never confirmed, its password stops working and its other sessions end, because whoever set the password never proved they own the address.

### Confirming email addresses

With the `SMTP_*` settings, new accounts get an email with a link, and the app shows a reminder until it's opened. People can keep using the app meanwhile. Signing in with Google counts as confirmed. Any SMTP provider works (Resend, Amazon SES, Postmark, or a Gmail account with an app password). The email is in Japanese for someone using the app in Japanese.

The same settings turn on **Forgot your password?** on the sign-in page: it emails a link that works once, for an hour, to choose a new password, which signs out every other session.

## How the code is organized

The code is split by **feature**: each one owns its SQL, HTTP handlers and page. The layers underneath are shared and small.

| Path | What it does |
|---|---|
| `cmd/server/` | Entry point: loads config, connects, migrates, serves, and shuts down cleanly on `SIGTERM`. |
| `internal/config/` | Reads and validates every setting from the environment. |
| `internal/db/` | Opens the SQLite database, migrations (`migrations/*.sql`, embedded), shared errors, and `db.Now()` (timestamps are stored as UTC). |
| `internal/httpx/` | HTTP plumbing every feature shares: handlers that return errors, JSON in and out, middleware (security headers, CSRF origin check, compressed JSON, logging, panic recovery), rate limiting. |
| `internal/account/` | Feature: sign-up, sign-in, sessions and the `RequireUser` middleware; also Sign in with Google (`google.go`), confirming emails (`verify.go`), password reset (`reset.go`), letting someone else open your records (`helpers.go`) and an Android app's bearer-token sign-in (`app.go`). |
| `internal/mailer/` | Sends the app's emails over SMTP (`SMTP_*`). |
| `internal/rentals/` | Feature: the landlord's book. `book.go` reads it all and works out rates and what is owed, `rentals.go` has each change, `http.go` the routes. `sheet.go` reads the spreadsheet the app replaces, `import.go` saves what it says, and `export.go` writes the book as that same spreadsheet. `changes.go` keeps the history: it compares the book before and after every change, so a new thing the owner can edit goes in its `records`. |
| `internal/xlsx/` | Reads the cells of an Excel workbook, and writes one. |
| `internal/server/` | Wires the features into one handler; serves the web app and the Android app's APK (`download.go`, which reads the APK's version in `apkversion.go`). Its tests run the whole API against a real database (a fresh SQLite file per test). |
| `internal/testdb/` | Gives each test an empty, migrated database file of its own, so plain `go test ./...` runs every test. |
| `web/src/` | The React app: `api.ts` (typed API client), `App.tsx` (sign-in gate), `components/`, and `features/<name>/` pages. `i18n.tsx`, `language.ts` and `locales/fil.ts` translate it (below). `theme.ts` and `public/theme.js` keep the choice of light or dark. |
| `web/src/updates/` | The notes under Settings → What's new, one JSON file each. A branch that changes the app adds one or says why not (AGENTS.md, "Tell users, or say why not"); `scripts/update_note.py` checks it on pull requests. |
| `web/landing.html`, `web/src/landing.*` | The introduction page at `/`. |
| `web/privacy.html` | The privacy policy at `/privacy`, which the Google sign-in screen links to. Keep it true when the app stores something new. |
| `e2e/` | Playwright browser tests, the throwaway stack that `verify.sh` and `preview.sh` use, and `seed/`, the preview's sample data. |
| `.claude/` | Claude Code hooks: make Docker work in cloud sessions, and stop this folder's preview when a session ends. |
| `deploy/` | Where the app runs: `local.yml` (this machine) and `aws.yml` (production). |
| `downloads/` | Where the server finds the APK it offers (`ANDROID_APK`); empty in the repository. |
| `android/` | The native Android app: `app/` (the activity, navigation), `feature/*` (signing in, and the notes example) and `core/*` (models, the API client, the phone's copy of the data, repositories, the design system). See [android/README.md](android/README.md). |
| `.github/` | CI (`workflows/ci.yml`: verify, the Android app, deploy), the Android release workflows (`android-*.yml`), Dependabot, and `pr-results.sh`, which attaches a pull request's screenshots for `ci-results.sh`. |
| `ci-results.sh` | Downloads a pull request's CI screenshots (browser tests and Android screens). |

### Adding a feature

Follow the notes example; a feature is about five files:

1. `internal/db/migrations/00N_<name>.sql`: the tables, numbered one above the highest. Never edit a migration that has been deployed, and never reuse a number, even a deleted one's: a database that ran it would skip the new file.
2. `internal/<name>/queries.sql`: the feature's SQL, every query scoped by user, then an entry for it in `sqlc.yaml`; `scripts/gen.sh` writes `queries.sql.go`. Write SQL that SQLite and PostgreSQL share (see [Writing SQL](#writing-sql)).
3. `internal/<name>/api.go`: the JSON types the feature sends, then an entry in `tygo.yaml`; `scripts/gen.sh` writes them as TypeScript into `web/src/gen/`.
4. `internal/<name>/<name>.go`: a `Store` (a thin layer over the generated queries) and a `Handler` with `Register(mux, requireUser)`. Handlers return errors: `httpx.Errorf(404, "...")` reaches the user, and anything else becomes a logged 500.
5. One line in `internal/server/server.go` to register it.
6. `internal/server/<name>_test.go`: API tests against a real database.
7. `web/src/api.ts` (the calls, using the generated types), `web/src/features/<name>/` (the page), and `e2e/tests/<name>.spec.js` (a browser test).
8. Optionally, sample data for the preview in `e2e/seed/main.go`.
9. Optionally, the feature in the Android app: its calls in `android/core/network`, a repository in `android/core/data`, and an `android/feature/<name>` module with its screen and strings in English and Japanese (android/README.md, "How the app is built"). The app can be months old on a phone, so the API must stay backward compatible.

### Writing SQL

Queries stay in the SQL that SQLite and PostgreSQL share, so an app that ever outgrows one server moves to PostgreSQL with new migrations and a data copy, not new queries:

- **Named parameters** with `sqlc.arg(name)`, never `?1` or `$1`.
- **Times come from Go.** Pass `db.Now()` (UTC) or a time computed from it, instead of `now()`, intervals or time-zone math in SQL. Stored as UTC text, timestamps then sort and compare correctly, and tests can set the clock.
- **Lists a query filters on get their own table.** Tags on a note, for example, are a `note_tags (note_id, tag)` table with an index on `tag`, not a JSON or array column: SQLite can't index inside JSON, and both engines read the linking table the same way. JSON text is fine for data that is only ever read whole.
- **One writer at a time.** Each transaction starts with `BEGIN IMMEDIATE` (internal/db), so a write transaction holds the lock from its first statement; keep them short, and do slow work (HTTP calls, hashing) before opening one.

### Translating

The app is written in English, and the English is the key: `t('Save')` shows "Save", or its entry in `web/src/locales/fil.ts` in Filipino. A key missing from `fil.ts` fails the type check, so nothing ships half-translated. Use `tn()` for counts and `tx()` for text with elements in it. The server's messages stay in English (old clients show them as they are); list each in `filServer`, and `errorMessage()` shows it in Filipino. The app sends its language as `Accept-Language`, and `httpx.Language(r)` reads it, for anything the server writes, such as emails.

The app is in English until someone picks Filipino in Settings; the choice is kept in the browser. The printed slips stay in English.

### Removing the example

Delete `internal/notes/`, the `notes` table in `internal/db/migrations/001_init.sql`, its entries in `sqlc.yaml` and `tygo.yaml`, `web/src/gen/notes.ts`, `internal/server/notes_test.go`, `web/src/features/notes/` and `e2e/tests/notes.spec.js`, then remove its line in `internal/server/server.go`, the note calls in `web/src/api.ts`, the notes strings in `web/src/locales/fil.ts`, and the `<NotesPage />` in `web/src/App.tsx` (plus the note steps in `e2e/tests/screens.spec.js` and `auth.spec.js`, the sample notes in `e2e/seed/main.go`, and `internal/demo`'s). In the Android app, delete `android/feature/notes` and its line in `android/settings.gradle.kts`, and remove the notes parts of `android/core/*` and the app's navigation. Do this **before the first deploy**; afterwards, add a migration that drops the table instead.

## API

| Method | Path | Auth | Returns |
|---|---|---|---|
| POST | `/api/signup`, `/api/login` | – | `{email}` and a session cookie. Body `{email, password}`. |
| POST | `/api/logout` | – | `204` |
| GET | `/api/me` | user | `{email, has_password, confirm_email, demo}` (`demo` is always false) |
| DELETE | `/api/me` | user | `204`. Deletes the account and all its data. Body `{password}`, or `{email}` for accounts without a password. |
| GET, POST, DELETE | `/api/access` | user | `{helpers: [email], owners: [{id, email}]}`: who may open this account's records, and whose records it may open. POST and DELETE take `{email}` and add or remove a helper. Owners are listed once this account's own email is confirmed. |
| GET | `/api/auth/options` | – | `{google, demo, reset}`: which ways to sign in exist (`demo` is always false, for installed Android apps), and whether a forgotten password can be reset by email |
| GET | `/api/auth/google`, `/api/auth/google/callback` | – | Sign in with Google (redirects). The Android app adds `app_challenge` (and `app_variant=preview` from the preview build) and is sent back to `<package>://auth` (`internal/account/app.go`). |
| GET | `/api/verify-email?token=` | – | The link in a confirmation email; redirects to the app |
| POST | `/api/verify-email` | user | `204`. Sends the confirmation email again. |
| POST | `/api/password/forgot` | – | Body `{email}`. `204` whether or not an account uses it; if one does, a link to `/app/#/reset?token=…` is emailed (at most one a minute). `404` without the `SMTP_*` settings. Rate-limited like sign-in. |
| POST | `/api/password/reset` | – | Body `{token, password}`, the token from that link (single use, an hour). Sets the password, confirms the email, ends every other session and signs in: returns `/api/me`'s answer. `400` if the link expired or was used. |
| POST | `/api/auth/app-token` | – | For the Android app: trades the one-time code from Google sign-in in the phone's browser for a session token (`internal/account/app.go`). |
| GET | `/api/rentals/book` | user | The whole book: `{water_provider, properties, units, tenancies, months, overdue, payments, money}` (`internal/rentals/api.go`). Months are oldest first, with each unit's reading, usage and what it owes worked out. |
| … | `/api/rentals/…` | user | With the header `X-Account: <owner id>`, a helper's request is about that owner's records (`403` if they weren't let in). An optional `Idempotency-Key` header deduplicates retries of the same change (used when syncing offline edits). Every change below is noted in the history, and answers `200` with the whole book after it, `404` for anything not the user's, and `400` with the reason when refused. Only the latest month can change. |
| POST | `…/import` | user | Body: the monthly water computation spreadsheet (`.xlsx`, at most 10 MB; `internal/rentals/sheet.go` says how it must be laid out). Fills an account that has no units yet, all or nothing. With `?check=1` it saves nothing and answers with an `ImportCheck`: what it would save, and notes on what to check. |
| GET | `…/export` | user | The whole book as a spreadsheet (`.xlsx`) for Google Sheets or Excel, laid out as the one `…/import` reads: a sheet for each month, then the slips and every payment. A helper's link names the owner with `?account=<owner id>`, since a link can't send `X-Account`. |
| GET | `…/changes` | user | The history of changes, latest first, 100 at a time: `{changes: [{id, at, by, what, action, unit, name, fields: [{field, from, to}]}], more}`. `?before=<id>` gives older ones, and `?unit=` those of units whose name has that text. `by` is the email address of who made it. |
| PUT | `…/settings` | user | Body `{water_provider}` |
| POST, PUT, DELETE | `…/properties`, `…/properties/{id}` | user | Body `{name}`. Deleting needs it to have no units. |
| POST, PUT, DELETE | `…/units`, `…/units/{id}` | user | Body `{code, property_id, section, water, rent, extra, extra_label, notes, moved_in, leaving_on, deposit, short_stays}`, and `{vacant, reading}` when adding. A unit with `short_stays` has no tenant or rent and never owes; its payments count in the calendar month of their date. Without `short_stays`, it keeps what it is. `leaving_on` is the day the tenant plans to leave, or empty: they stay until moved out, and without it, it keeps what it is. Earlier months keep a deleted unit; `POST …/units/{id}/restore` undoes it within the month. `rent_from` is when a new rent starts, `this_month` or `next_month`; without it, that's next month when this one's is paid. |
| PUT | `…/units/{id}/reading` | user | Body `{previous, present, replaced_usage, month_id}`; `present` is `null` until read, and `month_id` can be the month before the latest, whose readings and bills often come in late |
| POST | `…/units/{id}/move-out`, `…/move-in`, `…/undo-move` | user | Bodies `{date, reading, water_owed, rent_owed}`, `{date, reading, rent, extra, extra_label, first_rent, deposit}` and none |
| POST, PUT, DELETE | `…/months`, `…/months/{id}` | user | Body `{starts_on, ends_on, cut_off_on}`. Starting one carries over what is unpaid, with `due_by`, until which it isn't late: the new month's cut-off for water, and for rent the last day of its calendar month. The dates are the water's: the rent is for the month they end in, so Nov 11 to Dec 10 has December's; deleting the latest undoes that while it has no payments or moves. |
| PUT | `…/months/{id}/bills` | user | Body `{bills: [{name, usage, amount}]}`, the whole list of main meters of the latest month or the one before; what that one carried over is corrected |
| POST | `…/months/{id}/slips-printed` | user | Marks the month's slips as printed |
| POST, PUT, DELETE | `…/payments`, `…/payments/{id}` | user | Body `{unit_id, kind, overdue_id, items, next, amount, paid_on, note}`: for this month's `rent` or `water`, a tenant's `deposit`, or an overdue item; `items` (`{kind, overdue_id}`) lists several, paid in order, and `next` (a month's dates) starts that month and pays its rent with what they leave. A deposit with no amount set at move-in takes what the rest leave, once. What's over counts toward the tenant's next rent or water (`credit`). An `overdue_id` from a charge's `undated_id`, paid according to an imported spreadsheet but not when, records that: the payment counts in the month of its date, and deleting it leaves the charge paid. Changing one in a past month corrects what was carried over from it. What one request pays is one payment, in parts that share `paid_with`: deleting one deletes all of them, and `PUT` with `parts` (`{id, amount}`) corrects them. `POST` with `parts` (`{amount, kind, overdue_id, month_id, tenancy_id}`) puts deleted ones back as they were |
| POST, PUT, DELETE | `…/overdue`, `…/overdue/{id}` | user | Body `{unit_id, kind, month, amount, note}`. Deleting a part-paid one keeps what was paid |
| POST, PUT, DELETE | `…/money`, `…/money/{id}` | user | Income and expenses typed in by hand, apart from rent and water. Body `{kind, name, amount, on, monthly, last_month, note}`: `kind` is `income` or `expense`, and one with `monthly` comes every month from `on` until `last_month` (`YYYY-MM`), or for good while that's empty. `PUT` with `from` (`YYYY-MM`) changes a monthly one from that month on and keeps the months before as they were. Deleting one removes all its months. |
| GET | `/api/downloads` | – | `{android: {url, size, updated, version, version_name, changelog?} \| null}`: the APK, while there is one (`ANDROID_APK`). `version` is its `versionCode`, which the app compares with its own. `?since=<versionCode>` keeps only the `changelog` entries newer than that. |
| GET | `/download/rentals.apk` | – | The Android app, or `404` |
| GET | `/healthz` | – | `{status: "ok", version}` if the database is reachable, else `503` |

Errors are `{"error": "message"}` with a matching status code. Requests that change data must come from the site itself (the `Origin` check) or carry the Android app's bearer token, and the session cookie is `HttpOnly` and `SameSite=Lax`.
