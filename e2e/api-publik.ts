// Shared by the pc and phone specs of the API settings and documentation.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** No serious accessibility violation (WCAG A/AA) on the page as it is now, open dialogs included. */
export async function periksaAxe(page: Page) {
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}
export async function lebarPas(page: Page) {
  const [isi, layar] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(isi).toBeLessThanOrEqual(layar! + 1);
}
/** Makes a read-everything key through the form and returns it as shown, once. */
export async function buatKunciLewatUi(page: Page, nama: string): Promise<string> {
  await page.getByRole('button', { name: 'New key' }).click();
  const form = page.getByRole('dialog', { name: 'New key' });
  await form.getByLabel('Name').fill(nama);
  await form.getByRole('button', { name: 'Make key' }).click();
  await expect(form.getByText('Tick at least one.')).toBeVisible();
  await form.getByRole('button', { name: 'Read everything' }).click();
  await expect(form.getByRole('checkbox', { name: 'Read: Students' })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: 'Change: Students' })).not.toBeChecked();
  // Change brings Read along, and Read cannot leave without Change.
  await form.getByRole('button', { name: 'Clear' }).click();
  await form.getByRole('checkbox', { name: 'Change: Packages' }).check();
  await expect(form.getByRole('checkbox', { name: 'Read: Packages' })).toBeChecked();
  await expect(form.getByText('Change also issues invoices')).toBeVisible();
  await form.getByRole('checkbox', { name: 'Read: Packages' }).uncheck();
  await expect(form.getByRole('checkbox', { name: 'Change: Packages' })).not.toBeChecked();
  await form.getByRole('button', { name: 'Read everything' }).click();
  await periksaAxe(page);
  await form.getByRole('button', { name: 'Make key' }).click();
  const jadi = page.getByRole('dialog', { name: 'Your new key' });
  const kunci = (await jadi.getByRole('textbox', { name: 'API key' }).textContent())!;
  await jadi.getByRole('button', { name: 'I have stored it' }).click();
  await expect(jadi).toBeHidden();
  return kunci;
}
