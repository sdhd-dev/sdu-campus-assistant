# Deployment and mobile follow-up scope

The first PR fixes local authentication/startup and preserves merged v46. This is
a sequencing document, not a claim that Render deployment or an APK is complete.
The user chose one HTTPS origin for React and the API.

## Production PR

Keep React as built static assets and Django/PostgreSQL as services. Use one public
origin for `/`, static campus assets and `/api/`; do not deploy a second default
Render origin and then weaken cookies/CSRF to make it work. A Render Django Web
Service can serve the built React artifacts via a reviewed static-file layer, while
private media remains behind the existing authorized image endpoint.

Implement and test a Linux production build/start entry point, static compression,
proxy HTTPS handling, explicit hosts, database verify-full TLS, readiness and
logs, persistent private disk/object storage, and a fail-safe environment policy.
Never publish CAMPUS_MEDIA_ROOT through `/media/`. A paid Render persistent disk
or private object storage is required for durable uploads; Render's default
filesystem is ephemeral. Reference: [Render disks](https://render.com/docs/disks).

Render build/start commands must be added and tested in that PR, rather than
claiming nonexistent scripts already work. Candidate workflow: install pinned
requirements, `npm --prefix frontend ci`, `npm --prefix frontend run build`, Django
`collectstatic`, then a Linux Gunicorn/ASGI server bound to `0.0.0.0:$PORT` with
stdout/stderr logs. Configure health `/api/health/`. Apply migrations explicitly
after backup and seed only the intended database. Reference: [Render Django](https://render.com/docs/deploy-django).

Required private configuration remains DJANGO_SECRET_KEY, explicit allowed host,
POSTGRES_DB/USER/PASSWORD/HOST/PORT, trusted PostgreSQL CA as needed, private media
path and SMTP/OAuth settings for enabled flows. Never put backend credentials in
VITE-prefixed variables. HSTS subdomain/preload flags must be environment-aware
and require ownership/HTTPS policy validation; localhost must stay development.
No production service, TLS, DNS, disk, credentials or deployment success is claimed.

## PWA / Android PR

Preserve React; app name **SDU Campus Assistant**, package **kz.sdu.campusassistant**.
Add install icons/manifest and a reviewed service worker policy that excludes API,
private uploads and the large model from indiscriminate precaching. Provide bottom
navigation, touch/keyboard checks, renderer-preserving label translation and
measured model transfer/parse improvements. Keep provisional room geometry honest.

Add pinned matching Capacitor core/CLI/Android dependencies to the existing
frontend, initialize its config with webDir=dist, generate and commit Android
source and Gradle wrapper, and document the production origin/auth transport.
The one-origin web choice does not automatically make a bundled WebView's local
origin same-origin with the remote API; native cookies/CSRF must be verified on
a device. Do not enable cleartext production URLs or bypass authentication.

After that project exists, the reproducible sequence is: `npm ci`, build React,
`npx cap sync android`, then `android/gradlew.bat assembleDebug` on Windows (or
`./gradlew assembleDebug` in Linux CI). An APK may be reported only after that
build succeeds and its output is verified. Use Android Studio/SDK/JDK versions
required by the pinned Capacitor release, and keep local.properties, signing keys
and credentials out of Git. Release signing/Play publication needs owner credentials.
References: [Capacitor installation](https://capacitorjs.com/docs/getting-started),
[environment setup](https://capacitorjs.com/docs/getting-started/environment-setup),
[Android](https://capacitorjs.com/docs/android).

This machine did not expose java/javac/adb/Gradle, JAVA_HOME/ANDROID_HOME or the
default Android SDK directory during this startup audit. No Android build was
attempted or advertised as successful. The later PR must record actual checks
and clearly separate generated project files from a successfully built APK.
