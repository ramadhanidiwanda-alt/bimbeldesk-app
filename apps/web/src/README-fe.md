# BimbelDesk frontend: design and code guide

The interface is built on **shadcn/ui** (Radix + Tailwind v4, `radix-nova` style) with the
"calm blue" palette theme in `src/index.css`. Goal: production-ready, tidy, professional, comfortable on cheap phones and on a PC.

## References to copy

- `src/Shell.tsx`: the frame (shadcn sidebar on PC; header + bottom tabs + "+" button on phone).
- `src/pages/tugas/Tugas.tsx`: the home screen (stat cards, task cards with icons, schedule timeline).
- `src/pages/tugas/Absen.tsx`: an action screen (a card per student, avatar, remaining-quota bar, coloured status buttons).
- `src/ui.tsx`: shared components. Use these before building your own.

## Components

- **shadcn** in `src/components/ui/*`, imported as `@/components/ui/<name>`. Available:
  - button, card, badge, input, label, select, textarea, field, input-group
  - dialog, alert-dialog, sheet, drawer, dropdown-menu, popover, tooltip, command
  - tabs, toggle-group, table, avatar, progress, separator, skeleton, sonner
  - alert, empty, item, switch, checkbox, calendar, scroll-area, breadcrumb, chart, spinner, kbd, sidebar
- **Shared** from `src/ui.tsx`:
  - Pages: `Layar` (screen: title, ket (note), back, actions, width `penuh|sedang|sempit` (full|medium|narrow)), `Bagian` (section card with a title and actions).
  - Data: `Data`, `useData`, `useAksi`, `Memuat` (loading), `Kosong` (empty, with a lucide `ikon` (icon)), `Galat` (error).
  - Controls: `Tombol` (button; variants `utama|biasa|bahaya|hantu` (primary|plain|danger|ghost), `ke`, `sibuk`, `kecil`, `besar`), `Isian` (field: label, hint, error, type `teks|pilih|teks-panjang` (text|select|textarea)), `Alur` (segmented choice).
  - Confirmation and toast: `Konfirmasi` (AlertDialog; props `judul`, `pesan`, `yaLabel`, `bahaya`), `useToast().tampil(message, {urungkan, jenis})` (`urungkan` = undo).
  - Display: `Status` (coloured badge), `InisialAvatar`, `Statistik` (number card), `BarSisa` (remaining package).
- **Icons**: `lucide-react` only. No emoji.
- **Utilities**: `cn` from `@/lib/utils`. Numbers, money, dates and times get the `tabular` class.

## Visual rules

- **Tailwind and theme tokens only.** Use `bg-card`, `bg-muted`, `bg-secondary`, `text-muted-foreground`, `text-primary`, `border`, `bg-success-soft text-success`, `bg-warning-soft text-warning`, `bg-danger-soft text-destructive`. No hex colours in components. No new CSS, and per-area `.css` files are no longer used.
- **No legacy global CSS.** `styles.css` has been deleted; all styling goes through Tailwind and shadcn components.
- **Surfaces.** Cards use `rounded-xl border bg-card shadow-xs`. Content sections use `Bagian`. Spacing between sections `gap-5 md:gap-6`.
- **Hierarchy.** One page title (`Layar`), section titles `text-base font-semibold`, body `text-sm`, captions `text-muted-foreground`. Important numbers are large (`text-xl`/`text-2xl font-semibold tabular`).
- **Lists.** Lists of people use a row of `InisialAvatar` + bold name + small caption + value on the right + `ChevronRight`. A tappable row is a `<Link>` with `hover:bg-accent/60` and a visible focus ring.
- **Tables.** Tables (shadcn Table) are for PC only. On phone, replace them with a list of cards (`md:hidden` / `hidden md:block`).
- **PC layout.** Use the width: a 2–3 column grid (`lg:grid-cols-[minmax(0,1fr)_22rem]`), a sticky side column (`lg:sticky lg:top-20`). Forms are limited to `max-w-2xl` (use `Layar lebar="sempit"` or `"sedang"`), with two side-by-side fields using `grid sm:grid-cols-2 gap-4`.
- **Phone.** One column. Touch targets at least 44px (the stock components already comply). The main action is easy to reach. No horizontal scrolling. Shell already reserves bottom space for the bottom tabs.
- **Status.** A status always uses `Status` or a coloured badge, never plain text. Green = done or paid, yellow = needs attention, red = late or used up, blue = info.
- **Data states.** Every data region has a loading state (`Memuat` or Skeleton), an empty state (`Kosong` with an icon, a clear sentence, and an action), an error state (`Galat` with Retry), and a full state.
- **Money and attendance.** These must use `Konfirmasi` or be undoable. The result of the action is announced through a toast.

