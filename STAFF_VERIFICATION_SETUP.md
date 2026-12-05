# Sumsub staff identity verification

The staff registration page uses Sumsub WebSDK for document capture/OCR, liveness, and face match. The application does not accept browser-generated face-match results. A staff record can be saved only after the backend receives a valid signed Sumsub `applicantReviewed` webhook with a final `GREEN` decision and a manager reviews the provider-extracted details.

The web page sends no ID image or selfie to this application. The browser receives only a short-lived Sumsub SDK access token. The app stores verification status, document type, consent timestamps/version, provider references, and the final review time; it does not store document numbers or extracted birth dates. The manager-only result endpoint returns only the detected ID type, country, name, and date of birth for review.

## Database migration

Apply the existing application schema and Manager authorization SQL as described in the project setup. For an existing database, also apply:

- `supabase/staff_clock_sessions_migration.sql`
- `supabase/sumsub_staff_identity_migration.sql`

The new migration creates a server-only verification table with row-level security enabled and adds a provider reference column to staff records.

## Server environment

Set these variables in the repository-root `.env` for local development, or in your hosting provider's secret/environment-variable settings for deployment:

- `SUMSUB_APP_TOKEN` — create under **Sumsub Dashboard → Configurations → Developers → App tokens**.
- `SUMSUB_SECRET_KEY` — the API-signing key shown once when the app token is created. Keep it only on the backend.
- `SUMSUB_LEVEL_NAME` — the exact, case-sensitive verification level configured for staff identity checks.
- `SUMSUB_WEBHOOK_SECRET` — the separate secret key configured for the HTTP webhook.
- `SUMSUB_API_BASE_URL` — optional; defaults to `https://api.sumsub.com`. Use a Sumsub-approved HTTPS regional endpoint only if your account/data-processing setup requires it.

Never put these values in HTML, JavaScript, browser storage, or source control. The WebSDK access token returned to the browser is short-lived and scoped to one applicant; it is not an API secret.

## Sumsub Sandbox configuration

This setup has three separate parts: a **verification level** decides what the applicant does, an **app token** lets this server call Sumsub, and a **webhook** lets Sumsub securely report the final result back to this server. You still start verification from Edwin's Lomi House; Sumsub's Dashboard is where you configure and monitor the provider.

Use Sumsub's [Test in Sandbox guide](https://docs.sumsub.com/docs/test-in-sandbox) alongside these steps. Sandbox is for integration testing and training, not real identity decisions. It does not run the same real approval checks as Production.

### 1. Switch the Sumsub Dashboard to Sandbox

1. Sign in to your Sumsub Dashboard.
2. Use the **Sandbox mode** switch at the bottom of the dashboard sidebar. Confirm the dashboard visibly says Sandbox before creating anything.
3. Keep the app token, test level, test preset, and webhook in this same mode. A Sandbox token will not work with Production, and vice versa.

### 2. Create the staff verification level

1. In Sandbox, open **Configurations → Applicant verification → Individual levels** and create a level for staff. A level is the sequence of screens and checks that appears in the embedded Sumsub flow.
2. Give it a clear name, for example `edwins-staff-sandbox`. Put that exact spelling in `SUMSUB_LEVEL_NAME`; the comparison is case-sensitive.
3. Add an identity-document step for the Philippines (`PHL`). Enable the Philippine ID types your account offers and that you actually plan to accept.
4. Add a selfie step with **Advanced liveness check**, and make sure **Face match** is enabled so the selfie is compared with the ID photo. Follow Sumsub's [verification-level guide](https://docs.sumsub.com/docs/verification-levels) and [liveness guide](https://docs.sumsub.com/docs/liveness) if the labels in your Dashboard differ.
5. Save the level. Check the document list in the level itself: showing an ID in our page's guide does not make Sumsub accept that document automatically. Support depends on Sumsub's available country/document list, document version, and your account configuration. Confirm SSS, UMID, PhilHealth, Postal ID, National ID/ePhilID, passport, and driver's licence individually.

### 3. Choose how Sandbox produces test results

Sandbox does not make real approval decisions. Configure a test preset so you can test the complete flow without uploading anyone's real ID or face:

1. Open **Configurations → Developers → Verification test modes** and create a preset.
2. Choose **Automated applicant review** to test a final approved/rejected result. Set the test mode for the necessary checks; **Approve** forces an approval for that check and is for Sandbox testing only. Alternatively, choose **Manual review** to leave applications pending until someone reviews them in Sumsub.
3. Open the staff level you created. Under its **Configurations** tab, find **Sandbox mode for verification testing**, select your preset, and save.
4. Use Sumsub's [document templates](https://docs.sumsub.com/docs/verification-document-templates) for test uploads. Keep each template's original filename; renaming it or taking a screenshot can prevent Sumsub from recognizing the test. Do not use real staff IDs or selfies in Sandbox.

### 4. Create a Sandbox app token

