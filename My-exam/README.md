# Kesia College of Nursing CBT Portal

The React/Vite frontend uses Firebase Authentication and a trusted Express API for candidate management, examinations and results. See [backend setup](../backend/README.md) for server configuration.

## Firebase and first administrator

1. Create or select a Firebase project and enable Authentication with the Google provider. Add the frontend host to Authentication's authorized domains. Create a Firestore database; the frontend uses the **named** database specified in `firebase-applet-config.json`.
2. The checked-in `firebase-applet-config.json` contains an existing applet's web configuration, not environment-variable placeholders. Use the matching project and database, or replace its web app settings and `firestoreDatabaseId` with those of your own Firebase project. Configure the backend with the same project and database IDs. Firebase web configuration is public; never put a service-account credential in it or a frontend environment variable.
3. Deploy [`firestore.rules`](firestore.rules) to that database (for example, select the named database in the Firestore console, paste the rules and publish). These rules deny all direct client reads and writes; the trusted Admin SDK backend bypasses them. Do not deploy permissive legacy rules.
4. Sign in once with the administrator's Google account to create its Firebase Auth user, even if the portal denies access initially. In the trusted Firestore console, create `users/{google uid}` in the same database with `role` set to the string `admin`; optionally add `fullName`. Find the UID in Firebase Authentication. Sign in again. Only trusted operators should be able to change this document.

## Local development

Requires Node.js 20+ and npm. Configure and run the backend first using its README; by default it listens on port 3001. In this directory:

```sh
npm ci
cp .env.example .env.local
npm run dev
```

With `VITE_BACKEND_URL` empty, API requests use Vite's `/api` development proxy to `http://127.0.0.1:3001`. For a separately hosted frontend, set `VITE_BACKEND_URL` to the backend origin at build time and configure routing/CORS appropriately. Vite's proxy is development-only. `DISABLE_HMR` must be set in the Vite process environment to disable hot reload. The root `.env.example` is an inventory, not automatically loaded by either app.

## Operational limitations

- Student login only asks for a registered active matric number; anyone who knows it can impersonate that candidate. Do not treat this as strong identity verification; add a second factor or another trusted identity process before high-stakes use.
- The server controls the attempt deadline, saves drafts during the exam, grades submissions and releases results only after admin action. After the deadline only the last server-saved draft can be submitted; unsaved changes are not accepted. Students should check the save status and maintain a reliable connection.
- Existing `candidates` can be used only where their matric/exam number uniquely identifies an active candidate. Audit historical records for missing status, duplicate numbers and compatibility before use. Legacy client-written attempts are not trusted or automatically migrated into `cbt_attempts`; historical results require a reviewed, trusted migration. Back up data first.
- Browser fullscreen, focus and shortcut controls are not a secure lockdown environment. PDFs do not have an online authenticity verification route.
