# Deploying BimbelDesk

One host runs the whole stack with Docker Compose: `api`, `worker`, `postgres`, a dedicated
`gowa` (WhatsApp gateway) and `cloudflared`. No port is published on the host; Cloudflare Tunnel
carries `https://app.bimbeldesk.com` to the api container.

## First install

1. Cloudflare Zero Trust: create a tunnel named `bimbeldesk`, add the public hostname
   `app.bimbeldesk.com` → `http://api:3200`, and copy the connector token.
2. On the server:
   ```bash
   git clone https://github.com/ramadhanidiwanda-alt/bimbeldesk-app.git && cd bimbeldesk-app
   cp deploy/.env.example deploy/.env && chmod 600 deploy/.env   # fill in every value
   docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
   ```
   The api applies database migrations on start.
3. Link the sender WhatsApp number: sign in as the owner, open Settings → WhatsApp and scan the QR
   with the phone that will send messages.
4. Schedule the backup (`deploy/backup.sh`) from cron and test a restore once.

## Update

```bash
git pull --ff-only
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
```

## Media and off-site backup (Cloudflare R2)

Activity photos and the daily database dump go to two private R2 buckets in the BimbelDesk
Cloudflare account: `bimbeldesk-media` and `bimbeldesk-backups` (location hint Asia-Pacific).
One account API token, `bimbeldesk-server`, has Object Read & Write on those two buckets only.
Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_MEDIA` and
`R2_BUCKET_BACKUP` in `deploy/.env`, then recreate api and worker.

- New photos are written to the media bucket and only their key stays in the database
  (migration 0030). The worker moves photos still stored in the database, about 20 per round,
  and deletes objects of photos that were removed (table `hapus_r2`, filled by a trigger).
  Photos are always served through the API; the buckets have no public access.
- `deploy/backup.sh` uploads each dump to `bimbeldesk-backups/db/<file>` from inside the api
  container. A restore needs that dump **and** the media bucket: the dump only holds photo keys.
- With the R2 settings empty, photos stay in the database and dumps stay on this host, as before.

## Google sign-in

`BETTER_AUTH_SECRET` is required (at least 32 random characters); changing it signs everyone out.
`SECRETS_KEY` (optional, `openssl rand -base64 32`) encrypts institutions' own AI and payment keys and
the signing secrets of their webhooks; without it those features are off. The api and the worker both need it, with the same value. Keep a copy outside the server: changing or losing it makes every stored key unreadable.
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` come from the OAuth client "BimbelDesk Web" in the Google
Cloud project `bimbeldesk` (Google Auth Platform → Clients). Leave both empty to hide the Google button.
While that project's publishing status is "Testing", only its listed test users can sign in with Google.

## Bot protection (Cloudflare Turnstile)

`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` come from a Turnstile widget in the Cloudflare
dashboard (Turnstile → Add widget, hostname `app.bimbeldesk.com`, mode Managed). Set both or neither:
with only one the API refuses to start; with neither the check is off. When on, password sign-up,
the demo, forgot password and the start of a Google sign-up need a Turnstile token (header
`x-turnstile-token`), checked against Cloudflare's siteverify with a 5 second timeout. Signing in
is not challenged. The check fails closed: while Cloudflare cannot be reached those four actions
answer 503 `TURNSTILE_TIDAK_TERSEDIA`; signing in keeps working. The site key reaches the web app
through `GET /api/auth/pendaftaran`, so changing it needs no web rebuild, only a restart.

## Sign-up during the pilot

`SIGNUP_INVITE_CODE` set: sign-up needs that code. Empty: sign-up is closed and only the demo is
public. Unset (development only): sign-up is open.

`SIGNUP_OPEN=true` opens sign-up to everyone and ignores the invite code. The api refuses to start with
it unless Mailketing and Turnstile are both configured, because open sign-up relies on email
verification and bot protection (decision 0006).

## AI credits and billing

