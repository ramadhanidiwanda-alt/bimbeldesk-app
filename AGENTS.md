# Working in this repository

Notes for agents working here — Claude Code, Codex, and anything else. They live
in this one file so every tool reads the same rules.

## Status

The backend is `apps/api` (Fastify and PostgreSQL), with a worker (`apps/worker`: WhatsApp sending and
scheduling), the web app (`apps/web`), the parent portal (`/w/:token`) and an end-to-end Playwright suite
(`e2e/`, desktop and phone). Backend tests live in `tests/`. Multi-branch support follows
[decision 0004](docs/decisions/0004-cabang-sebagai-lembaga.md): a branch is its own institution, one account
may belong to several, and the session records which one is open. Read the decisions in `docs/decisions/`
before proposing anything that touches payments or WhatsApp.

Sign-in follows [decision 0005](docs/decisions/0005-better-auth-dan-google.md): Better Auth owns sessions,
sign-in accounts and Google sign-in (`apps/api/src/better-auth.ts`); email and password, WhatsApp sign-in
links, the demo and switching branch stay our own routes in `apps/api/src/routes/auth.ts`. 
Deploying is described in [deploy/README.md](deploy/README.md) (the hosted service) and
[docs/self-hosting.md](docs/self-hosting.md) (anyone else's). Back up the database before writing to it
by hand.

## Finance page

`/keuangan` (`packages/modules/src/keuangan.ts`) is tutoring-centre finance, not a
bookkeeping app, by decision: no expenses, no ledger, no new
tables, and nothing new for admins to type in. Every figure is derived from invoices,
payments, packages, SPP enrollments and tutor fees. "Money left after tutor fees" is never
called profit. Open an issue before proposing expense tracking.

## Commits, branches and pull requests

Written in English, Conventional Commits:

```
<type>(<scope>): <summary>
```

- Types: `feat` `fix` `docs` `refactor` `perf` `test` `build` `ci` `chore` `revert`
- Scopes (once code exists): `web` `api` `worker` `db` `auth` `whatsapp` `docs` `deps`
- Summary: imperative, lower case, no full stop, 72 characters at most
- Branches: `<type>/<short-slug>`

The body carries the reason for the change.

### Independent review comes before the push

Every code change is reviewed by an independent agent (a subagent
given the diff and the requirements rather than your conclusions) before the
branch is pushed. Fix what holds up, then push, and say in the pull request what
the review found.

## Language

Everything in the repository is English: code comments, docs, README, agent rules,
commit messages, branch names, pull requests and test names. Identifiers (variables,
functions, tables such as `murid` and `tagihan`) may stay Indonesian.

The product UI is multi-language. The app default is English; parent-facing
surfaces (the wali page, WhatsApp messages to parents, receipts, reports) default to Indonesian,
set per institution (`bahasaWali`). WhatsApp messages to staff (owner summary, tutor reminders,
sign-in links, test messages to the owner) follow the recipient's own app language.
User-visible copy never lives inline in components: it lives in the i18n dictionaries.
`apps/web/src/i18n/en` is the reference, and `apps/web/src/i18n/id` must satisfy its
type. The default WhatsApp templates exist in both languages in
`packages/modules/src/whatsapp.ts`.

## Migrations

`packages/database/migrations/` are numbered SQL files. A committed migration is
never edited again: changes go in a new numbered file.

## Binding product decisions

- [0001](docs/decisions/0001-tanpa-payment-gateway.md) and
  [0009](docs/decisions/0009-gateway-milik-lembaga.md): we never hold parents' money. Invoices are
  marked paid by hand, or by a payment into the institution's own gateway account.
- [0002](docs/decisions/0002-whatsapp-lewat-gowa.md): WhatsApp goes through GoWA,
  one device per lembaga (institution); never retry an `unknown` send.
- [0007](docs/decisions/0007-nilai-dan-rapor.md): a grade is typed once; everything else is derived.
  An empty grade is never a zero. AI never computes a grade. The only calculator is
  `packages/shared/src/nilai.ts`; the API, the grade sheet and the Excel formulas must agree with it.
- [0008](docs/decisions/0008-api-terbuka-dan-kunci-ai.md): `/api/v1` is an explicit allow-list with a
  stable shape. Institutions' secrets go through `packages/modules/src/rahasia.ts` and never leave it
  in a response, a log or an error.

## Data

Records about children (murid, students) and parents (wali, guardians) are personal data under UU PDP (Indonesia's personal data protection law).
Never put real customer data in fixtures, screenshots, docs or commits.
