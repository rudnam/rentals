// What's new: the notes in web/src/updates, and the dot until they're read.
const { test, expect, openSample } = require('./fixtures');

const dots = (page) => page.locator('.has-new');
const settings = (page) => page.locator('.month').getByRole('button', { name: 'Settings' });

// Closing a dialog goes back in the history, which a reload would cut short.
const closed = (page) => page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.dialog);

test('a dot leads to what’s new, and goes once it’s read', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSample(page); // a browser that used the app before there were notes
  await expect(settings(page)).toHaveClass(/has-new/);
  await page.screenshot({ path: test.info().outputPath('phone-whats-new-dot.png') });
  await settings(page).click();
  await page.getByRole('button', { name: 'What’s new' }).click();
  const log = page.getByRole('dialog', { name: 'What’s new' });
  const notes = log.getByRole('listitem');
  await expect(log.getByRole('heading', { level: 3 }).last()).toHaveText('Dec 24, 2026');
  await expect(log.locator('.fresh')).toHaveCount(await notes.count());
  await log.getByRole('button', { name: 'Close' }).click();
  await closed(page);
  await expect(dots(page)).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'What’s new' }).click();
  await expect(notes.first()).toBeVisible();
  await expect(log.locator('.fresh')).toHaveCount(0);
  await log.getByRole('button', { name: 'Close' }).click();
  await closed(page);

  // A note added since is the only one marked.
  await page.evaluate(() => {
    const seen = JSON.parse(localStorage.getItem('rentals.updates'));
    localStorage.setItem('rentals.updates', JSON.stringify(seen.slice(1)));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'What’s new' })).toHaveClass(/has-new/);
  await page.getByRole('button', { name: 'What’s new' }).click();
  await expect(log.locator('.fresh')).toHaveCount(1);
});

test('nothing is new to someone new', async ({ page }) => {
  await openSample(page, { howTo: true });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await closed(page);
  await expect(dots(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /units still owe rent/, level: 1 })).toBeVisible();
  await expect(dots(page)).toHaveCount(0);
});