## Pattern components (`src/components/pola/`)

Use these; do not rebuild them:

| File | Contents | When to use |
|---|---|---|
| `DialogResponsif.tsx` | `DialogResponsif buka setBuka judul ket kaki lebar` | Short forms (5 fields or fewer) about the object being viewed. A Dialog on PC, a Drawer on phone. |
| `Tanggal.tsx` | `IsianTanggal`, `PilihTanggal`, `PilihRentang`, `PilihBulan`, `daftarBulan`, `geserHari` | All dates. Do not use `<input type="date">`. |
| `IsianAngka.tsx` | `IsianRupiah` (value `number|null`, thousands separator), `IsianNomorWa`, `nomorWaSah` | All money and WhatsApp numbers. |
| `Pilih.tsx` | `PilihSatu`, `PilihBanyak` (searchable Combobox, options `{nilai,label,ket?,avatar?}`) | Choosing a student, programme or tutor. Do not use a long `<select>`. |
| `TabelData.tsx` | `TabelData`, `KepalaUrut`, `pilihKolom`, `unduhCsv`, type `ColumnDef` | Lists on PC with sorting, search, multi-select, bulk actions, and CSV export. The `kartu` prop is used for the phone view. |
| `Ringan.tsx` | `GrafikBatang`, `GrafikGaris` (lazy), `KartuGrafik`, `Cincin`, `BilahAksi`, `KerangkaGrafik`, `KerangkaTabel`, `KerangkaDetail` | Charts always go through `Ringan.tsx`; do not import `Grafik.tsx` directly, so that Recharts stays out of the initial bundle. |
| `Kepala.tsx` | Command palette, notifications, breadcrumbs, shortcuts | Already wired into Shell. |

**Rules from the visual review:**

- **Width.** Pages are left-aligned inside the Shell container. `Layar lebar="penuh"` for lists and dashboards, `"sedang"` for details and forms. Do not create your own `mx-auto` wrapper.
- **Filters.** One pattern for all: `Tabs` (shadcn) with the count inside a badge. With more than 4 options on phone, make them scroll sideways.
- **Card colours.** Theme tokens only. Do not use raw Tailwind colours (cyan, orange, and so on) outside `InisialAvatar`.
- **Zero values.** A stat card with a value of zero is shown muted, with no coloured warning icon.
- **Raw codes.** Never show raw codes (`perlu_latihan`, `belum_bayar`). Always map them to a human-readable label in the active language.
- **Words (Indonesian dictionary).** "sampai", not "s.d."; "tercatat" (recorded), not "sah" (valid).
- **Save.** Only one save button per form. A "saved" state appears briefly after saving, not as permanent text.
- **Touch targets.** Icon buttons on phone are at least `size-11` (the `Button size="icon"` component already is).

## Language style

The Indonesian dictionary (`i18n/id`) uses simple Indonesian written for teachers:

- **Terms:** "Tidak datang" (did not come), not "Alpa"; "Uang" (money), not "Piutang" (receivables).
- **Punctuation:** no long dashes (em/en dash) and no middle dot as a separator.
- **Tone:** short, polite sentences.

The English dictionary follows the same spirit: plain words, short sentences, polite tone, no jargon.

## Internationalisation

User-visible text is multi-language. The app default is English; parent-facing surfaces default to Indonesian.

- Use `const t = useT()` in components. Never hardcode user-visible strings.
- Add keys to `i18n/en/<area>.ts` (the reference) and the Indonesian version to `i18n/id/<area>.ts`. TypeScript enforces parity: `id` must satisfy the type of `en`, so a missing or extra key fails the typecheck.
- Use functions for interpolation and plurals (for example `(n: number) => ...`) rather than string concatenation.
- The formatters in `api.ts` (`rupiah`, `tgl`, `namaHari`, `namaBulan`, and so on) follow the active language.
- Parent-facing documents (receipts, reports, WhatsApp messages) use the institution's language (`saya.bahasaWali`), not the viewer's UI language.
- The parent portal uses `BahasaProvider` with `wali` (the institution's parent-facing language) so that it renders in the parents' language.

## Structure

- `src/pages/<area>/`: tugas (tasks), jadwal (schedule), murid (students), uang (money), lainnya (more), portal, auth, legal.
- `src/api.ts`: fetch, `pesanGalat`, formatters (`rupiah`, `tgl`, `namaHari`, `namaBulan`, `hariIni`, `jamKini`, `tampilNomor`).
- Do **not** change the behaviour and API contract of existing pages. Change their appearance only, unless there is a clear bug.
