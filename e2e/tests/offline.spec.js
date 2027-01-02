const { test, expect, openSample } = require('./fixtures');

test('app works offline and syncs queued changes when back online', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  // Simulate no signal across reloads without triggering Chromium network console errors.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (...a) => (sessionStorage.getItem('test:offline') ? Promise.reject(new TypeError('Failed to fetch')) : real(...a));
  });
  await openSample(page);

  // Verify the generated Service Worker script is served with the app shell.
  const swRes = await page.request.get('/sw.js');
  expect(swRes.status()).toBe(200);
  const swText = await swRes.text();
  expect(swText).toContain('"/app/"');
  expect(swText).toContain('caches.open');

  // Go offline and reload: IndexedDB restores the cached session and Book without errors.
  await page.evaluate(() => sessionStorage.setItem('test:offline', '1'));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.offline-bar')).toContainText('Offline');
  await page.screenshot({ path: test.info().outputPath('desktop-offline-viewing.png') });

  // Record a rent payment while offline.
  await page.getByRole('navigation').getByRole('button', { name: 'Units' }).click();
  await page.locator('.tile[aria-label^="BA-1B,"]').click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();

  // Verify the offline banner shows 1 pending change, and persists across an offline reload.
  await expect(page.locator('.offline-bar')).toContainText('1 change');
  await page.reload();
  await expect(page.locator('.offline-bar')).toContainText('1 change');

  // Income and expenses can be added without a signal too.
  await page.getByRole('navigation').getByRole('button', { name: 'Money' }).click();
  await page.getByRole('button', { name: 'Add income or expense' }).click();
  await dialog.getByRole('button', { name: 'Expense', exact: true }).click();
  await dialog.getByLabel('Amount (₱)').fill('1500');
  await dialog.getByRole('button', { name: 'Repairs' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.source', { hasText: 'Repairs' })).toContainText('₱1,500');
  await expect(page.locator('.offline-bar')).toContainText('2 changes');

  // Open the Pending changes dialog and screenshot it.
  await page.locator('.offline-bar').getByRole('button', { name: /Review/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Pending changes');
  await expect(page.getByRole('dialog')).toContainText('BA-1B');
  await page.screenshot({ path: test.info().outputPath('desktop-offline-pending.png') });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // Come back online: queued change syncs automatically and persists on the server.
  await page.evaluate(() => {
    sessionStorage.removeItem('test:offline');
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.locator('.offline-bar')).toBeHidden({ timeout: 10000 });

  // Verify the payment is really on the server.
  const book = await (await page.request.get('/api/rentals/book')).json();
  const unit = book.units.find((u) => u.code === 'BA-1B');
  const paidCount = book.payments.filter((p) => p.unit_id === unit.id).length;
  expect(paidCount).toBeGreaterThan(0);
  expect(book.money).toMatchObject([{ kind: 'expense', name: 'Repairs', amount: 1500, on: '2026-12-08' }]);
});
