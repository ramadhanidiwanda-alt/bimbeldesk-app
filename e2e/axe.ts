import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Runs axe (WCAG A and AA). Fails only for critical/serious; the rest are printed in brief. */
export async function periksa(page: Page, nama: string) {
  const hasil = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const berat = hasil.violations.filter(v => (v.impact === 'critical' || v.impact === 'serious'));
  const ringan = hasil.violations.filter(v => v.impact !== 'critical' && v.impact !== 'serious');
  if (ringan.length) console.log(`[a11y ${nama}] moderate/minor: ${ringan.map(v => `${v.id}(${v.nodes.length})`).join(', ')}`);
  const ringkas = berat.map(v => `${v.id} [${v.impact}] x${v.nodes.length}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
  expect(ringkas, `accessibility violations in ${nama}`).toEqual([]);
}
