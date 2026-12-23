// The demo: anyone can try the app with Bagong Anyo sample data without an account.
const { test, expect } = require('./fixtures');

test('the introduction page opens a demo with sample data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the Demo' }).first().click();
  await expect(page.getByRole('note')).toContainText('This is a demo with sample data.');
  await expect(page.getByText('BA-1A', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/$/); // ?demo is gone, so a reload doesn't start another
  await expect(page.getByRole('banner')).toContainText('Demo');

  // From the demo to an account of one's own.
  await page.getByRole('button', { name: 'Create your account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
});

test('the sign-in screen offers the demo, and ending it signs out', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByText('BA-1A', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End demo' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
