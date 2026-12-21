# CRM on Firebase Hosting and Render

The Firebase build uses the existing CRM client components as a standalone React application. Vite generates `dist/` and Firebase Hosting serves it as a SPA. The existing Next.js app continues to serve `/api/*` on Render, including authentication, Prisma, and Neon. The existing full-stack Next.js build remains supported.

## 1. Render backend

Deploy this repository to the existing Render Node web service. Set its build command to `npm ci --include=dev && npm run build`, start command to `npm start -- --hostname 0.0.0.0`, and health check to `/api/health/connection`. The optional `render.yaml` describes a new free web service if one is needed. Use the same existing Neon database and production environment variables, including database, JWT, Firebase push, integrations, realtime relay and account email settings. Configure the existing database schema before deploying; follow the project's migration procedures.

Set `CRM_FRONTEND_ORIGINS` to `https://oits-crm.web.app,https://oits-crm.firebaseapp.com`. Set `APP_URL` to the Firebase site so account invitation and verification links open the new frontend. Add the Firebase site to `REALTIME_ALLOWED_ORIGINS` on the separate Socket.IO service if it is used. Never enter the database URL, JWT secret, Firebase service account, or API integration keys into Vite environment variables. The static app authenticates to the configured API with an explicit session bearer held in per-tab session storage; the API continues to enforce user permissions, organization isolation and separate platform administration. Signing out clears the browser session. A fresh tab may require signing in again.

The existing Next.js process runs the reminder worker while it is running. For notifications while the backend is suspended, use an always-running worker or scheduled job with the existing reminder worker configuration. Free Render instances can suspend after inactivity.

After deployment, check `https://YOUR-RENDER-SERVICE.onrender.com/api/health` for the database status and `/api/health/connection` for basic connectivity.

## 2. Build and deploy the Firebase frontend

Set only the public Render origin in `.env.local`:

```dotenv
VITE_API_URL=https://YOUR-RENDER-SERVICE.onrender.com
```

Replace the example with the actual URL. The build rejects a missing URL and a non-HTTPS production URL. Build from the repository root:

```sh
npm run build:frontend
npx firebase-tools deploy --only hosting --project oits-crm
```

The Firebase deploy runs the frontend build again through its predeploy hook, preventing deployment of a stale build. The generated `dist/` is ignored by Git. The checked-in Firebase config preserves direct navigation and refreshes on CRM URLs. The initial Firebase welcome page is replaced by the Vite build.

For local testing, run the backend and `npm run dev:frontend`; set `VITE_API_URL=http://localhost:3000` and add `http://localhost:5173` to the backend's `CRM_FRONTEND_ORIGINS` during development only. Do not add development origins to the production service.

## 3. End-to-end checks

Open the Firebase URL and test sign-in, sign-out, staff permissions, company and contact creation, lead conversion, enquiry and client records, direct record URLs, imports, reminder downloads, attachments, and push notification registration. Confirm changes persist in the intended Neon database. Check the real browser Network panel for the correct Render host, the expected CORS headers, and unsuccessful requests. Confirm both organization and platform-admin sessions remain isolated. Existing service users should sign in again on the Firebase origin.
