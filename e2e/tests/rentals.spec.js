// The landlord's month, on the demo's sample data.
const { test, expect, signUp } = require('./fixtures');

async function openDemo(page) {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}
const section = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
const unit = (page, code) => page.locator('main').getByRole('button', { name: new RegExp(`^${code} `) }).click();
const details = (page) => page.getByRole('region', { name: 'Unit details' });
const message = (page) => page.getByRole('status').last();

test('a reading changes what everyone pays', async ({ page }) => {
  await openDemo(page);
  await section(page, 'Water');
  await expect(page.locator('.totals')).toContainText('₱44.69');
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = Number(await reading.inputValue());
  await reading.fill(String(was + 2));
  await reading.press('Enter'); // on to the next meter
  await expect(page.getByLabel('Present reading for BA-1B')).toBeFocused();
  await expect(page.locator('.totals')).toContainText('140');
  await expect(page.locator('.totals')).toContainText('₱44.05');

  // Lower than last month: a typing mistake, or a new meter.
  await reading.fill('1');
  await page.getByRole('button', { name: 'Check this' }).click();
  await page.getByLabel('Old meter, last reading').fill(String(was));
  await page.getByRole('button', { name: 'Save meter change' }).click();
  await expect(page.getByRole('button', { name: 'Check this' })).toBeHidden();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Check this' })).toBeVisible();
  await reading.fill(String(was));
  await expect(page.locator('.totals')).toContainText('₱44.69');
  await page.reload();
  await expect(reading).toHaveValue(String(was));
});

test('payments and overdue months, with undo', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await page.getByRole('combobox', { name: 'Unit' }).selectOption('BA-1A');
  const amount = page.getByLabel('Amount (₱)');
  await expect(amount).not.toHaveValue(''); // what they owe
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('BA-1A');
  await expect(page.getByRole('heading', { name: 'Latest payments' }).locator('..')).toContainText('BA-1A');

  await section(page, 'Units');
  await page.getByRole('button', { name: 'Overdue', exact: true }).first().click();
  await page.locator('.unit-list button').first().click();
  const items = details(page).locator('.overdue-item');
  await expect(items.first()).toBeVisible(); // the details have opened
  const n = await items.count();
  await details(page).getByRole('button', { name: /^Mark .* paid$/ }).first().click();
  await expect(items).toHaveCount(n - 1);
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(items).toHaveCount(n);

  // The details are a step in the history, so Back closes them.
  await page.goBack();
  await expect(page.locator('.desk')).not.toHaveClass(/with-pane/);
});

test('a tenant leaves and another moves in', async ({ page }) => {
  await openDemo(page);
  await section(page, 'Units');
  await page.getByLabel('Find a unit').fill('BA-1A');
  await unit(page, 'BA-1A');
  await details(page).getByRole('button', { name: 'Move tenant out' }).click();
  await page.getByLabel('Rent still owed (₱)').fill('1500');
  await page.getByRole('button', { name: 'Mark as vacant' }).click();
  await expect(details(page)).toContainText('Vacant since');
  await expect(details(page)).toContainText('Previous tenant');
  await expect(details(page)).toContainText('₱1,500');

  await details(page).getByRole('button', { name: 'Move in a tenant' }).click();
  await page.getByLabel('Rent (₱)', { exact: true }).fill('8000');
  await page.getByLabel('First rent, if partial (₱)').fill('4000');
  await page.getByRole('button', { name: 'Move in', exact: true }).click();
  await expect(details(page)).toContainText('First month');
  await expect(details(page)).toContainText('₱4,000');
  await expect(details(page)).toContainText('Previous tenant');
});

test("last month's water is due until the new cut-off, then overdue", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await openDemo(page);
  const figure = (name) => page.locator('.figure', { hasText: name });
  await page.getByRole('button', { name: 'Nov 11 – Dec 10 Cut-off Dec 19' }).click();
  await page.getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await expect(page.getByRole('button', { name: 'Dec 11 – Jan 10 Cut-off Jan 19' })).toBeVisible();
  await expect(figure("Water received, Dec '26 bill")).toContainText('0 of 24 units');
  await expect(figure('Overdue, all months')).toContainText('19 units'); // one more: a rent not paid
  await page.screenshot({ path: test.info().outputPath('new-month.png'), fullPage: true });

  await page.getByRole('button', { name: /Collect water payments/ }).click();
  await expect(page.locator('.unit-list button')).toHaveCount(24);
  await unit(page, 'BA-1A');
  await expect(details(page)).toContainText('due by Jan 19');
  await expect(details(page)).toContainText('Nothing overdue.');
  await details(page).getByRole('button', { name: "Mark water for Dec '26 paid" }).click();
  await expect(details(page).locator('.last-bill')).toContainText('Paid ₱268.13 on Dec 22');
  await expect(page.locator('.unit-list button')).toHaveCount(23);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.unit-list button', { hasText: 'BA-1A' })).toContainText('Dec 22');
  await page.screenshot({ path: test.info().outputPath('water-due.png') });
  await section(page, 'Home');
  await expect(figure('Water received')).toContainText('1 of 24 units');

  // A slip lists all that's owed, late or not.
  await section(page, 'Slips');
  await expect(page.locator('.slip', { hasText: 'BA-1D' })).toContainText("P89.38 Dec'26");

  // Once the cut-off has passed, what's left is overdue.
  await page.clock.setFixedTime(new Date('2027-01-20T09:00:00'));
  await section(page, 'Units');
  await page.reload();
  await page.getByLabel('Find a unit').fill('BA-1D');
  await expect(page.locator('.unit-list button')).toContainText('Not read yet');
  await expect(page.locator('.unit-list button')).toContainText('₱89.38');
});

