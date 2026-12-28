# AI Drafting Studio — Phases 2–7

This change extends the initial AI Drafting Studio with the private document workflow. It is intentionally isolated on `feature/ai-drafting-studio`; it does not change the production `main` branch.

## Included in this branch

### Phase 2 — Template library
- The Studio can load the existing `GET /api/templates` catalogue.
- Users can choose a built-in or shared custom template and load its text into the drafting flow.
- The existing Template Manager remains the source of truth for custom template editing/import/export.
- Template records are shared reference material in the current data model; this change does not claim per-user template ownership.

### Phase 3 — Private saved documents
- Adds `legal_documents` storage scoped by Supabase Auth user id.
- Adds create, list, read, update and delete APIs under `/api/ai/draft/documents`.
- The Studio offers sign-in/sign-up, private save and reopening documents.
- The existing workspace draft API now uses a separate owner-scoped `user_case_drafts` table. Signed-in workspace drafts are server-backed and are not written to browser localStorage; the existing browser-only cache remains for signed-out/local-only use.

### Phase 4 — Version history
- Each private document save creates an immutable snapshot in `legal_document_versions`.
- The Studio lists versions and shows changed lines against a selected prior version.
- Each update increments the document version.

### Phase 5 — Export
- Authenticated DOCX and PDF export endpoints are available for saved private documents.
- Existing DOCX export service and Devanagari font support are reused.
- Export events are recorded in the audit log.

### Phase 6 — Access control
- All AI Drafting Studio generation and private-document routes require a Supabase Auth access token.
- The server verifies tokens with Supabase Auth; it never trusts a user id supplied in the request body.
- Private document queries include the verified owner id.
- RLS is enabled on private documents, versions, audit events and owner-scoped workspace drafts.
- The old anonymous all-access policy on `custom_drafts` is removed by the migration.
- Telegram bot tokens are no longer returned by the status endpoint; Telegram configuration/test endpoints require sign-in, and webhook requests require the configured Telegram secret token.
- Shared template reads and mutations remain public for the existing workspace UI.

### Phase 7 — Audit trail
- Private document create/update/delete, AI actions and exports write audit events.
- Audit metadata intentionally excludes full document text, prompts, Gemini API keys and access tokens.
- Users can inspect the audit events for their own private documents.

## Required deployment configuration

Set these environment variables on the server deployment:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` — used by the browser sign-in form and server-side access-token verification.
- `SUPABASE_SERVICE_ROLE_KEY` — server only; required for the Supabase REST fallback to write private rows while preserving RLS for browser clients.
- Or configure `DATABASE_URL` / `PGHOST` + `PGPASSWORD` for the server-side Postgres connection.
- `GEMINI_API_KEY` — preferred server-side Gemini credential. The AI Drafting Studio currently defaults to `gemini-3.5-flash-lite`.
- `GEMINI_DRAFT_MODEL=gemini-3.5-flash-lite` — recommended and current default for the AI Drafting Studio. If this variable is already set in Vercel, update its value; an old configured value overrides the code default.
- `TELEGRAM_WEBHOOK_SECRET` — required if the existing Telegram webhook integration is used on Vercel; webhook requests are now verified against Telegram's secret-token header.

Never expose `SUPABASE_SERVICE_ROLE_KEY` or a database password in any `VITE_*` variable or browser code.

## Required Supabase migration

First ensure the existing `server/data/supabase_schema.sql` has been applied to the Supabase project. Then run `server/data/ai_drafting_phase2_7.sql` in the Supabase SQL Editor before using private saves, history, audit or secure workspace drafts.

The migration:
- creates the private document, version, audit and owner-scoped workspace draft tables;
- enables RLS and adds owner policies;
- removes the old public policy on `custom_drafts`;
- changes `custom_templates` to public-read-only.

**Legacy data note:** existing rows in `custom_drafts` have no verified owner. The migration leaves their `owner_id` null, so normal authenticated users cannot see them after the policy change. Before applying this to a live database, back up the table and map each legacy row to the correct Supabase Auth user. Do not assign all old records to one user unless that is the intended data owner.

## Important rollout limitations

- The application did not previously have a sign-in flow. This branch adds Supabase email/password sign-in for the AI Drafting Studio and isolates browser draft caches by authenticated user, but does not introduce organization roles, invitations, MFA or admin delegation.
- The existing custom template collection remains a shared library. It is not yet tenant-isolated by owner or organization.
- Supabase email confirmation and password policies must be configured in the Supabase Auth dashboard.
- The in-memory AI rate limiter is per server instance. Use a shared rate-limit store or gateway-level limits before running multiple serverless instances at high traffic.
- The migration must be applied and tested in a non-production Supabase project first.
- This branch has not been merged or deployed to production. Run server and client TypeScript builds, then test sign-up, sign-in, cross-user access denial, version snapshots, audit entries and Marathi DOCX/PDF output before merge.
- The legacy `custom_drafts` records require an ownership migration if they contain client matter information. Keep a database backup before applying the policy changes.

## Verification checklist

1. Apply the SQL migration in a staging Supabase project.
2. Configure server-only Supabase and Gemini environment variables.
3. Sign up two test users; confirm each sees only their own documents and workspace drafts.
4. Save, edit, reload and delete a document; verify version numbers and immutable snapshots.
5. Confirm audit events record actions but not document contents or prompts.
6. Export an English and Marathi document to DOCX and PDF and inspect layout/font rendering.
7. Run `npm run build` in both `server` and `client`.
8. Review the Vercel preview before merging.
