# BimbelDesk

Open-source administration for Indonesian tutoring centres (*bimbel*), private tutors and school teachers.
Schedules, attendance, lesson packages, invoices, reports to parents, tryouts and WhatsApp reminders, in one
place, on a phone or a computer. In English and Indonesian.

> *"A lesson package that bills and reminds on its own. You just teach."*

## Try it in five minutes

With [Docker](https://docs.docker.com/get-docker/) installed:

```bash
git clone https://github.com/ramadhanidiwanda-alt/bimbeldesk-app.git
cd bimbeldesk-app
docker compose up -d
docker compose logs api
```

The log shows the address, normally <http://localhost:3200>, and an **invite code** for creating your account.
No settings are needed. To see the app filled with sample data, choose the demo on the sign-in page.

**Going further:** [docs/self-hosting.md](docs/self-hosting.md) covers your own domain with HTTPS, WhatsApp,
backups and updates. Prefer not to run a server? There is a hosted version at
[bimbeldesk.com](https://bimbeldesk.com).

## What it does

| Area | |
|---|---|
| Students and classes | Students, guardians, weekly classes, waiting list, Excel import |
| Grades and report cards | A grade sheet that takes a paste from Excel, final grades by weight, remedials, printed report cards, Excel export |
| Attendance | One tap per student, QR attendance, parents' absence requests, session notes and photos |
| Packages and invoices | Digital package cards, remaining sessions, monthly fees, instalments, discounts, receipts |
| Online payment | Parents pay an invoice from their page, through your own Midtrans account |
| Parents | A private page per parent, no account needed: schedule, invoices, reports |
| Tryouts | Question bank, online tryouts, results per topic, live whiteboard |
| Team and branches | Tutor pay, roles, several branches under one owner |
| WhatsApp | Automatic reminders through your own number, or a ready message you send yourself |
| AI | Drafts of questions and report paragraphs, with your own key from OpenAI, Anthropic, OpenRouter or Satupod |
| Open API | Build your own dashboard: scoped keys, webhooks, OpenAPI, and a [starter](examples/dashboard/) |

Online payments go straight from the parent to your own Midtrans account. BimbelDesk never holds your money.

## How it is built

| Path | |
|---|---|
| `apps/api` | HTTP API (Fastify); also serves the web app |
| `apps/worker` | Sends messages and writes monthly reports |
| `apps/web` | Web app (React, Vite) |
| `packages/modules` | The business rules, shared by the API and the worker |
| `packages/database` | PostgreSQL client and SQL migrations |

TypeScript on Node 24, PostgreSQL, SQL written by hand. No message broker or cache to run. The reasons are in
[docs/decisions](docs/decisions/). Table and variable names are Indonesian (`murid` is a student, `tagihan` an
invoice); comments and documentation are English.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and tests, and [SECURITY.md](SECURITY.md) for reporting
a vulnerability.

## License

[MIT](LICENSE). Use it, change it, host it, sell it; keep the copyright notice. Everything here comes
without warranty: if you host it for others, you are responsible for their data.
