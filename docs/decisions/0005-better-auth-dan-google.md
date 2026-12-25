# 0005 — Better Auth for sessions, plus sign-in with Google

Status: accepted, 10 December 2026, by the owner. Replaces "Our own auth, no Better Auth" in
[0003](0003-fakta-append-only-dan-stack.md) §3. Everything else in 0003 stands.

## Problem

Owners want to sign up and sign in with their Google account, the way Satupod does. Writing the
OAuth part ourselves (state, PKCE, nonce, id token checks, account linking) is the kind of
security code a small team should not maintain by hand. The owner chose to move to Better Auth,
the library Satupod already uses, over a thin OAuth client on top of our own sessions.

## Decision

Better Auth (pinned, `better-auth` 1.7.14) owns:

- **sessions**: table `sesi_login`, one Better Auth cookie (`bimbeldesk.session_token`, `__Secure-` over HTTPS),
  signed with `BETTER_AUTH_SECRET`, a fixed 30 days;
- **sign-in accounts**: table `akun_masuk`, one row per way of signing in (`credential` = password, `google`);
- **Google sign-in and linking**: `/api/auth/sign-in/social`, `/api/auth/callback/google`, `/api/auth/link-social`.

It runs on the existing `pg` pool (Better Auth's built-in Kysely support). No ORM is added and the
tables keep Indonesian names; `apps/api/src/better-auth.ts` maps Better Auth's models onto
`pengguna`, `sesi_login`, `akun_masuk` and `verifikasi_masuk`.

Our own code keeps what is specific to BimbelDesk:

- **Email and password** stay our routes (`/api/auth/masuk`, `/api/auth/daftar`), with their rate limits,
  error codes and invite-code gate. They check the scrypt hash in `akun_masuk` and then open a Better
  Auth session. Better Auth's own email endpoints are disabled, and only the paths above are reachable
  at all.
- **WhatsApp sign-in links** (invites, password reset), the **demo**, and **switching branch** are
  unchanged apart from where they store the password and which session row they touch.
- **The session's institution** (`sesi_login.lembaga_id`, decision 0004) is a Better Auth session
  field. Sessions Better Auth makes itself (the Google callback) open the institution used last, like
  a password sign-in; an account switched off everywhere gets no session.

### Google sign-up

1. The sign-up page asks Better Auth to create the account (`requestSignUp`). The sign-in page never
   creates accounts.
2. The new account has a session but no institution: every business route answers
   `409 PERLU_LEMBAGA` and the web app sends the person to `/daftar/lengkapi`.
3. That page creates the institution, behind the same invite-code gate as the password form. With
   sign-up closed, Google creates no account at all.

### Linking an existing account

Google joins an existing account with the same email only if that account has verified its email
(Better Auth's `requireLocalEmailVerified`). Accounts that began with a password never have, so the
callback refuses (`account_not_linked`) and the person links Google from the account menu while
signed in with their password. This stops anyone who registered someone else's email with a
password from inheriting that person's Google sign-in.

### Email verification (added 10 December 2026)

Password sign-up queues a confirmation mail through the Mailketing queue (`kiriman_email`, trigger
`verifikasi_email`), and the account menu offers "Verify your email" to anyone not yet verified. The
link carries Better Auth's own token (a JWT signed with `BETTER_AUTH_SECRET`, valid 1 hour) and lands
on Better Auth's `/api/auth/verify-email`, which sets `email_terverifikasi`. It never signs anyone in.
At most 3 mails per address per 24 hours; the token is masked in the stored mail once it leaves the
queue (migration 0016). Once verified, Google signs in to the account by itself, with no linking
step. With email off (no Mailketing token) nothing is sent and the menu item is hidden.

### What is not kept

Google's access, refresh and id tokens are blanked by a database hook: BimbelDesk never calls Google on
anyone's behalf. Only the Google account id, the email, the name and the picture URL are kept.

## Consequences

- Migration `0015_better_auth.sql` moves every password hash to `akun_masuk` unchanged, and re-creates
  `sesi_login`. Old sessions kept only a hash of their token and cannot be carried over: **everyone
  signs in again once** after the deploy. The owner accepted this.
- Better Auth stores the session token itself in `sesi_login.token`, not a hash of it as before. A
  database dump now holds live sessions for up to 30 days; backups are already treated as sensitive.
- With an invite code, anyone with a Google account can create an account and a session; the code
  is asked when they finish sign-up, and until then the session reaches only `/api/auth/lengkapi`.
  The worker deletes such unfinished accounts after 7 days.
- An account made with Google sets its first password from a signed-in session, without re-proving
  who it is (there is no old password to ask for). A stolen session could therefore add a password;
  the same session could already do everything else the account can, so this was accepted.
- Production needs `BETTER_AUTH_SECRET` (the api refuses to start without it). Changing it signs
  everyone out. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are optional; without them the Google
  button is hidden and the routes answer 404.
- The Google OAuth client lives in the Google Cloud project `bimbeldesk` (account of the owner),
  with redirect URIs `https://app.bimbeldesk.com/api/auth/callback/google` and
  `http://localhost:5173/api/auth/callback/google`. While its publishing status is "Testing", only
  listed test users can sign in with Google.