1. While the Dashboard is still in Sandbox, open **Configurations → Developers → App tokens** and choose **Generate app token**. Give it a name such as `edwins-staff-sandbox`.
2. Grant only the API permissions needed by the integration: reading applicants and approved applicant details for manager review, plus **Remove applicants** or **Perform sensitive actions** for deletion requests. Do not choose **Select all**.
3. An IP allowlist is optional. Only set one if you know the fixed public outbound IP of the server; a developer laptop or changing home IP can lock out the integration.
4. Generate the token and securely copy **both** the app token and its secret key. Sumsub displays them only once, and token settings cannot be edited later. If you lose the secret or need different permissions, create a replacement token.
5. Put them on the backend, never in the browser:

   ```dotenv
   SUMSUB_APP_TOKEN=paste-the-sandbox-app-token-here
   SUMSUB_SECRET_KEY=paste-the-sandbox-token-secret-here
   SUMSUB_LEVEL_NAME=edwins-staff-sandbox
   ```

   These are placeholders, not actual credentials. Do not send the values in chat or commit them to Git. `SUMSUB_SECRET_KEY` signs API requests; it is not the webhook secret.

### 5. Add the signed HTTPS webhook

1. Sumsub must be able to reach your server over public HTTPS. In **Configurations → Developers → Webhooks**, open **Manager** and create an **HTTP address** webhook.
2. Set **Target** to `https://<public-host>/api/sumsub/webhook`. Do not enter `localhost`, `127.0.0.1`, a plain `http://` address, or a URL that redirects. For local development, use a temporary HTTPS tunnel or a deployed HTTPS test server; the browser can still show the Sumsub flow inside the restaurant page, but Sumsub's servers cannot call back to your computer's private localhost address.
3. Select the `applicantReviewed` event and Individual applicants. Set the signature algorithm to **HMAC_SHA256_HEX**.
4. Copy the webhook's **Secret key** into the server environment as `SUMSUB_WEBHOOK_SECRET`. This is a third, separate value from both the app token and `SUMSUB_SECRET_KEY`. Save the webhook.
5. The endpoint must accept the request directly (no login or redirect) and return promptly. The app verifies the signature against the original request bytes before accepting any result. See Sumsub's [webhook manager guide](https://docs.sumsub.com/docs/webhook-manager) for its HTTPS/TLS and delivery requirements.

   ```dotenv
   SUMSUB_WEBHOOK_SECRET=paste-the-webhook-secret-here
   ```

### 6. Apply the app/database setup

1. Apply `supabase/sumsub_staff_identity_migration.sql` to the Supabase project used by this app.
2. Add the three Sandbox values above to the project's root `.env` for local work, or to the hosting provider's server-side secret settings. `SUMSUB_API_BASE_URL` can usually be omitted; the app defaults to `https://api.sumsub.com`.
3. Restart the Flask app after changing environment values. Do not add any Sumsub secret to `staff-verification-demo.js`, HTML, browser storage, or a public settings page.

### 7. Run one end-to-end Sandbox test

1. Open the staff registration page and enter test staff details. Accept the privacy notice and approve the Manager PIN prompt.
2. Complete Sumsub's embedded test flow using its test document templates. The applicant should remain **Pending Review** until Sumsub sends a final result.
3. In Sumsub's Dashboard, inspect the applicant and the webhook delivery log. A final `GREEN` decision should reach `/api/sumsub/webhook`; the page can then show the extracted summary for manager review. A manager must confirm the review before the staff record can be saved.
4. Use the webhook's **Test webhook** button only to check delivery/signature plumbing. Its payload has `testMode: true`, which this app intentionally ignores; it will not approve the applicant or unlock staff creation.
5. If the page stays pending, check that the webhook target is publicly reachable HTTPS, the level name matches exactly, the webhook is subscribed to `applicantReviewed`, and the server has the matching webhook secret. Check Sumsub's delivery log and the Flask server log for errors.

### 8. Before switching to Production

Choose and document your retention period and privacy contact, and review the restaurant's privacy notice and legal basis before real staff submit identity or facial data. Set Sumsub's data-retention controls to match that policy.

When Sandbox testing is complete, switch the Sumsub Dashboard to Production and set up/verify the Production level, app token, and webhook. Replace all Sandbox credentials with the separate Production values in the hosting secret store. Never use real staff documents while the dashboard, credentials, or app configuration is in Sandbox. See the [Sumsub Sandbox documentation](https://docs.sumsub.com/docs/test-in-sandbox) for the mode-specific behavior.

## Data privacy and access

The staff form requires affirmative consent before creating a provider session and links to Sumsub's [Notice of Personal Data Processing](https://sumsub.com/notification-to-processing-of-personal-data/). This provider notice does not replace Edwin's Lomi House privacy notice or any consent/legal basis required by applicable Philippine law. Restrict Sumsub dashboard access to authorized reviewers, establish a retention period, and document how staff can request access/deletion before production use.

Admin verification results and extracted information require the centralized Manager authorization. The backend never accepts a `Verified` status, ID type, or verification date supplied by the browser as proof. Incomplete review, missing provider credentials, failed provider calls, missing document extraction, or invalid webhook signatures block staff creation and are reported to the user.

## Local run

Set the application's existing Supabase, Flask session, reCAPTCHA, and Manager PIN settings as documented in the project setup. For local HTTP only, set `SESSION_COOKIE_SECURE=false`; use HTTPS and `SESSION_COOKIE_SECURE=true` in production. Then run `python app.py` and open `http://localhost:5000`. Camera access requires `localhost` or HTTPS.

If Sumsub is not configured, the page reports `sumsub_unavailable` and does not simulate verification or allow staff registration.
