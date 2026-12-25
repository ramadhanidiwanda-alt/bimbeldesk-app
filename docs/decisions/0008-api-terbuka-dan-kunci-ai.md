# 0008 — A public API, and the institution's own AI key

Status: accepted, 25 December 2026, by the owner.

## Public API (`/api/v1`)

Customers want to build their own front end or dashboard on their BimbelDesk data.

- The API calls the same module functions as the app, through the same `Ctx`. There is no second backend.
- **An explicit allow-list, not the internal routes.** The app's routes change with the app; `/api/v1`
  is a promise. Sign-in, subscriptions, secrets, team management and API keys themselves are not in it.
- A key belongs to one institution, is made by the owner, carries scopes (read or write per area), and
  is shown once. Only its SHA-256 hash is stored. It stops working when revoked, or when the person who made it
  is no longer the active owner.
- **Keys are for servers.** A key in browser code is a key given to every visitor, and it opens
  children's data. `/api/v1` sends no CORS headers and refuses browser requests; the example dashboard
  keeps the key in a small server.
- Writes accept an `Idempotency-Key`. Webhooks are signed, retried, and never sent to private addresses.
- **Grades are children's school results.** `grades:read` gives scores, final grades and published report
  cards; drafts, guardians and the national student number (NISN) stay inside. `grades:write` only saves
  scores, each with the version it was read at, so a teacher's change is never overwritten. Structure,
  publishing and withdrawing are done in the app. A withdrawn card disappears from the API, and
  `report_card.withdrawn` tells programs that copied it to delete their copy;
  it is also sent when a new revision is published for another student.
- With billing on, the API is a Pro feature. Demo institutions cannot make keys.

## The institution's own AI key (BYOK)

- Available on every plan: it costs us nothing.
- Providers come from a fixed list of hosts, never a free URL (a free URL is a way into our network).
- Uses with the institution's own key take no credit and no free allowance.
- When that key fails, the user sees why. We never fall back to paid credit silently.
- Data minimisation is unchanged: first name and learning facts only.
- Every AI feature calls `pakaiAi` (`packages/modules/src/ai.ts`), the one place that picks the own key
  or ours, records the use and maps failures. The providers are in `packages/ai/src/penyedia.ts`.
- Monthly reports fall back to the template; the reason is kept with the key and shown to the owner.
- Reports are written in a worker loop of their own and in slices of limited time, so a slow model
  holds up nobody else. Unfinished drafts are kept in `laporan_tertunda` and finished later.
  Three failures in a row, not one, end in the template; an existing AI paragraph is never replaced by it.
- Google Gemini is built but switched off (`GEMINI_AKTIF`): its terms exclude apps likely to be used by
  people under 18, and our data is about children. It stays off until that question is settled.
- Uses on an own key have only an abuse ceiling per day (`BATAS_SENDIRI` in `kredit.ts`).

## Secrets

Institutions' secrets are encrypted with `SECRETS_KEY` (`packages/modules/src/rahasia.ts`). Settings
shows the last four characters. Losing `SECRETS_KEY` means institutions enter their keys again.
