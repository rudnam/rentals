// The landlord's month, on the demo's sample data.
const { test, expect, signUp } = require('./fixtures');

async function openDemo(page) {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: '3 units still owe December rent', level: 1 })).toBeVisible();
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
  await page.getByRole('button', { name: 'Owed from before', exact: true }).first().click();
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

test("last month's water is due until the new cut-off, then owed from before", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await openDemo(page);
  const figure = (name) => page.locator('.figure', { hasText: name });
  await page.getByRole('button', { name: 'Nov 11 – Dec 10 Pay water by Dec 19' }).click();
  await page.getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await expect(page.getByRole('button', { name: 'Dec 11 – Jan 10 Pay water by Jan 19' })).toBeVisible();
  await expect(figure('Water, December bill')).toContainText('₱0 of ₱6,167');
  await expect(figure('Owed from before')).toContainText('19 units'); // one more: a rent not paid
  await page.screenshot({ path: test.info().outputPath('new-month.png'), fullPage: true });

  await page.getByRole('button', { name: /Collect water payments/ }).click();
  await expect(page.locator('.unit-list button')).toHaveCount(24);
  await unit(page, 'BA-1A');
  await expect(details(page)).toContainText('pay by Jan 19');
  await expect(details(page)).toContainText('Nothing. Unpaid months move here by themselves.');
  await details(page).getByRole('button', { name: "Mark water for Dec '26 paid" }).click();
  await expect(details(page).locator('.last-bill')).toContainText('Paid ₱268.13 on Dec 22');
  await expect(page.locator('.unit-list button')).toHaveCount(23);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.locator('.unit-list button', { hasText: 'BA-1A' })).toContainText('Dec 22');
  await page.screenshot({ path: test.info().outputPath('water-due.png') });
  await section(page, 'Home');
  await expect(figure('Water, December bill')).toContainText('₱268.13 of');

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
  await page.getByRole('button', { name: 'Nov 11 – Dec 10 Pay water by Dec 19' }).click();
  await page.getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record a payment' })).toBeHidden();
  await section(page, 'Water');
  await expect(page.getByLabel('Present reading for BA-1A')).toBeDisabled();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Pay water by Dec 19')).toBeVisible();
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
  // Smaller slips share pages between floors; larger ones take more. The size is kept.
  for (const [size, pages] of [['Small', 2], ['Large', 8]]) {
    await page.getByRole('button', { name: size, exact: true }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: size, exact: true })).toHaveAttribute('aria-pressed', 'true');
    const sized = await page.pdf({ path: test.info().outputPath(`slips-${size}.pdf`), preferCSSPageSize: true });
    expect(sized.toString('latin1').match(/\/Type\s*\/Page\b/g), size).toHaveLength(pages);
  }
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
  await page.getByRole('button', { name: 'Start with an empty month' }).click();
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
  await expect(page.locator('main')).toContainText('1 unit still owes');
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

test('a new account starts from its spreadsheet', async ({ page }) => {
  await signUp(page);
  const file = page.locator('input[type=file]');
  await file.setInputFiles({ name: 'photo.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a spreadsheet') });
  await expect(page.getByRole('alert')).toBeVisible();

  // It is saved at once, and Home opens.
  await file.setInputFiles(`${__dirname}/files/water.xlsx`);
  await expect(message(page)).toContainText('6 units and 2 months added');
  await expect(page.getByRole('heading', { name: '1 unit still owes January rent' })).toBeVisible();
  await expect(page.locator('.tile', { hasText: 'SR-1B' })).toContainText('₱1,500 left');
  await expect(page.locator('.floor').first()).toContainText('2nd'); // the top floor is on top
  await page.screenshot({ path: test.info().outputPath('desktop-imported.png') });

  // The name for the units without a water meter is only a start.
  await expect(page.locator('.tile', { hasText: 'Sunrise, rent only' })).toContainText('1 unit, all paid');
  await section(page, 'Settings');
  await page.locator('summary', { hasText: 'Sunrise, rent only' }).click();
  await page.locator('details[open]').getByRole('button', { name: 'Edit property' }).click();
  await page.getByLabel('Name').fill('Shops');
  await page.getByRole('button', { name: 'Save property' }).click();
  await section(page, 'Home');
  await expect(page.locator('.tile', { hasText: 'Shops' })).toBeVisible();
});

test('light or dark is kept, and otherwise follows the device', async ({ page }) => {
  await openDemo(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [light, dark] = ['rgb(238, 242, 246)', 'rgb(14, 19, 25)'];
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(background).toBe(light);
  await section(page, 'Settings');
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect.poll(background).toBe(dark);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await background()).toBe(dark);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect.poll(background).toBe(light);
  await page.getByRole('button', { name: 'Same as device' }).click();
  await expect.poll(background).toBe(dark);
});

test('someone let in opens the records from their own account', async ({ page, browser }) => {
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const helper = await other.newPage();
  const helperEmail = await signUp(helper);
  const ownerEmail = await signUp(page);
  await page.locator('input[type=file]').setInputFiles(`${__dirname}/files/water.xlsx`);
  await expect(page.getByRole('heading', { name: '1 unit still owes January rent' })).toBeVisible();
  await section(page, 'Settings');
  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Their email address').fill(helperEmail);
  await page.getByRole('button', { name: 'Let them in' }).click();
  await expect(page.getByRole('button', { name: `Remove ${helperEmail}` })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('desktop-people.png'), fullPage: true });

  await helper.reload();
  await expect(helper.getByText(`${ownerEmail} lets you open their records`)).toBeVisible();
  await helper.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(helper.getByRole('heading', { name: '1 unit still owes January rent' })).toBeVisible();
  await expect(helper.getByRole('note')).toContainText(ownerEmail);
  await helper.screenshot({ path: test.info().outputPath('desktop-helper.png') });
  await helper.getByRole('button', { name: 'Back to my account' }).click();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();

  await page.getByRole('button', { name: `Remove ${helperEmail}` }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('button', { name: `Remove ${helperEmail}` })).toBeHidden();
  await helper.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(helper.getByRole('alert')).toContainText('You can no longer open this account.');
  await helper.getByRole('button', { name: 'Back to my account' }).click();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();
  await other.close();
});
