# TalkSphere V2

TalkSphere is an adult-only social communication app. Use a guest session for temporary chat and audio calls, or sign in with Google for a profile, saved conversations, friends, notifications, and audio/video calls. Calls require the recipient to accept before either browser starts WebRTC media. The interface is intentionally basic while product flows are tested.

## Run locally

Use Node.js 22.12+ and npm. For the complete local stack, use Docker Compose.

1. Copy `.env.example` to `.env`. Replace both database passwords and the matching values in `DATABASE_URL` and `REDIS_URL`. Use long random URL-safe values. Guests work without Google or TURN credentials.
2. Run `docker compose --profile app up --build` and open [http://localhost:4200](http://localhost:4200).
3. To develop with hot reload, use `docker compose up -d --wait postgres redis` instead and run:

   ```sh
   npm ci
   npm run db:migrate -w backend
   npm run dev:backend
   ```

   In another terminal, run `npm run dev:frontend`. The dev server proxies the API and Socket.IO. Open the exact hostname in `PUBLIC_ORIGIN` so browser origin checks pass. Use two separate browser profiles or one regular and one private window to test guest discovery and calls.

The backend generates the Prisma client before starting in development, building, or running unit tests. Both the API and Prisma CLI accept the project root `.env`. For a first launch, apply the migrations before starting the API. Check [API readiness](http://localhost:3000/api/health/ready) before using the frontend. If Angular logs `ECONNREFUSED 127.0.0.1:3000`, check the backend terminal and verify that PostgreSQL and Redis are running.

For Google sign-in, create a Google OAuth web client, allow your test users if the app is in Google’s testing mode, and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register the redirect URI `http://localhost:4200/api/auth/google/callback`. Use the equivalent HTTPS URI for each deployed origin.

For production, set `APP_NODE_ENV=production`, `PUBLIC_ORIGIN=https://your-domain`, and `SITE_ADDRESS=https://your-domain`. When Caddy terminates TLS directly, use `WEB_TLS_PORT=443` and `WEB_ACME_PORT=80`. Configure DNS and use a TURN service that supports shared-secret REST credentials. Set `TURN_URL` to its TURN URI(s) and `TURN_SECRET` to the server’s shared secret. The backend gives call participants expiring credentials. Without TURN, some networks cannot connect even when signaling succeeds.

The realtime server currently runs as one API replica. Its matchmaking queue, active guest conversations, and active call state are in memory and end when the API restarts. Redis holds opaque sessions, guest block entries, OAuth state, and rate limits. Use process supervision and PostgreSQL backups for deployment. Readiness is available at `/api/health/ready`.

## Privacy and moderation

- Guests enter a nickname and a self-reported date of birth. The API checks the age and discards the date. The nickname and optional gender are tied to the temporary session. Only the nickname is shown to a match. The member age gate uses self-attestation.
- Guests match with guests. Their messages are delivered live and are discarded when the conversation ends. Explicitly submitted report text is retained for moderation.
- Members match with members. Messages persist until their sender deletes them. **Clear my history** hides earlier messages only for the member who clears them.
- Profile gender and optional search preference are separate. Interest-based matching requires at least one shared interest, and preferences are honored in both directions.
- Blocking ends affected live contact and removes the friendship. Reports are separate and go to the moderation queue.
- An operator with database access can run `npm run moderation -w backend -- list`, `resolve <report-id>`, or `dismiss <report-id>`. Review access should be restricted to trusted operators.

## Checks

```sh
npm run build
npm test
```

The integration suite uses the running Nest API, real PostgreSQL, and real Redis. Run it only against disposable local services with `DATABASE_URL`, `REDIS_URL`, and `PUBLIC_ORIGIN` in the environment. Set `TALKSPHERE_TEST_DATABASE=disposable`, then run `npm run test:flows -w backend`. It creates short-lived test member sessions directly in Redis to exercise authenticated endpoints independently of live Google OAuth. There is no application endpoint for creating these test sessions.
