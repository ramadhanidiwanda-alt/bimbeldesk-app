# 0003 — Append-only facts, derived values computed; the smallest possible stack

Status: accepted, 9 December 2026. Departs from the draft plan in three places
(Drizzle, Better Auth, Valkey) — the reasons are below.

## 1. Data model: facts vs derived values

Facts (stored, never edited in place):

| Fact | Table |
|---|---|
| package purchased | `paket_murid` + `mutasi_kuota(jenis='beli')` |
| attendance changed | `kehadiran` (latest status) + `mutasi_kuota(jenis='sesi')` holding the **difference in effect** |
| quota correction | `mutasi_kuota(jenis='koreksi', reason required)` |
| package frozen | `paket_beku` |
| money received | `pembayaran` (cancelled = `dibatalkan_pada`, not deleted) |
| material taught | `catatan_sesi` |

Derived values (computed, not stored): remaining quota = `SUM(mutasi_kuota.delta)`;
effective expiry = expiry + frozen days; invoice status = amount −
discount − valid payments; tutor pay = counted sessions × rate.

**Attendance status changes.** Changing `hadir` (present) to `izin` (excused) writes one new
mutation of `effect(new) − effect(old)`. So the sum of mutations always
equals purchases + Σ the effect of the latest statuses, however many times a status is changed,
and the history stays complete. The effect per status is read from `lembaga.aturan_kuota` **at the
time it is recorded** and frozen in the mutation — changing the rules does not change the past.

## 2. Default quota rules

`hadir` −1, `alpa` (absent without notice) −1, `izin` 0, `sakit` (sick) 0 — can be changed per institution. An excused
absence does not deduct quota; the make-up lesson is an ordinary session (marked
`pengganti`) that deducts quota when attended.

## 3. Stack

- **PostgreSQL only, no Valkey/BullMQ.** The message queue is the table
  `kiriman_wa`, picked up by the worker with `FOR UPDATE SKIP LOCKED`. One
  source of truth, one fewer service to install and back up.
  The MVP scale (hundreds of institutions) is far below the limits of this pattern.
- **`pg` + hand-written SQL, no Drizzle.** The tenant guard (every business query
  names `lembaga_id`) is easiest to audit when the SQL is visible. Migrations
  are numbered SQL files.
- **Our own auth, no Better Auth.** *Superseded on 10 December 2026 by [0005](0005-better-auth-dan-google.md):
  Better Auth now owns sessions and Google sign-in.* The need is small (email + password,
  cookie session, three roles). Passwords are hashed with `scrypt`; session tokens are random 256-bit values,
  and only their hash is stored. Less third-party code
  touching children's data.
- Fastify (API), React 19 + Vite (web), `node:test` + tsx against a real
  Postgres.

## 4. Parent links

The parent portal token is stored **as is** (random 128-bit), not hashed: the worker
must be able to insert the same link into every message. The owner can rotate the token
at any time; the public page contains only the minimum data.
