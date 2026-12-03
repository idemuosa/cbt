# Kesia College of Nursing CBT backend

The Express API uses Firebase Admin Authentication and Firestore for candidate login, exam delivery, submissions, marking and result release. It is the trusted data access layer; the current server does not provide the previously described Socket.IO proctoring service.

## Setup

Requires Node.js 20+, npm and a Firebase project with Authentication and Firestore. Enable the Google Auth provider and deploy the default-deny [`firestore.rules`](../My-exam/firestore.rules) to the database used by the app. See the [frontend README](../My-exam/README.md) for the existing applet configuration and first-admin bootstrap.

```sh
cd backend
npm ci
cp .env.example .env
npm run dev
```

Set the following in `backend/.env` or your hosting provider's secret settings:

- `FIREBASE_SERVICE_ACCOUNT`: service-account JSON as a single environment variable, with permissions for Auth, Firestore and custom-token signing. Alternatively leave it empty and provide suitable Application Default Credentials, including permission to sign custom tokens. Keep credentials server-side and out of version control.
- `GOOGLE_CLOUD_PROJECT`: Firebase project ID, matching `My-exam/firebase-applet-config.json`.
- `FIRESTORE_DATABASE_ID`: Firestore database ID, matching that file's `firestoreDatabaseId`. Both IDs have existing applet-specific defaults in the code; set them explicitly when using another project.
- `PORT`: listening port; defaults to 3001. `CLIENT_URL` is a legacy setting and is not used to restrict CORS by this server. `DATABASE_URL` only applies to the legacy Prisma schema, not this Firestore API.

The frontend's `VITE_BACKEND_URL` selects the API origin. When empty in development, Vite proxies `/api` to port 3001; production needs an explicit backend origin or same-origin routing. The current API permits CORS from any origin, so do not assume `CLIENT_URL` restricts it.

## Security and data operations

Administrators authenticate with Google; the backend checks `users/{google uid}.role == "admin"` in Firestore. Bootstrap this record only via a trusted console or equivalent administrative tooling. Candidates authenticate using only an active matric number; knowledge of that number permits impersonation, so stronger identity verification is needed for high-stakes exams.

The backend sets and enforces attempt deadlines, saves drafts and controls result release. After the deadline only the last server-saved draft is graded; new late changes are discarded. Existing candidate records require unique matric/exam numbers and active status. Legacy client-written attempts are not automatically imported into the server-managed `cbt_attempts` collection; audit candidates and design a trusted migration for historical results before relying on them.

For deployment, the included Dockerfile can be used with a service such as Railway. Set the same backend environment variables securely on the host and configure the frontend's public origin separately. Never place service-account JSON in the frontend or commit it.
