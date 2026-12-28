// Browsertests: Playwright opent de app in een nagebootste gsm en voert stappen uit zoals jij dat zou doen.
// Uitvoeren:  npm run test:e2e
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const FAKE = fileURLToPath(new URL('./fake-supabase.js', import.meta.url));
const HISTORY = fileURLToPath(new URL('./fixtures/history.json', import.meta.url));

// Voor elke test: de echte Supabase vervangen door de nagebootste, en geen service worker (cache) gebruiken.
test.beforeEach(async ({ page, context }) => {
  await context.route('**/js/vendor/supabase.js', r => r.fulfill({ path: FAKE, contentType: 'text/javascript' }));
  await context.route('https://raw.githubusercontent.com/**', r => r.abort());
  await page.addInitScript(() => { Object.defineProperty(navigator, 'serviceWorker', { value: undefined }); });
  await page.goto('/');
});

// Hulpfunctie: de verzonnen geschiedenis inladen via Schema → Backup terugzetten.
async function importHistory(page) {
  await page.click('[data-v=plan]');
  await page.setInputFiles('#importFile', HISTORY);
  await expect(page.locator('#confirm')).toBeVisible();
  await page.click('#cYes');
  await expect(page.locator('#status')).toContainText('teruggezet');
}
// Hulpfunctie: een dag kiezen op het Vandaag-scherm en de training starten.
async function startDay(page, name) {
  await page.click('[data-v=start]');
  await page.locator('#startDays button', { hasText: name }).click();
  await page.click('#goTrain');
}

test('startscherm toont de volgende training en vier tabbladen', async ({ page }) => {
  await expect(page.locator('#startNext h2')).toHaveText('Upper A');
  await expect(page.locator('#tabbar button')).toHaveCount(4);
});

test('automatisch zwaarder als vorige keer alle sets op max zaten', async ({ page }) => {
  await importHistory(page);
  await startDay(page, 'Upper A');
  // vorige keer 60 kg × 10 (max van 6-10) → vandaag 62,5 kg × 6
  await expect(page.locator('[data-ex="ua1"] input[data-i="0"][data-k="0"]')).toHaveAttribute('placeholder', '62.5');
  await expect(page.locator('[data-ex="ua1"] input[data-i="0"][data-k="1"]')).toHaveAttribute('placeholder', '6');
  await expect(page.locator('[data-ex="ua1"] .up')).toContainText('Zwaarder');
});

test('vinkje neemt het voorstel over en start de rusttimer', async ({ page }) => {
  await importHistory(page);
  await startDay(page, 'Upper A');
  await page.click('[data-ex="ua1"] [data-chk="0"]');
  await expect(page.locator('[data-ex="ua1"] input[data-i="0"][data-k="0"]')).toHaveValue('62.5');
  await expect(page.locator('#timer')).toHaveClass(/on/);
});

test('superset: de rusttimer start pas na de laatste oefening', async ({ page }) => {
  await importHistory(page);
  await startDay(page, 'Upper A');
  await page.click('#exSel');
  await page.locator('.exlist button', { hasText: 'Biceps curl + Triceps pushdown' }).click();
  await expect(page.locator('#exFocus .focus')).toHaveCount(2);
  await page.click('[data-ex="ua6"] [data-chk="0"]');
  await expect(page.locator('#timer')).not.toHaveClass(/on/);
  await page.click('[data-ex="ua7"] [data-chk="0"]');
  await expect(page.locator('#timer')).toHaveClass(/on/);
});

test('afronden toont het totaal getilde gewicht', async ({ page }) => {
  await importHistory(page);
  await startDay(page, 'Upper A');
  await page.click('[data-ex="ua1"] [data-chk="0"]');
  await page.click('#tStop');
  await page.click('#finishBtn2');
  await page.click('#finSave');
  await expect(page.locator('#doneView')).toBeVisible();
  await expect(page.locator('#doneKg')).toHaveText('375'); // 62,5 kg × 6
  await page.click('#doneOk');
  await expect(page.locator('#doneView')).toBeHidden();
});

test('gewicht snel toevoegen via de plusknop', async ({ page }) => {
  await page.click('#fab');
  await page.click('#sheetBody [data-quick=weight]');
  await page.fill('#qW', '104,6');
  await page.click('#qSave');
  await expect(page.locator('.tile[data-quick=weight] b')).toHaveText('104,6');
});
