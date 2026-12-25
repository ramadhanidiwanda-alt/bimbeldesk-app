import { expect, test } from '@playwright/test';
import { AKHIR, BLOK, buatKelasLewatLayar, periksa, selServer, semuaTersimpan, SISWA, terbitkanDanCetak } from './nilai-langkah.js';

test('phone: one assessment at a time, next goes down the list, publish and print', async ({ page }) => {
  test.slow();
  await buatKelasLewatLayar(page);
  const nama = ['Daily 1', 'Test 1', 'Homework 1', 'Mid-term', 'Final'];
  for (const [j, p] of nama.entries()) {
    await page.getByLabel(`${p}, ${SISWA[0]}`, { exact: true }).tap();
    for (const [i, s] of SISWA.entries()) {
      await expect(page.getByLabel(`${p}, ${s}`, { exact: true })).toBeFocused();
      await page.keyboard.type(String(BLOK[i]![j]));
      await page.keyboard.press('Enter');
    }
    await expect(page.getByText(/^3 of 3 filled in/)).toBeVisible();
    if (j === 0) await periksa(page, 'phone list');
    if (j < 4) await page.getByRole('button', { name: 'Next assessment' }).tap();
  }
  for (const [i, s] of SISWA.entries()) await expect(page.getByRole('button', { name: `How the final grade of ${s} was calculated` })).toContainText(AKHIR[i]!);
  await semuaTersimpan(page);
  expect((await selServer(page)).baris).toEqual(BLOK);
  // Nothing may push the page sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await terbitkanDanCetak(page, 3);
});
