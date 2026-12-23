// Core Rentals flows: Water Billing, Rent & Overdue, and Print Slips.
const { test, expect } = require('./fixtures');

test('water billing, rent overdue, and print slips work end to end', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Try the demo' }).click();

  // 1. Water Billing tab
  await expect(page.getByText('₱44.69 / cu.m')).toBeVisible();
  const input1A = page.getByLabel('Present reading for BA-1A');
  await input1A.fill('15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('140 cu.m')).toBeVisible();

  // 2. Rent & Overdue tab
  await page.getByRole('tab', { name: /Rent & Overdue/i }).click();
  await expect(page.getByText('GP-T3-15C')).toBeVisible();
  await page.getByRole('button', { name: 'Lifehomes' }).click();
  await expect(page.getByText('Lh-B')).toBeVisible();
  await expect(page.getByText('GP-T3-15C')).toBeHidden();

  // Mark an overdue item paid
  await page.getByRole('button', { name: 'Mark Paid' }).first().click();
  await expect(page.getByText("Apr '21")).toBeHidden();

  // 3. Print Slips tab
  await page.getByRole('tab', { name: /Print Slips/i }).click();
  await expect(page.getByRole('button', { name: 'Print All Slips' })).toBeVisible();
  await expect(page.locator('.slip-card')).toHaveCount(24);
});
