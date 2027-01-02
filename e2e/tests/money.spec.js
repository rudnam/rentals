// Home's one-tap payments, and Money: income and expenses by month.
const { test, expect, openSample } = require('./fixtures');

const section = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
const source = (page, name) => page.locator('.source', { hasText: name });
const message = (page) => page.getByRole('status').last();

test('everything a unit owes now is paid in one tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSample(page);
  const big = page.getByRole('heading', { level: 1 });
  const card = page.locator('.card-of', { hasText: 'Hill' });
  await expect(big).toHaveText('₱25,210 to collect from 26 units');
  await expect(card.locator('.top')).toHaveText('Hill₱7,000 received₱7,000to collect');
  await card.getByRole('button', { name: 'Hill-B paid ₱7,000' }).click();
  await expect(message(page)).toContainText('Hill-B ₱7,000 recorded');
  await expect(big).toHaveText('₱18,210 to collect from 25 units');
  await expect(card.locator('.top')).toHaveText('Hill₱14,000 receivedAll paid');
  await expect(page.locator('.latest .payment').first()).toHaveText('Dec 10Hill-B rent₱7,000');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(big).toHaveText('₱25,210 to collect from 26 units');

  // On Units only unpaid rent is filled; water alone is a number in colour, and what's paid steps back.
  await section(page, 'Units');
  const tile = (code) => page.locator(`.tile[aria-label^="${code},"]`);
  await expect(tile('BA-4B')).toHaveClass(/owes-rent/);
  await expect(tile('Hill-B')).toHaveClass(/owes-rent/);
  await expect(tile('BA-4A')).toHaveClass(/owes-water/);
  await expect(tile('Hill-A')).toHaveClass(/settled/);
  await section(page, 'Home');

  // A long card starts short. A unit's name opens the whole form, for part of it or another day.
  const long = page.locator('.card-of').first();
  await expect(long.getByRole('listitem')).toHaveCount(7);
  await long.getByRole('button', { name: 'Show all 24' }).click();
  await expect(long.getByRole('listitem')).toHaveCount(24);
  await long.getByRole('button', { name: /^BA-4B, ₱3,135 due, Rest of rent, and water/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('3135');
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await dialog.getByLabel('Amount (₱)').fill('3000');
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await dialog.getByLabel('Date paid').fill('2026-12-09');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(big).toHaveText('₱22,210 to collect from 26 units');
  await expect(long.getByRole('button', { name: /^BA-4B, ₱135 due, Water/ })).toBeVisible();
});

test('income and expenses are added up by month, with what is typed in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const shot = async (label) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`phone-money-${label}.png`) });
  };
  const add = async ({ kind, amount, name, date, monthly }) => {
    await page.getByRole('button', { name: 'Add income or expense' }).click();
    if (kind) await dialog.getByRole('button', { name: kind, exact: true }).click();
    await dialog.getByLabel('Amount (₱)').fill(amount);
    await dialog.getByLabel(kind === 'Expense' ? 'For' : 'From').fill(name);
    if (date) await dialog.getByLabel('Date').fill(date);
    if (monthly) await dialog.getByRole('switch', { name: 'Every month' }).check();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  const month = page.getByRole('heading', { level: 1 });
  const tab = (name) => page.getByRole('group').getByRole('button', { name: new RegExp(`^${name}`) });

  // The rent and the water company's bill are there already.
  await section(page, 'Money');
  await expect(month).toHaveText('December 2026');
  await expect(source(page, 'Hill')).toContainText('₱7,000');
  await expect(tab('Expenses')).toContainText('₱6,210');

  await add({ amount: '10,651.22', name: 'Pension', date: '2026-10-05', monthly: true });
  await expect(month).toHaveText('October 2026'); // where it went
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(month).toHaveText('December 2026');
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await expect(source(page, 'Pension')).toContainText('Every month');
  await expect(page.locator('svg.pie')).toHaveAttribute('aria-label', /Pension \d+\.\d%/);
  await shot('1-income');
  await add({ kind: 'Expense', amount: '3500', name: 'Repairs' });
  await expect(tab('Expenses')).toContainText('₱9,710');
  await expect(tab('Expenses')).toHaveAttribute('aria-pressed', 'true');
  await expect(source(page, 'Manila Water')).toContainText('₱6,210');
  await shot('2-expenses');

  // A new amount from December on leaves the months before as they were.
  await tab('Income').click();
  await source(page, 'Pension').click();
  await shot('3-pension');
  await dialog.getByRole('button', { name: /Every month/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('11000');
  await shot('4-change');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(source(page, 'Pension')).toContainText('₱11,000');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(source(page, 'Pension')).toContainText('₱10,651.22');
  await page.getByRole('button', { name: 'Next month' }).click();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(source(page, 'Pension')).toContainText('₱10,651.22');

  // It can stop, and the year adds up what came.
  await source(page, 'Pension').click();
  await dialog.getByRole('button', { name: /Every month/ }).click();
  await dialog.getByRole('button', { name: 'Stop from December 2026' }).click();
  await expect(source(page, 'Pension')).toHaveCount(0);
  await page.getByRole('button', { name: 'Year', exact: true }).click();
  await expect(month).toHaveText('2026');
  await expect(source(page, 'Pension')).toContainText('₱21,302.44');
  await shot('5-year');

  // A payment opens from here too, and the list of all of them.
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await source(page, 'Hill').click();
  await dialog.getByRole('button', { name: /Hill-A/ }).click();
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('7000');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'All payments' }).click();
  await expect(page.getByRole('heading', { name: 'Payments', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Money' }).click();
  await expect(month).toHaveText('December 2026');

  // What was added is in the history.
  await page.goto('/app/#/changes');
  await expect(page.locator('.change').first()).toContainText('Pension changed');
});
