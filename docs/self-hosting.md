# Run BimbelDesk yourself

You need a computer or server with [Docker](https://docs.docker.com/get-docker/) (Compose included),
about 2 GB of memory while the image builds, and a few GB of disk.

## Start

```bash
git clone https://github.com/ramadhanidiwanda-alt/bimbeldesk-app.git
cd bimbeldesk-app
docker compose up -d
docker compose logs api
```

The first start builds the image and takes a few minutes. The log ends with the address and your
**invite code**. Open the address, sign up with the code, and you own the first institution.
"Try the demo" on the sign-in page needs no account.

Stop with `docker compose down`. Your data stays. `docker compose down -v` **deletes all data**.

## Settings

Create a file named `.env` next to `compose.yaml`, one `NAME=value` per line, then run
`docker compose up -d` again. Never commit or share that file.

| Name | What it does | When empty |
|---|---|---|
| `PUBLIC_APP_URL` | The address people type, also used in links sent to parents | `http://localhost:3200` |
| `APP_PORT` | Port on this computer | `3200` |
| `BIND` | `0.0.0.0` lets other devices connect; also set `PUBLIC_APP_URL` (see below) | only this computer |
| `TRUST_PROXY_HOPS` | `1` behind one reverse proxy, so limits count real visitors | `0` |
| `SIGNUP_INVITE_CODE` | Your own invite code | a random one is made |
| `SIGNUP_CLOSED` | `true` stops new sign-ups | `false` |
| `SUPPORT_WHATSAPP` | Your number (`62812…`) for the help links in the app | help links hidden |
| `POSTGRES_PASSWORD` | Database password, letters and digits only (`openssl rand -hex 24`). Set it **before** the first start; later it must be changed in the database too | `bimbeldesk` (the database is not reachable from outside) |
| `BETTER_AUTH_SECRET`, `SECRETS_KEY` | Sign the sessions; encrypt stored AI and payment keys | made once, kept in the `secrets` volume |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | An OpenAI-compatible AI for everyone on this server | institutions can still add their own key in Settings |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | "Sign in with Google" | button hidden |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare bot check on sign-up | off |
| `R2_*` | Photos in Cloudflare R2 (see [deploy/README.md](../deploy/README.md)) | photos in the database |

Plans and prices are off on your own server: every feature is unlocked.

## Phones and other computers on your network

```
BIND=0.0.0.0
PUBLIC_APP_URL=http://192.168.1.10:3200
```

Use this computer's own address. The app accepts sign-ins only from the exact address in `PUBLIC_APP_URL`,
so open that address on this computer too, not `localhost`. Without HTTPS, anyone on the network can read
what is sent, and the "copy link" buttons do not work in most browsers: fine for a trial, not for real data.

## On the internet

Put a reverse proxy with HTTPS in front (Caddy, Nginx, Cloudflare Tunnel) and set:

```
PUBLIC_APP_URL=https://bimbel.example.com
TRUST_PROXY_HOPS=1
```

A Caddyfile needs only this:

```
bimbel.example.com {
  reverse_proxy 127.0.0.1:3200
}
```

Use HTTPS for anything beyond a trial. The data is about children, and without HTTPS passwords travel
readable. The privacy and terms pages in the app are written for bimbeldesk.com
(`apps/web/src/i18n/*/legal.ts`): replace them with your own before you invite others.

## Automatic WhatsApp (optional)

Messages go through [GoWA](https://github.com/aldinokemal/go-whatsapp-web-multidevice), which uses
WhatsApp Web **unofficially**. WhatsApp can ban a number that uses it. Use a number you can afford to
lose. Without it, the app still offers buttons that open WhatsApp with the message ready to send.

```
COMPOSE_PROFILES=whatsapp
WHATSAPP_ENABLED=true
GOWA_PASSWORD=
```

Fill in a password of at least 16 letters and digits, for example from `openssl rand -hex 24`.

Run `docker compose up -d`, then scan the QR code in Settings → WhatsApp.

## API and webhooks

The owner makes API keys in Settings → API & webhooks. The reference is at `/docs/api` on your own address,
and [examples/dashboard](../examples/dashboard/) is a small dashboard to start from.

## Back up

You need three things: the database, the generated secrets that open the keys stored in it, and your `.env`
if you made one. Write them outside this folder, so they never end up in Git or in a Docker image:

```bash
mkdir -p ../bimbeldesk-backup
docker compose exec -T postgres pg_dump -U bimbeldesk -d bimbeldesk --format=custom > ../bimbeldesk-backup/database.dump
docker compose exec -T api tar -C /data -cf - . > ../bimbeldesk-backup/secrets.tar
```

Copy that folder to another place and keep it private. To restore, on a server that has been started once,
put your `.env` back and run this. It **replaces everything** in that copy:

```bash
docker compose stop api worker
docker compose exec -T postgres dropdb -U bimbeldesk --force bimbeldesk
docker compose exec -T postgres createdb -U bimbeldesk bimbeldesk
docker compose exec -T postgres pg_restore -U bimbeldesk -d bimbeldesk < ../bimbeldesk-backup/database.dump
docker compose run --rm -T --entrypoint tar api -C /data -xf - < ../bimbeldesk-backup/secrets.tar
docker compose up -d
```

## Update

Back up first. Database changes are applied on start and cannot be undone by going back a version.

```bash
git pull
docker compose up -d --build
```

## When something is wrong

- **The page does not open:** `docker compose ps` should show `api` as healthy; `docker compose logs api` says why not.
- **"Port is already allocated":** set another `APP_PORT`.
- **"Request rejected" when signing in or trying the demo:** the address in the browser differs from `PUBLIC_APP_URL`, even `127.0.0.1` instead of `localhost`.
- **Sign-in seems to work, then you are signed out again:** `PUBLIC_APP_URL` starts with `https://` but you opened `http://`.
- **You lost the invite code:** `docker compose logs api`, or set `SIGNUP_INVITE_CODE` yourself.
- **A forgotten password:** an owner can make a sign-in link for team members in Settings → Team. For the
  owner, or anyone else, make a link on the server. It works once, for one hour, and signs that person in:

  ```bash
  docker compose exec api node_modules/.bin/tsx scripts/tautan-sandi.ts owner@example.com
  ```
