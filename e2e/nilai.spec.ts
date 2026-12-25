import { expect, test } from '@playwright/test';
import { api, daftarAkun, masukDemo, unik } from './bantu.js';
import { AKHIR, BLOK, buatKelasLewatLayar, idKelas, periksa, selServer, semuaTersimpan, SISWA, tempel, terbitkanDanCetak } from './nilai-langkah.js';

// `test.slow()` marks whole journeys with several axe audits and a PDF; each single wait keeps its normal limit.
test.describe('Grades and report cards', () => {
  test('paste names, paste grades, publish, print', async ({ page }) => {
    test.slow();
    await buatKelasLewatLayar(page);
    // Comma decimals are what an Indonesian Excel copies.
    await tempel(page.getByLabel('Daily 1, Aditya Pranata', { exact: true }), BLOK.map(b => b.join('\t')).join('\n') + '\n');
    await expect(page.getByText('15 grades filled in.')).toBeVisible();
    for (const [i, n] of SISWA.entries()) await expect(page.getByRole('button', { name: `How the final grade of ${n} was calculated` })).toContainText(AKHIR[i]!);
    await semuaTersimpan(page);
    expect((await selServer(page)).baris).toEqual(BLOK);
    await periksa(page, 'grade sheet');

    await page.getByRole('button', { name: `How the final grade of ${SISWA[0]} was calculated` }).click();
    const hitungan = page.getByRole('dialog', { name: `Final grade of ${SISWA[0]}` });
    await expect(hitungan).toContainText('80.8');
    await expect(hitungan).toContainText('Rounded: 81');
    await periksa(page, 'calculation');
    await hitungan.getByRole('button', { name: 'Close' }).first().click();
    await terbitkanDanCetak(page, 3);
  });

  test('typing like a spreadsheet: Enter, arrows, invalid text, undo, and an empty cell is not zero', async ({ page }) => {
    await buatKelasLewatLayar(page);
    const sel = (p: string, i: number) => page.getByLabel(`${p}, ${SISWA[i]}`, { exact: true });
    await sel('Daily 1', 0).click();
    await page.keyboard.type('80,5');
    await page.keyboard.press('Enter');
    await expect(sel('Daily 1', 1)).toBeFocused();
    await page.keyboard.type('70');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('800');
    await expect(sel('Daily 1', 2)).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByText('1 value is not a valid grade and is not saved')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(sel('Test 1', 1)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(sel('Daily 1', 1)).toBeFocused();
    await expect(sel('Daily 1', 0)).toHaveValue('80.5');
    // Red text is on no server: the page says so, and it stays after a visit to another tab.
    await expect(page.locator('[data-status="salah"]')).toHaveText('Not saved: correct what is in red');
    expect((await selServer(page)).baris.map((b: any[]) => b[0])).toEqual([80.5, 70, null]);
    await page.getByRole('tab', { name: 'Subjects' }).click();
    await page.getByRole('tab', { name: 'Grades' }).click();
    await expect(sel('Daily 1', 2)).toHaveValue('800');
    await expect(sel('Daily 1', 2)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: `How the final grade of ${SISWA[0]} was calculated` })).toContainText('4 empty');

    // Escape brings back what was there before typing.
    await sel('Daily 1', 0).click();
    await page.keyboard.type('12');
    await page.keyboard.press('Escape');
    await expect(sel('Daily 1', 0)).toHaveValue('80.5');

    await tempel(sel('Daily 1', 0), '10\n20\n30');
    await expect(sel('Daily 1', 2)).toHaveValue('30');
    await page.keyboard.press('Control+z');
    await expect(sel('Daily 1', 0)).toHaveValue('80.5');
    await expect(sel('Daily 1', 1)).toHaveValue('70');
    await expect(sel('Daily 1', 2)).toHaveValue('800');
    await sel('Daily 1', 2).fill('');
    await semuaTersimpan(page);
    expect((await selServer(page)).baris.map((b: any[]) => b[0])).toEqual([80.5, 70, null]);
  });

  test('pasting a column that starts with an empty mark keeps every grade with its student; a heading is left out and named', async ({ page }) => {
    await buatKelasLewatLayar(page);
    const sel = (p: string, i: number) => page.getByLabel(`${p}, ${SISWA[i]}`, { exact: true });
    await tempel(sel('Daily 1', 0), '-\n80\n90');
    await expect(sel('Daily 1', 1)).toHaveValue('80');
    await expect(sel('Daily 1', 2)).toHaveValue('90');
    await expect(sel('Daily 1', 0)).toHaveValue('');
    await tempel(sel('Test 1', 0), 'Test 1\n71\n72\n73');
    await expect(page.getByText('The heading "Test 1" was left out.')).toBeVisible();
    await semuaTersimpan(page);
    expect((await selServer(page)).baris.map((b: any[]) => b.slice(0, 2))).toEqual([[null, 71], [80, 72], [90, 73]]);
  });

  test('a first row that is no known heading is asked about before anything is written', async ({ page }) => {
    await buatKelasLewatLayar(page);
    const sel = (p: string, i: number) => page.getByLabel(`${p}, ${SISWA[i]}`, { exact: true });
    const tanya = page.getByRole('alertdialog', { name: 'Is the first row a heading?' });
    await tempel(sel('Daily 1', 0), 'Ulangan 1\n80\n85\n90');
    await expect(tanya).toContainText('The first row you pasted is "Ulangan 1"');
    const ya = tanya.getByRole('region', { name: 'Yes, leave it out' }), bukan = tanya.getByRole('region', { name: 'No, it is for the first student' });
    await expect(ya).toContainText(/Aditya Pranata\s*Daily 1: 80\s*Bella Anindya\s*Daily 1: 85/);
    await expect(bukan).toContainText(/Aditya Pranata\s*Daily 1: Ulangan 1\s*Bella Anindya\s*Daily 1: 80/);
    await periksa(page, 'heading question');
    await tanya.getByRole('button', { name: 'Cancel' }).click();
    await expect(tanya).toBeHidden();
    expect((await selServer(page)).baris.flat().every((n: any) => n === null), 'cancelled: nothing is written').toBe(true);

    await tempel(sel('Daily 1', 0), 'Ulangan 1\n80\n85\n90');
    await ya.getByRole('button').click();
    await expect(page.getByText('3 grades filled in. The heading "Ulangan 1" was left out.')).toBeVisible();
    // The teacher's own mark for a missed test: the first student stays the first student.
    await tempel(sel('Test 1', 0), 'belum\n71\n72');
    await bukan.getByRole('button').click();
    await expect(sel('Test 1', 0)).toHaveAttribute('aria-invalid', 'true');
    await sel('Test 1', 0).fill('');
    await semuaTersimpan(page);
    expect((await selServer(page)).baris.map((b: any[]) => b.slice(0, 2))).toEqual([[80, null], [85, 71], [90, 72]]);

    await page.getByRole('tab', { name: 'Students' }).click();
    await page.getByRole('button', { name: 'Paste names' }).click();
    const daftar = page.getByRole('dialog', { name: 'Add students' });
    await daftar.getByLabel('Student names').fill('Daftar siswa 7A\n1. Danu Wijaya\n2. Eka Rahmawati');
    await expect(daftar.getByRole('button', { name: /^Add/ })).toBeDisabled();
    await expect(daftar.getByText('The list starts with "Daftar siswa 7A".')).toBeVisible();
    await periksa(page, 'heading question for names');
    await daftar.getByRole('button', { name: 'Yes, leave it out' }).click();
    await daftar.getByRole('button', { name: 'Add 2 students' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Eka Rahmawati' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Daftar siswa' })).toHaveCount(0);
  });

  test('a student removed meanwhile: the others are saved, and the teacher sees what was typed for the removed one', async ({ page }) => {
    await buatKelasLewatLayar(page);
    const { lembar } = await selServer(page);
    await api(page.request, 'DELETE', `/api/siswa-nilai/${lembar.siswa[1].id}`);
    await tempel(page.getByLabel('Daily 1, Aditya Pranata', { exact: true }), '81\n82\n83');
    const kabar = page.getByRole('alert').filter({ hasText: '1 value could not be saved' });
    await expect(kabar).toContainText('Bella Anindya, Daily 1, Mathematics: 82. The student, assessment or subject was removed.');
    await semuaTersimpan(page);
    expect((await selServer(page)).baris.map((b: any[]) => b[0])).toEqual([81, 83]);
    await periksa(page, 'value that could not be saved');
    await kabar.getByRole('button', { name: 'OK, got it' }).click();
    await expect(kabar).toBeHidden();
  });

  test('publishing waits for grades that are not saved; a report card can be withdrawn and published again', async ({ page }) => {
    test.slow();
    await buatKelasLewatLayar(page);
    await tempel(page.getByLabel('Daily 1, Aditya Pranata', { exact: true }), BLOK.map(b => b.join('\t')).join('\n'));
    await semuaTersimpan(page);
    // Another remedial or predicate rule shows at once in the sheet.
    const akhir = page.getByRole('button', { name: 'How the final grade of Aditya Pranata was calculated' });
    await expect(akhir).toContainText('B');
    await page.getByRole('button', { name: 'More for this class' }).click();
    await page.getByRole('menuitem', { name: 'Predicates and remedial' }).click();
    const aturan = page.getByRole('dialog', { name: 'Predicates and remedial' });
    await aturan.getByLabel('B from').fill('82');
    await aturan.getByRole('button', { name: 'Save' }).click();
    await expect(aturan).toBeHidden();
    await expect(akhir).toContainText('C');

    await page.getByLabel('Final, Citra Lestari', { exact: true }).fill('941');
    await page.getByRole('tab', { name: 'Report cards' }).click();
    const belum = page.getByRole('alert').filter({ hasText: '1 entry in this class is not saved yet' });
    await expect(belum).toBeVisible();
    await periksa(page, 'report cards with an unsaved grade');
    await page.getByRole('button', { name: 'Publish 3 report cards' }).click();
    const tanya = page.getByRole('alertdialog');
    await tanya.getByRole('button', { name: 'Publish 3 report cards' }).click();
    await expect(tanya.getByText('1 entry in this class is not saved yet')).toBeVisible();
    await tanya.getByRole('button', { name: 'Cancel' }).click();
    await belum.getByRole('button', { name: 'Mathematics' }).click();
    await page.getByLabel('Final, Citra Lestari', { exact: true }).fill('94');
    await semuaTersimpan(page);
    await page.getByRole('tab', { name: 'Report cards' }).click();
    await expect(belum).toBeHidden();
    await page.getByRole('button', { name: 'Publish 3 report cards' }).click();
    await tanya.getByRole('button', { name: 'Publish 3 report cards' }).click();
    await expect(page.getByRole('button', { name: 'Everything is published' })).toBeVisible();

    await page.getByRole('button', { name: 'Open the report card of Bella Anindya' }).click();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(tanya).toContainText('It disappears from the parent page');
    await periksa(page, 'withdraw a report card');
    await tanya.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(page.getByText(/^Withdrawn on .* Parents do not see it/)).toBeVisible();
    await periksa(page, 'withdrawn report card');
    await page.getByRole('button', { name: 'All report cards' }).click();
    // Withdrawn on purpose: it does not go out again with the class.
    await expect(page.getByRole('button', { name: 'Open the report card of Bella Anindya' })).toContainText('Withdrawn');
    await expect(page.getByRole('link', { name: 'Print 2 report cards' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Everything is published' })).toBeVisible();
    await page.getByRole('button', { name: 'Open the report card of Bella Anindya' }).click();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await tanya.getByRole('button', { name: 'Publish 1 report card' }).click();
    await expect(page.getByText('Published', { exact: true })).toBeVisible();
  });

  test('conduct typed by two people: other fields are both kept, the same field is shown twice to choose from', async ({ page }) => {
    await buatKelasLewatLayar(page);
    await page.getByRole('tab', { name: 'Conduct' }).click();
    const sakit = page.getByLabel('Sick, days, Aditya Pranata');
    await expect(sakit).toBeVisible();
    const { kelas, lembar } = await selServer(page), siswaId = lembar.siswa[0].id;
    const orangLain = (isi: object, versi: number) => api(page.request, 'PUT', `/api/kelas-nilai/${kelas.id}/catatan`, { catatan: [{ siswaId, sikapPredikat: null, sikapDeskripsi: null, sakit: null, izin: null, alpa: null, ekskul: [], catatan: null, ...isi, versi }] });
    const server = async () => (await api(page.request, 'GET', `/api/kelas-nilai/${kelas.id}/catatan`)).find((c: any) => c.siswaId === siswaId);
    await orangLain({ izin: 3 }, 0);
    await sakit.fill('2');
    await semuaTersimpan(page);
    await expect(page.getByLabel('Excused, days, Aditya Pranata')).toHaveValue('3');
    expect(await server()).toMatchObject({ sakit: 2, izin: 3, versi: 2 });

    await orangLain({ sakit: 5, izin: 3 }, 2);
    await sakit.fill('1');
    const beda = page.getByRole('alert').filter({ hasText: 'Someone else changed the same field for Aditya Pranata' });
    await expect(beda).toContainText('Sick: 1');
    await expect(beda).toContainText('Sick: 5');
    await periksa(page, 'conduct conflict');
    await beda.getByRole('button', { name: 'Use mine' }).click();
    await semuaTersimpan(page);
    await expect(beda).toBeHidden();
    expect(await server()).toMatchObject({ sakit: 1, izin: 3 });
  });

  test('a lost connection says so and saves by itself later; a cell changed by someone else is not overwritten', async ({ page }) => {
    await buatKelasLewatLayar(page);
    const sel = (i: number) => page.getByLabel(`Daily 1, ${SISWA[i]}`, { exact: true });
    await page.route('**/api/mapel-nilai/*/nilai', r => r.abort());
    await sel(0).fill('80');
    await sel(0).press('Enter');
    await expect(page.getByText('Not saved. We keep trying.')).toBeVisible();
    await expect(sel(0)).toHaveValue('80');
    await page.unroute('**/api/mapel-nilai/*/nilai');
    await semuaTersimpan(page);

    const { kelas, lembar } = await selServer(page);
    const s = lembar.siswa[1], p = lembar.mapel.komponen[0].penilaian[0];
    await api(page.request, 'PUT', `/api/mapel-nilai/${kelas.mapel[0].id}/nilai`, { sel: [{ penilaianId: p.id, siswaId: s.id, nilai: 65, versi: 0 }] });
    await sel(1).fill('75');
    await sel(1).press('Enter');
    const bentrok = page.getByRole('alert').filter({ hasText: 'Someone else changed 1 grade' });
    await expect(bentrok).toBeVisible();
    await expect(sel(1)).toHaveValue('65');
    await periksa(page, 'conflict');
    await bentrok.getByRole('button', { name: 'Use mine: 75' }).click();
    await expect(sel(1)).toHaveValue('75');
    await semuaTersimpan(page);
    await expect(bentrok).toBeHidden();
    expect((await selServer(page)).baris[1][0]).toBe(75);
  });

  test('import from a file shows first what will change', async ({ page }) => {
    await buatKelasLewatLayar(page);
    await page.getByRole('button', { name: 'Import from Excel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import grades from Excel' });
    await dialog.getByLabel('Excel or CSV file').setInputFiles({ name: 'nilai.csv', mimeType: 'text/csv', buffer: Buffer.from('No;Nama;Daily 1;Test 1\n1;CITRA LESTARI;95;88,5\n2;Aditya Pranata;80;999\n3;Nama Lain;70;70\n') });
    await expect(dialog.getByText('Not in this class, skipped: Nama Lain')).toBeVisible();
    await expect(dialog.getByText('Not in the file: Bella Anindya')).toBeVisible();
    await expect(dialog.getByText('Not a valid grade, skipped: 1')).toBeVisible();
    await periksa(page, 'import');
    await dialog.getByRole('button', { name: 'Import 3 grades' }).click();
    await expect(page.getByLabel('Test 1, Citra Lestari', { exact: true })).toHaveValue('88.5');
    await semuaTersimpan(page);
    expect((await selServer(page)).baris).toEqual([[80, null, null, null, null], [null, null, null, null, null], [95, 88.5, null, null, null]]);
  });

  test('conduct, own description, and a change after publishing', async ({ page }) => {
    test.slow();
    await buatKelasLewatLayar(page);
    await tempel(page.getByLabel('Daily 1, Aditya Pranata', { exact: true }), BLOK.map(b => b.join('\t')).join('\n'));
    await semuaTersimpan(page);
    await page.getByRole('tab', { name: 'Conduct' }).click();
    await page.getByRole('radiogroup', { name: 'Conduct of Aditya Pranata' }).getByRole('radio', { name: 'A' }).click();
    await page.getByLabel('Sick, days, Aditya Pranata').fill('2');
    await page.getByRole('button', { name: 'Description, activities and note for Aditya Pranata' }).click();
    await page.getByLabel('Note from the homeroom teacher').fill('Keep it up.');
    await periksa(page, 'conduct');
    // Straight to another tab: what was typed must not be lost.
    await page.getByRole('tab', { name: 'Report cards' }).click();
    await page.getByRole('button', { name: 'Open the report card of Aditya Pranata' }).click();
    const kertas = page.locator('[data-rapor]');
    await expect(kertas).toContainText('Aditya mencapai nilai 81');
    await expect(kertas).toContainText('Keep it up.');
    await expect(kertas).toContainText('2 hari');
    await page.getByRole('button', { name: 'Edit the description for Mathematics' }).click();
    const dialog = page.getByRole('dialog', { name: 'Mathematics, Aditya Pranata' });
    await dialog.getByLabel('Description').fill('Aditya memahami pecahan dengan baik.');
    await dialog.getByRole('button', { name: 'Save description' }).click();
    await expect(kertas).toContainText('Aditya memahami pecahan dengan baik.');
    await periksa(page, 'report card preview');
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish 1 report card' }).click();
    await expect(page.getByText('Published', { exact: true })).toBeVisible();

    await page.getByRole('tab', { name: 'Grades' }).click();
    await page.getByLabel('Final, Aditya Pranata', { exact: true }).fill('100');
    await page.getByLabel('Final, Aditya Pranata', { exact: true }).press('Enter');
    await semuaTersimpan(page);
    await page.getByRole('tab', { name: 'Report cards' }).click();
    await expect(page.getByRole('button', { name: 'Open the report card of Aditya Pranata' })).toContainText('Changed since publishing');
    // The printed one is still the frozen version.
    await page.goto(`/nilai/${idKelas(page)}/cetak`);
    await expect(page.locator('[data-rapor]')).toHaveCount(1);
    await expect(page.locator('[data-rapor]')).toContainText('81');
  });

  test('a school teacher signs up and lands on the grades', async ({ page }) => {
    const u = unik();
    await page.goto('/daftar');
    await page.getByLabel('Your name').fill('Rani Pratiwi');
    await page.getByLabel('Email').fill(`e2e-${u}@contoh.test`);
    await page.getByLabel('Password', { exact: true }).fill(`sandi-uji-${u}`);
    await page.getByRole('radio', { name: /School teacher/ }).click();
    await page.getByLabel('School name').fill(`SMP Uji ${u}`);
    await page.getByRole('button', { name: /^Sign up$/ }).click();
    await expect(page).toHaveURL(/\/nilai$/);
    await expect(page.getByText('No classes yet')).toBeVisible();
    await periksa(page, 'empty class list');
    await page.goto('/tugas');
    await expect(page).toHaveURL(/\/nilai$/);
  });

  test('the demo has a class, and the parent of a linked student sees the report card', async ({ page }) => {
    test.slow();
    await masukDemo(page);
    await page.goto('/nilai');
    await page.getByRole('link', { name: /7A/ }).click();
    await expect(page.getByRole('table')).toBeVisible();
    await periksa(page, 'demo grade sheet');
    const kelas = await api(page.request, 'GET', `/api/kelas-nilai/${idKelas(page)}`);
    const muridId = kelas.siswa.find((s: any) => s.muridId).muridId;
    const murid = await api(page.request, 'GET', `/api/murid/${muridId}`);
    const wali = await api(page.request, 'GET', `/api/wali/${murid.waliId ?? murid.wali.id}`);
    await page.goto(new URL(wali.tautanPortal).pathname);
    await page.getByRole('link', { name: /7A.*(View|Lihat)/ }).click();
    await expect(page.locator('[data-rapor]')).toContainText('Citra Lestari');
    await periksa(page, 'report card for parents');
  });

  test('Tab at the end of a row goes on with the next student', async ({ page }) => {
    await daftarAkun(page, 'privat');
    const { id } = await api(page.request, 'POST', '/api/kelas-nilai', { nama: '8B', tahunAjaran: '2026/2027', semester: 1 });
    await api(page.request, 'POST', `/api/kelas-nilai/${id}/siswa`, { siswa: SISWA.map(nama => ({ nama })) });
    await api(page.request, 'POST', `/api/kelas-nilai/${id}/mapel`, { nama: ['Science'], kkm: 75, skema: 'tradisional' });
    await page.goto(`/nilai/${id}`);
    const semua = page.getByRole('row', { name: new RegExp(SISWA[0]!) }).getByRole('textbox');
    await semua.last().focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('row', { name: new RegExp(SISWA[1]!) }).getByRole('textbox').first()).toBeFocused();
  });

  test('a whole class with twelve subjects: every component is in view and each student is one printed page', async ({ page }) => {
    test.slow();
    await daftarAkun(page, 'privat');
    const { id } = await api(page.request, 'POST', '/api/kelas-nilai', { nama: '7C', tahunAjaran: '2026/2027', semester: 1, waliKelas: 'Rani Pratiwi' });
    await api(page.request, 'POST', `/api/kelas-nilai/${id}/siswa`, { siswa: Array.from({ length: 32 }, (_, i) => ({ nama: `Siswa Contoh ${i + 1}` })) });
    await api(page.request, 'POST', `/api/kelas-nilai/${id}/mapel`, { nama: ['Matematika', 'Bahasa Indonesia', 'Bahasa Inggris', 'IPA', 'IPS', 'PPKn', 'Pendidikan Agama', 'Seni Budaya', 'PJOK', 'Informatika', 'Prakarya', 'Bahasa Daerah'], kkm: 75, skema: 'tradisional' });
    const k = await api(page.request, 'GET', `/api/kelas-nilai/${id}`);
    for (const [m, mapel] of k.mapel.entries()) await api(page.request, 'PUT', `/api/mapel-nilai/${mapel.id}/nilai`, { sel: mapel.komponen.flatMap((c: any) => c.penilaian).flatMap((p: any, j: number) => k.siswa.map((s: any, i: number) => ({ penilaianId: p.id, siswaId: s.id, nilai: 68 + (i * 7 + j * 5 + m * 3) % 31, versi: 0 }))) });
    await api(page.request, 'PUT', `/api/kelas-nilai/${id}/catatan`, { catatan: k.siswa.map((s: any) => ({ siswaId: s.id, sikapPredikat: 'A', sikapDeskripsi: 'Sopan dan tepat waktu.', sakit: 1, izin: 0, alpa: 0, ekskul: [{ nama: 'Pramuka', keterangan: 'Sangat baik' }], catatan: 'Pertahankan semangat belajarnya.', versi: 0 })) });
    await api(page.request, 'POST', `/api/kelas-nilai/${id}/terbit`, {});

    await page.goto(`/nilai/${id}?tab=nilai`);
    const kisi = page.getByRole('table');
    await expect(kisi).toBeVisible();
    expect(await kisi.evaluate(el => el.scrollWidth <= el.parentElement!.clientWidth), 'the traditional template fits without scrolling sideways').toBe(true);

    await page.goto(`/nilai/${id}/cetak`);
    await expect(page.locator('[data-rapor]')).toHaveCount(32);
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length).toBe(32);
  });
});
