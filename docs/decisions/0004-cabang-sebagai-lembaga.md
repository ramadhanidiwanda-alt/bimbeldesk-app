# 0004 — Branches are separate institutions; one account can belong to several

Status: accepted, 10 December 2026, by the owner.

## Problem

A tutoring centre with several locations needs four things, roughly in this order:

1. each branch runs its own day: schedule, attendance, invoices, its own admin;
2. the owner reaches every branch without signing out and in again;
3. the owner sees combined figures;
4. occasionally something is shared: a tutor who teaches at two branches, a price list, a
   student who moves.

Until now an account belonged to exactly one institution (`keanggotaan_satu_lembaga`), so a
centre with branches needed a separate email per branch and nothing could be combined.

## Decision

**A branch is an institution (`lembaga`).** Nothing about isolation changes: every query still
runs against one `ctx.lembagaId`, and `tests/tenant.test.ts` still applies unchanged. Each
branch has its own WhatsApp number, invoice numbering, team, quota rules and finance, which is
how branches usually work in practice. Need 1 comes for free.

**One account, several memberships.** The unique index is dropped. The session row
(`sesi_login.lembaga_id`) records which institution is open; switching branch
(`POST /api/saya/lembaga`) updates that row after checking an active membership, and is the only
place a lembaga id comes from user input. Sign-in opens the branch used last
(`pengguna.lembaga_terakhir_id`). This answers need 2.

**Who can create a second membership.** Only the owner, and only within what they own:

- the owner creates a branch (`POST /api/cabang`) and becomes its owner; settings are copied,
  data is not;
- the owner adds to a branch someone who already works at another branch the **same owner**
  owns (`tambahAnggota`): the existing account joins, with no new password or invitation.

Anyone else's account still answers `EMAIL_SUDAH_TERDAFTAR`, as before. A branch cannot pull in
a stranger's account.

**Combined figures** (`GET /api/cabang/ringkasan`, page `/cabang`, owners of 2+ branches) are
computed by calling the existing `keuangan()` and `ringkasan()` once per branch with that
branch's own context. No query reads two institutions at once, there are no new tables, and the
numbers always match each branch's own pages. The finance rules in AGENTS.md hold: "left after
fees" is never called profit. This answers need 3.

## Not done, on purpose

Need 4 is rare and has cheap workarounds: a tutor at two branches is two memberships (fees per
branch, which is clearer anyway); a student who moves is registered again at the new branch.
"Copy programmes from another branch" and moving students between branches are built only when
a customer asks for them.

The alternative, branches inside one institution (`cabang_id` on every table, access rules per
branch), was rejected: it changes nearly every table and query and adds a second layer of
isolation that would need its own guard tests, to serve the least common need.

## Consequences

- Deactivating a member ends their sessions in that branch only.
- Deleting an institution (demo cleanup, `hapusLembaga`) keeps accounts that still belong to
  another branch.
- A password reset or invitation link opens a session in the institution that issued it; using
  one cancels the person's other unused links in every branch, because the password belongs to
  the account.
- An owner holds at most 20 branches (`BATAS_CABANG`); demo institutions cannot add branches.
