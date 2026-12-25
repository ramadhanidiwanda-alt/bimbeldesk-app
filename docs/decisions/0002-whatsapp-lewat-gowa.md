# 0002 — Automatic WhatsApp through GoWA, one device per institution

Status: accepted, 9 December 2026 (owner decision). Technical details not yet measured.

## Decision

Messages to students' parents (wali murid) (schedule, remaining package, invoice, receipt, monthly report)
are sent automatically through **GoWA** (WhatsApp Web multi-device, unofficial),
using the **institution's own WhatsApp number**, connected by scanning a QR code. One
GoWA instance serves many institutions via `X-Device-Id`.

Not the official WhatsApp Business API: the per-message cost (about Rp400 including VAT for the
utility category, as of Oct 2026, third-party source) does not fit a price of
Rp35–99k/month, and this feature is the USP on every plan.

## Sending rules (inherited from Satupod 0007)

| Outcome | Meaning | Action |
|---|---|---|
| `not_sent` (429) | definitely not delivered | may retry |
| `rejected` (4xx) | wrong number/content/session | do not retry |
| `unknown` (timeout, 5xx) | may have been delivered | **do not retry** |

The text is frozen when queued; every send has an idempotency key.

## Accepted risks and mitigations

- **The institution's number can be banned.** Only send to wali registered with the institution,
  no promotions, random delays, a daily cap per device, varied wording. The risk
  is explained in the terms of service and when connecting the number.
- **The session can drop silently.** Periodic status checks; if it drops, messages
  are held in `antre` (queued), the owner is notified, and the manual send button (`wa.me`) is still available.

## To verify before going live

1. Device capacity per GoWA instance and RAM/CPU needs.
2. GoWA's response for an unregistered number and for an expired session.
3. Whether a delivered/read status webhook exists.

## Local verification results (9 December 2026, GoWA v9.8, image `aldinokemal2104/go-whatsapp-web-multidevice`)

Run on a developer laptop (port 3000, 127.0.0.1 only, basic auth) with no number scanned:

| Endpoint | Finding | Client adjustment |
|---|---|---|
| `POST /devices {device_id}` | Required before login/status. An id that already exists is answered with **500** "already exists". | `pastikanPerangkat` (ensure device): check first, create if missing. |
| `GET /devices/{id}` | An id that does not exist is answered with **500** "not found" (not 404). | Treated as "does not exist yet". |
| `GET /app/status` + `X-Device-Id` | `results.is_connected` / `is_logged_in`, as expected. Device not yet created: **404** `DEVICE_NOT_FOUND`. | 404 = not connected, not an error. |
| `GET /app/login` | `results.qr_link` (PNG at `/statics/qrcode/...`) and `qr_duration` of 30 seconds. | As expected; the server fetches the image and sends it as a data URL. |
| `GET /app/logout` | 200 "Success logout". | As expected; 404 is treated as already detached. |
| `DELETE /devices/{id}` | 200 "Device removed". | Not used yet. |

Security note: the QR image at `/statics/qrcode/` can be opened **without** basic auth. GoWA must not be
publicly reachable (bind to 127.0.0.1 or a private network); the app fetches the QR from the server side.

Still waiting on a test number: QR scanning, sending a message (`/send/message`), the response for an
unregistered number, a session logged out from the phone, and RAM/CPU use per device (points 1 to 3 above).
