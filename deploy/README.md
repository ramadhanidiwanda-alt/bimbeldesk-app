# Deploy with Cloudflare Tunnel

For most people [docs/self-hosting.md](../docs/self-hosting.md) is the simpler way. This Compose file adds a
WhatsApp gateway and a Cloudflare Tunnel: `api`, `worker`, `postgres`, `gowa` and `cloudflared` on one host.
No port is published on the host.

## First install

1. In Cloudflare Zero Trust, create a tunnel, add your public hostname with the service `http://api:3200`, and
   copy the connector token.
2. On the server:
   ```bash
   git clone https://github.com/ramadhanidiwanda-alt/bimbeldesk-app.git && cd bimbeldesk-app
   cp deploy/.env.example deploy/.env && chmod 600 deploy/.env   # fill in the values; each one is explained there
   docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
   ```
   The api applies database migrations on start.
3. Sign in as the owner, open Settings → WhatsApp and scan the QR with the phone that will send messages.
4. Run `deploy/backup.sh` daily from cron, and test a restore once.

Check `deploy/compose.yaml` for addresses and senders of the hosted version, and replace them with your own.

## Update

```bash
git pull --ff-only
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
```

## Secrets to keep

Keep a copy of `deploy/.env` outside the server. Changing `BETTER_AUTH_SECRET` signs everyone out. Losing
`SECRETS_KEY` makes the stored AI, payment and webhook keys unreadable. The api and the worker need the same value.

## Sign-up

Sign-up needs `SIGNUP_INVITE_CODE`; with it empty, only the demo is public. `SIGNUP_OPEN=true` opens sign-up to
everyone and needs both Mailketing (email verification) and Turnstile (bot protection), or the api refuses to start.

## Selling plans (optional)

Off by default. With `BILLING_ENABLED=true` and no Midtrans keys, orders are confirmed by hand with
`scripts/paket.ts`; its first lines list the commands. AI credit is corrected with `scripts/kredit.ts`.

With Midtrans keys, set these in the Midtrans dashboard:

- Payment notification URL: `<PUBLIC_APP_URL>/api/publik/midtrans/notifikasi`
- Finish, unfinish and error redirect URLs: `<PUBLIC_APP_URL>/checkout/selesai`

Set `MIDTRANS_SIGNATURE_KEY` once your account's Signature Secret Key differs from the server key. Until then
notifications are refused with 401: the worker still finds open orders, but later refunds are missed.

Orders that were paid but cannot be fulfilled get the status `perlu_tinjau`, with the reason in `alasan_tinjau`.
Refund or settle those by hand.

## Photos and off-site backup (Cloudflare R2)

Optional. Make two private buckets and an API token with Object Read & Write on them only, then set
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_MEDIA` and `R2_BUCKET_BACKUP`, and recreate
the api and the worker.

- Photos go to the media bucket, and only their key stays in the database. They are always served through the API.
- `deploy/backup.sh` uploads each dump to the backup bucket. A restore needs the dump **and** the media bucket.
- Without these settings, photos stay in the database and dumps stay on this host.