test('a past month is only to look at, and starting one can be undone', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: 'Nov 11 – Dec 10 Cut-off Dec 19' }).click();
  await page.getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record a payment' })).toBeHidden();
  await section(page, 'Water');
  await expect(page.getByLabel('Present reading for BA-1A')).toBeDisabled();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Cut-off Dec 19')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
});

test('slips print a page for each floor', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'));
  await openDemo(page);
  await section(page, 'Slips');
  await expect(page.locator('.slip')).toHaveCount(24);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation')).toBeHidden();
  const pdf = await page.pdf({ path: test.info().outputPath('slips.pdf'), preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(4);
  await page.emulateMedia({ media: null });
  await page.evaluate(() => (window.print = () => {}));
  await page.getByRole('button', { name: 'Print all 24' }).click();
  await section(page, 'Home');
  await expect(page.getByRole('button', { name: /Collect water payments/ })).toBeVisible();

  // After the cut-off, the next month starts with water still to collect.
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00'));
  await page.reload();
  await expect(page.getByRole('button', { name: /Start the next month/ })).toBeVisible();
});

test('a new account is set up from nothing', async ({ page }) => {
  await signUp(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`desktop-new-${label}.png`) });
  await shot('1-first-month');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // Every screen leads to the next step, not to a blank page.
  for (const name of ['Units', 'Water', 'History', 'Slips', 'Home']) {
    await section(page, name);
    await expect(page.getByRole('heading', { name: 'Add your first property' })).toBeVisible();
  }
  await shot('2-home');
  await page.getByRole('button', { name: 'Add property' }).click();
  await page.getByLabel('Name').fill('Sunrise');
  await page.getByRole('dialog').getByRole('button', { name: 'Add property' }).click();
  await page.getByRole('button', { name: 'Add unit' }).click();
  await page.getByLabel('Unit name').fill('101');
  await page.getByLabel('Rent (₱)', { exact: true }).fill('5,500');
  await page.getByRole('dialog').getByRole('button', { name: 'Add unit' }).click();
  await expect(page.getByRole('button', { name: /Collect rent/ })).toBeVisible();
  await section(page, 'Units');
  await expect(page.locator('main')).toContainText('₱5,500 due');

  // The same name again is refused, in the form.
  await page.getByRole('button', { name: 'Add unit' }).click();
  await page.getByLabel('Unit name').fill('101');
  await page.getByRole('dialog').getByRole('button', { name: 'Add unit' }).click();
  await expect(page.getByRole('alert')).toHaveText('Another unit has this name.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await section(page, 'Home');
  await expect(page.locator('main')).toContainText('0 of 1 unit');
});

test('the app keeps its own look, whichever stylesheet loads first', async ({ page }) => {
  await openDemo(page);
  // Not the filled button of the sign-in page.
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Units' })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('link[rel=stylesheet]')];
    for (const link of sheets.reverse()) document.head.append(link);
  });
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Units' })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('the sidebar can be made wider, and stays that way', async ({ page }) => {
  await openDemo(page);
  const aside = page.locator('aside');
  const width = async () => (await aside.boundingBox()).width;
  expect(await width()).toBe(244);
  await page.mouse.move(244, 400);
  await page.mouse.down();
  await page.mouse.move(320, 400, { steps: 5 });
  await page.mouse.up();
  expect(await width()).toBe(320);
  await page.reload();
  await expect.poll(width).toBe(320);
  const edge = page.getByRole('separator', { name: 'Sidebar width' });
  await edge.press('ArrowLeft');
  await expect.poll(width).toBe(304);
  await edge.dblclick();
  await expect.poll(width).toBe(244);
});