`BILLING_ENABLED=true` turns on credits for AI (decision 0006): each institution gets a small free
allowance of AI uses per calendar month (`GRATIS_BULANAN` in `packages/modules/src/kredit.ts`),
and above it each use costs credits (`BIAYA` in the same file; placeholder numbers until the real
cost per call is measured). With it `false` or unset, AI has only the daily per-institution limit and
the "AI credit" section is hidden in the app. The api and the worker both read it.

With billing on, owners buy Pro, the founders' lifetime seat and credit packs. Prices are in
`packages/modules/src/katalog.ts` (set by the owner on 10 December 2026). How they pay depends on
Midtrans:

- **No Midtrans keys (today):** checkout records a *manual order* with a reference code such as
  `BD-7K3QX9` and opens WhatsApp to `SALES_WHATSAPP` (digits, `62…`; the api refuses to start with a
  malformed one) with a message that names the product, price, institution, owner email and the
  reference. With `SALES_WHATSAPP` empty the buyer is shown the support email instead
  (`MAILKETING_SUPPORT_EMAIL`, or `support@bimbeldesk.com`). The order waits (`menunggu`) until the
  operator confirms the transfer with `scripts/paket.ts` (below).
- **Midtrans keys set:** checkout goes through Midtrans Snap as described further down. Manual
  orders made before the keys were set stay manual; Midtrans never touches them.

### Plans: `scripts/paket.ts`

