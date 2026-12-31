const { test, expect, openSample } = require('./fixtures');

test('app works offline and syncs queued changes when back online', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);

  // Wait for the Service Worker to install and control the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Go offline and reload: the Service Worker serves /app/ and IndexedDB restores the Book.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.offline-bar')).toContainText('Offline');
  await page.screenshot({ path: test.info().outputPath('desktop-offline-viewing.png') });

  // Record a rent payment while offline.
  await page.getByRole('navigation').getByRole('button', { name: 'Units' }).click();
  await page.locator('.unit-list button', { hasText: 'BA-1B' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();

  // Verify the offline banner shows 1 pending change, and persists across an offline reload.
  await expect(page.locator('.offline-bar')).toContainText('1 change');
  await page.reload();
  await expect(page.locator('.offline-bar')).toContainText('1 change');

  // Open the Pending changes dialog and screenshot it.
  await page.locator('.offline-bar').getByRole('button', { name: /Review/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Pending changes');
  await expect(page.getByRole('dialog')).toContainText('BA-1B');
  await page.screenshot({ path: test.info().outputPath('desktop-offline-pending.png') });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  // Come back online: queued change syncs automatically and persists on the server.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.offline-bar')).toBeHidden({ timeout: 10000 });

  // Verify the payment is really on the server.
  const book = await (await page.request.get('/api/rentals/book')).json();
  const unit = book.units.find((u) => u.code === 'BA-1B');
  const paidCount = book.payments.filter((p) => p.unit_id === unit.id).length;
  expect(paidCount).toBeGreaterThan(0);
});
