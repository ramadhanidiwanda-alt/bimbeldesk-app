# Contributing

Thank you for helping. Bug reports, translations, documentation and code are all welcome.

## Before you start

- **Small fixes:** open a pull request.
- **New features:** open an issue first. Some product choices are settled in
  [docs/decisions](docs/decisions/), such as never holding parents' money.
- **Security problems:** do not open an issue; see [SECURITY.md](SECURITY.md).
- **Never** put real data about students, parents or teachers in an issue, test, screenshot or commit.

## Set up

You need Node 24 and Docker (for PostgreSQL).

```bash
npm ci
docker run -d --name bimbeldesk-dev -p 127.0.0.1:55432:5432 \
  -e POSTGRES_USER=lesadmin -e POSTGRES_PASSWORD=lesadmin_dev_only -e POSTGRES_DB=lesadmin \
  postgres:17-alpine
until docker exec bimbeldesk-dev pg_isready -h 127.0.0.1 -U lesadmin; do sleep 1; done
docker exec bimbeldesk-dev createdb -U lesadmin lesadmin_test
docker exec bimbeldesk-dev createdb -U lesadmin lesadmin_e2e

export DATABASE_URL=postgres://lesadmin:lesadmin_dev_only@127.0.0.1:55432/lesadmin COOKIE_SECURE=false
npm run api     # the API, on port 3200
npm run web     # in a second terminal: the web app with live reload, on port 5173
```

## Check your change

```bash
npm run typecheck
npm test            # empties the lesadmin_test database first
npx playwright install chromium   # once
npm run test:e2e    # empties the lesadmin_e2e database first
```

## Rules

- [AGENTS.md](AGENTS.md) holds the working rules, for people and coding agents alike.
- Commits: `type(scope): summary`, lower case, at most 72 characters, and why in the body.
- Every query on business data names `lembaga_id`. `tests/tenant.test.ts` calls every route as another institution.
- User-visible text goes in both `apps/web/src/i18n/en` and `apps/web/src/i18n/id`.
- A migration that has been committed is never edited; add a new one.

By contributing you agree that your work is released under the [MIT License](LICENSE).

## Maintainers

- **No self-hosted runner on the public repository.** Anyone can send a pull request that edits a workflow
  and so runs their code on that machine. Use GitHub-hosted runners, and leave `CI_RUNNER` unset.
- Require approval before workflows run for outside contributors (Settings → Actions → General).