Run from the api container (it uses that container's `DATABASE_URL`). `--oleh` (who recorded it)
defaults to `$USER`; every grant keeps who and why.

```bash
dc() { docker compose -f deploy/compose.yaml --env-file deploy/.env "$@"; }
dc exec api node_modules/.bin/tsx scripts/paket.ts cari owner@example.com           # account, institutions, plan, grants, orders
dc exec api node_modules/.bin/tsx scripts/paket.ts pesanan --status menunggu        # manual orders waiting for a transfer
dc exec api node_modules/.bin/tsx scripts/paket.ts tandai-dibayar BD-7K3QX9 --catatan "BCA transfer 10 Dec" --oleh Sari
dc exec api node_modules/.bin/tsx scripts/paket.ts batalkan BD-7K3QX9 --catatan "buyer changed their mind" --oleh Sari
dc exec api node_modules/.bin/tsx scripts/paket.ts beri-pro owner@example.com 12 --catatan "paid by phone" --referensi BCA-0002 --oleh Sari
dc exec api node_modules/.bin/tsx scripts/paket.ts beri-seumur-hidup owner@example.com --catatan "founder deal" [--lembaga <lembaga-id>] --oleh Sari
```

- `tandai-dibayar` delivers exactly what the order was for, through the same fulfilment as a
  Midtrans payment: Pro months, the lifetime seat with its 100 bonus credits (to the institution the
  owner ordered from), or a credit pack. Running it twice grants once. Check the amount on the bank
  statement against `pesanan` first. If the lifetime seats ran out meanwhile, the order ends in
  `perlu_tinjau` (`KURSI_HABIS`) and nothing is granted: refund the buyer.
- Pro continues from the end of the current Pro, also when it ended less than 3 days ago (the grace
  period); after that it starts from now. An account with the lifetime seat cannot get Pro.
- `beri-*` grants without an order (a gift, a deal made by phone). With `--referensi` running it twice
  grants once. `beri-seumur-hidup` respects the 100-seat cap and adds the bonus credit once, to
  `--lembaga` or the account's oldest non-demo institution.
- Credit packs ordered in the app are confirmed with `tandai-dibayar` like any other order, so the
  credit lands in the right institution with the order's reference. `scripts/kredit.ts` remains for
  credit with no order behind it (a goodwill top-up, a correction).

### AI credit: `scripts/kredit.ts`

```bash
dc exec api node_modules/.bin/tsx scripts/kredit.ts cari owner@example.com     # find the institution id
dc exec api node_modules/.bin/tsx scripts/kredit.ts saldo <lembaga-id>
dc exec api node_modules/.bin/tsx scripts/kredit.ts tambah <lembaga-id> 100 --catatan "BCA transfer 10 Dec" --referensi BCA-0001 --oleh Sari
dc exec api node_modules/.bin/tsx scripts/kredit.ts koreksi <lembaga-id> -20 --catatan "entered twice" --oleh Sari
dc exec api node_modules/.bin/tsx scripts/kredit.ts riwayat <lembaga-id>
```

The ledger is append-only: a mistake is fixed with `koreksi`, never by editing rows. A
`--referensi` is recorded only once, so repeating a top-up with the same reference adds nothing.
Demo institutions cannot receive credit.

## Midtrans (Pro, lifetime seat, credit packs)

Midtrans is optional: without `MIDTRANS_SERVER_KEY` and `MIDTRANS_CLIENT_KEY` (Midtrans Dashboard →
Settings → Access Keys) orders are manual, as above. When set, both are needed or the api refuses to
start. `MIDTRANS_PRODUCTION=false` (the default) uses the sandbox; a sandbox key (`SB-Mid-…`) with
`MIDTRANS_PRODUCTION=true` refuses to start, and so does `BILLING_ENABLED=true` with
`NODE_ENV=production` and sandbox mode (real buyers would pay into a sandbox). The Docker image sets
`NODE_ENV=production`, so a staging box that wants to test with sandbox keys must override it.

`MIDTRANS_SIGNATURE_KEY` is optional. Since 28 October 2026 Midtrans signs notifications with a separate
[Signature Secret Key](https://docs.midtrans.com/docs/access-keys) (Settings → Access Keys → Payment, the eye
icon). It equals the server key an account had then, so leave it empty until you make a new server key or
regenerate the signature key; from then on set it, for the api and the worker. Without it every notification is
refused with 401: open orders are still found by the worker within minutes, but a later refund or chargeback of
a paid order is not. A new server key needs the permission "Snap Checkout: Write".

In the Midtrans dashboard (Settings → Payment → Notification URL and Snap preferences):

- Payment notification URL: `https://app.bimbeldesk.com/api/publik/midtrans/notifikasi`
  (each Snap transaction also sends it as `X-Override-Notification`).
- Finish redirect URL: `https://app.bimbeldesk.com/checkout/selesai` (each transaction also sends its own
  `callbacks.finish` with the order id; the page polls the order until Midtrans settles it).
- Unfinish and error redirect URLs: the same page.

Orders that are paid but cannot be fulfilled (the lifetime seats ran out at payment time, the account
already holds a seat, the amount disagrees, or money was refunded or charged back) end in status
`perlu_tinjau` with a reason in `alasan_tinjau`. Find them with
`SELECT id,produk,jumlah,alasan_tinjau FROM pesanan WHERE status='perlu_tinjau'` and refund them in the
Midtrans dashboard or settle them by hand. Every verified notification is kept in `notifikasi_midtrans`.

## Online payment into an institution's own Midtrans account

This is separate from the section above (decision 0009). Institutions enter their own keys under
Settings → Online payment; the server needs only:

- `SECRETS_KEY`, the same value for the api and the worker (`compose.yaml` gives both the same
  environment). Without it the section is hidden. If it is lost, institutions enter their keys again and
  payments under way can no longer be checked: they turn up under "Needs review".
- `PUBLIC_APP_URL` with the public HTTPS address: Midtrans sends its notifications to
  `/api/publik/bayar-notifikasi/<random token per institution>` there.
- The worker running: it asks Midtrans about open payments, so a lost notification does not lose a payment.

Institutions start with sandbox keys if they like: those only allow a test payment from Settings and are
never shown to parents. If Midtrans' messages do not match, Settings asks for the Signature Secret Key.

Institutions set nothing in their Midtrans dashboard: every transaction names our address in
`X-Override-Notification`. That header replaces the notification URL of their dashboard for these
transactions only. Payments that do not fit an invoice are handled by the institution under Money → Needs
review, not by us. Every verified notification and status answer is kept in `catatan_gateway`.
