// The landlord's month, on a made-up building.
const { test, expect, signUp, openSample } = require('./fixtures');

const section = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
/** A unit's tile on Units. */
const tile = (page, code) => page.locator(`.tile[aria-label^="${code},"]`);
const unit = (page, code) => tile(page, code).click();
const openUnit = async (page, code) => {
  await section(page, 'Units');
  await unit(page, code);
};
const meter = (page, code) => page.locator('.meter', { has: page.getByLabel(`Present reading for ${code}`) });
/** The table of months, on Units. */
const months = async (page, tab) => {
  await section(page, 'Units');
  await page.getByRole('button', { name: 'By month' }).click();
  await page.locator('.choice').getByRole('button', { name: tab, exact: true }).click();
};
const slips = async (page) => {
  await section(page, 'Water');
  await page.locator('.to-slips').click();
  await expect(page.getByRole('heading', { name: 'Slips', level: 1 })).toBeVisible();
};
/** What's left to collect, at the top of Home. */
const collect = (page) => page.getByRole('heading', { name: /to collect from/, level: 1 });
const olderDebt = (page) => page.locator('.cards').getByRole('button', { name: /^Older debt/ });
const details = (page) => page.getByRole('region', { name: 'Unit details' });
/** The dates at the top, which open the list of months. */
const dates = (page, text) => page.locator('.month').getByRole('button', { name: text, exact: true });
const message = (page) => page.getByRole('status').last();

test('a reading changes what everyone pays', async ({ page }) => {
  await openSample(page);
  await section(page, 'Water');
  await expect(page.locator('.totals')).toContainText('₱45.00');
  await page.getByRole('button', { name: 'Show calculation' }).click();
  await expect(meter(page, 'BA-1A')).toContainText('6 cu.m × ₱45.00');
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = Number(await reading.inputValue());
  await reading.fill(String(was + 2));
  await reading.press('Enter'); // on to the next meter
  await expect(page.getByLabel('Present reading for BA-1B')).toBeFocused();
  await expect(page.locator('.totals')).toContainText('140');
  await expect(page.locator('.totals')).toContainText('₱44.36');

  // Lower than last month: a typing mistake, or a new meter.
  await reading.fill('1');
  await page.getByRole('button', { name: 'Check this' }).click();
  await page.getByLabel('Old meter, last reading').fill(String(was));
  await page.getByRole('button', { name: 'Save meter change' }).click();
  await expect(page.getByRole('button', { name: 'Check this' })).toBeHidden();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Check this' })).toBeVisible();
  await reading.fill(String(was));
  await expect(page.locator('.totals')).toContainText('₱45.00');
  await page.reload();
  await expect(reading).toHaveValue(String(was));
  await page.getByRole('button', { name: 'Hide calculation' }).click(); // it was kept
  await expect(page.locator('.calc')).toHaveCount(0);
});

test('payments and overdue months, with undo', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Record a payment' }).click();
  // Everyone is listed, whether or not they owe.
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(30);
  await page.getByLabel('Find a unit').fill('ba-1a');
  await page.getByRole('dialog').getByRole('button', { name: /^BA-1A/ }).click();
  await expect(page.getByLabel('Amount (₱)')).toHaveValue('270'); // all there is to pay now
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('BA-1A');
  await expect(page.locator('.latest')).toContainText('BA-1A');

  await section(page, 'Units');
  await page.locator('.choice').getByRole('button', { name: 'Older debt' }).click();
  await page.locator('.debts button').first().click();
  const items = details(page).locator('.overdue-item');
  await expect(items.first()).toBeVisible(); // the details have opened
  const n = await items.count();
  await details(page).getByRole('button', { name: /^Record payment of/ }).first().click();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(items).toHaveCount(n - 1);
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(items).toHaveCount(n);

  // The details are a step in the history, so Back closes them.
  await page.goBack();
  await expect(page.locator('.desk')).not.toHaveClass(/with-pane/);
});

test("a new month's rent is recorded on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.clock.setFixedTime(new Date('2026-12-24T09:00:00'));
  await openSample(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-${label}.png`) });
  const dialog = page.getByRole('dialog');
  await shot('pay-0-home');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await expect(dialog.getByRole('listitem').filter({ hasText: 'unpaid' }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await shot('pay-1-who');
  const code = 'BA-2A'; // its rent is paid, its water isn't
  await dialog.getByRole('button', { name: /^BA-2A/ }).click();
  const rent = dialog.getByRole('checkbox', { name: /^Rent, January 2027/ });
  await dialog.getByLabel('Amount (₱)').fill('5500');
  await expect(rent).toBeChecked(); // from the amount alone
  await shot('pay-2-what');
  await dialog.getByRole('button', { name: 'Back' }).click(); // and forward again
  await dialog.getByRole('listitem').filter({ hasText: code }).getByRole('button').click();
  await dialog.getByLabel('Amount (₱)').fill('5000');
  await expect(rent).toBeChecked();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dates(page, 'December 2026')).toBeVisible();
  const latest = page.locator('.latest .payment').first();
  await expect(latest).toHaveText('Dec 24BA-2A rent₱5,000');
  await expect(message(page)).toContainText('BA-2A ₱5,000 recorded');
  await shot('pay-3-saved');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(latest).not.toContainText(code);
});

test('rounded water is water, and extra goes to old rent first', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T09:00:00'));
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const ticked = dialog.locator('label:has(:checked)');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  // BA-1D owes 90 of water, and this month's rent.
  await dialog.getByRole('button', { name: /^BA-1D/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('100');
  await expect(ticked).toHaveCount(1);
  await expect(ticked).toContainText('Water');
  await dialog.getByRole('button', { name: 'Back' }).click();
  // BA-1C still owes August's rent.
  await dialog.getByRole('button', { name: /^BA-1C/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('9000');
  await expect(ticked.filter({ hasText: 'Rent, August 2026' })).toHaveCount(1);
});

test('the amount says what a payment is for', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2026-12-05T09:00:00'));
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-pays-${label}.png`) });
  const amount = dialog.getByLabel('Amount (₱)');
  const ticked = dialog.locator('label:has(:checked)');
  // BA-1B owes September's water, 210, and December's, 225.
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-1B/ }).click();
  await amount.fill('225');
  await expect(ticked).toHaveText(['Water, December 2026₱225']);
  await amount.fill('435');
  await expect(ticked).toHaveCount(2);
  await amount.fill('300');
  await expect(ticked).toHaveText(['Water, September 2026₱210', 'Water, December 2026₱90 of ₱225']);
  await amount.fill('1000');
  await expect(dialog).toContainText('₱565 extra goes to their next water bill.');
  await page.waitForTimeout(300);
  await shot('1-extra');
  await dialog.getByRole('button', { name: 'Add a note' }).click();
  await dialog.getByLabel('Note').fill('Gcash');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('BA-1B ₱1,000 recorded');
  await openUnit(page, 'BA-1B');
  await expect(details(page)).toContainText('₱565 extra, for the next month');
  await expect(details(page)).toContainText('Gcash');
  await page.waitForTimeout(400);
  await shot('2-unit');
  await details(page).getByRole('button', { name: 'Close details' }).click();
  await message(page).getByRole('button', { name: 'Undo' }).click(); // all of it
  await openUnit(page, 'BA-1B');
  await expect(details(page)).not.toContainText('extra');
  await expect(details(page)).toContainText('Sep \'26');
});

test('the water of a month can be finished after the next one starts', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-pay-late-${label}.png`) });
  await section(page, 'Water');
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = await reading.inputValue();
  await page.waitForTimeout(300);
  await shot('0-water');
  await page.getByRole('button', { name: 'Show calculation' }).click();
  await shot('0-worked');
  const saved = page.waitForResponse(/\/reading$/);
  await reading.fill('');
  await reading.blur();
  await saved; // before leaving the page
  await expect(reading).toHaveValue('');
  await page.clock.setFixedTime(new Date('2026-12-12T09:00:00'));
  await page.reload();
  await section(page, 'Home');
  await expect(dates(page, 'December 2026')).toBeVisible();
  await expect(page.locator('.next')).toContainText('Nov 11 – Dec 10, 1 of');
  await page.waitForTimeout(300);
  await shot('1-home');
  await page.getByRole('button', { name: 'Read the meters' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(reading).toBeFocused();
  // Home is this month's, and Water last month's until it's finished.
  await section(page, 'Home');
  await expect(dates(page, 'December 2026')).toBeVisible();
  await section(page, 'Water');
  await expect(page.getByText('Past month')).toBeVisible();
  await reading.fill(was);
  await reading.blur();
  await expect(meter(page, 'BA-1A')).toContainText('₱270');
  await slips(page);
  await expect(page.locator('.slip', { hasText: 'BA-1A' })).toContainText('270.00');
  await page.screenshot({ path: test.info().outputPath('phone-pay-slip.png') });
  await section(page, 'Water');
  await expect(dates(page, 'Dec 11 – Jan 10')).toBeVisible();
  await section(page, 'Home');
  await openUnit(page, 'BA-1A');
  await expect(details(page).getByLabel('Previous', { exact: true })).toHaveValue(was);
  await expect(details(page).locator('.last-bill')).toContainText('₱270');
  await page.waitForTimeout(400);
  await shot('2-unit');
});

test('a reading with a digit too many is questioned', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2027-01-05T09:00:00'));
  await openSample(page);
  await expect(dates(page, 'January 2027')).toBeVisible();
  await section(page, 'Water');
  const reading = page.getByLabel('Present reading for BA-1C');
  await reading.fill('2030');
  await page.getByRole('button', { name: 'Check this' }).click();
  await expect(page.getByRole('dialog')).toContainText('Is 2030 right?');
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-pay-high.png') });
  await page.getByRole('button', { name: 'It’s right' }).click();
  await expect(page.getByRole('button', { name: 'Check this' })).toBeHidden();
});

test("the phone's Back closes what's open, a step at a time", async ({ page }) => {
  await openSample(page);
  const dialog = page.getByRole('dialog');
  await section(page, 'Units');
  await section(page, 'Home');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-1B/ }).click();
  await page.goBack();
  await expect(dialog).toContainText('Who paid?');
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Record a payment' })).toBeVisible();
  // Closed by its own button, it leaves no step behind.
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(200);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Units', level: 1 })).toBeVisible();
});

test('a reading typed without a signal is kept, and saved after', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  await section(page, 'Water');
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = Number(await reading.inputValue());
  await page.evaluate(() => {
    const real = window.fetch;
    window.signal = false;
    window.fetch = (...a) => (window.signal ? real(...a) : Promise.reject(new TypeError('Failed to fetch')));
  });
  await reading.fill(String(was + 1));
  await reading.blur();
  await expect(message(page)).toContainText('No signal. It will save once');
  await expect(reading).toHaveValue(String(was + 1));
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-pay-offline.png') });
  await section(page, 'Home'); // even from another screen
  await section(page, 'Water');
  await expect(reading).toHaveValue(String(was + 1));
  await page.evaluate(() => (window.signal = true));
  await expect(page.locator('.totals')).toContainText('139', { timeout: 10_000 });
  await expect(reading).not.toHaveAttribute('aria-invalid');
  await reading.fill('24o');
  await reading.blur();
  await expect(reading).toHaveValue('24o');
  await expect(message(page)).toContainText('Numbers only');
});

test('a new rent starts next month, or this one when that is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const rent = details(page).locator('.part').first();
  const raise = async (amount, from) => {
    await details(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await dialog.getByLabel('Rent (₱)', { exact: true }).fill(amount);
    if (from) await dialog.getByRole('button', { name: from }).click();
  };
  await openUnit(page, 'BA-1A');
  await raise('5500');
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-raise-1.png') });
  await dialog.getByRole('button', { name: 'Save unit' }).click();
  await expect(message(page)).toContainText('The new rent starts in January 2027.');
  await expect(rent).toContainText('₱5,500 from Jan 1');
  await expect(rent).toContainText('Paid ₱5,000');
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-raise-2.png') });

  // Undoing another one brings back the first, still waiting.
  await raise('6000', 'December 2026');
  await dialog.getByRole('button', { name: 'Save unit' }).click();
  await expect(rent).toContainText('₱1,000 left');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(rent).toContainText('₱5,500 from Jan 1');
  await expect(rent).toContainText('Paid ₱5,000');

  // The rent it has now isn't new.
  await raise('5000');
  await expect(dialog.getByText('The new rent starts')).toBeHidden();
  await dialog.getByRole('button', { name: 'Save unit' }).click();
  await expect(rent).not.toContainText('from Jan 1');
});

test('a move-out can still be undone from the unit, and a part-paid debt removed', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  await openUnit(page, 'BA-1A');
  await details(page).getByRole('button', { name: 'Move tenant out' }).click();
  await dialog.getByRole('button', { name: 'Mark as vacant' }).click();
  await expect(details(page)).toContainText('Vacant since');
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull(); // the dialog's step has gone
  await page.reload();
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('phone-vacant.png') });
  await details(page).getByRole('button', { name: 'Undo the move-out' }).click();
  await expect(details(page)).toContainText('Tenant since');
  await page.getByRole('button', { name: 'Close details' }).click();

  await openUnit(page, 'BA-1B');
  const debt = details(page).locator('.overdue-item');
  await debt.getByRole('button', { name: /^Record payment/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('100');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(debt).toContainText('₱110');
  await debt.getByRole('button', { name: /^Edit/ }).click();
  await dialog.getByRole('button', { name: 'Remove debt' }).click();
  await expect(debt).toHaveCount(0);
  await expect(details(page).locator('.payment', { hasText: '₱100' })).toBeVisible();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(debt).toContainText('₱110');
});

test('rent and water paid together stay one payment, also from a past month', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00'));
  await openSample(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-1A/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('5270');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  const payment = page.locator('.latest .payment').first();
  await expect(payment).toHaveText('Dec 26BA-1A rent and water₱5,270');
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('phone-together-1.png') });

  // One date, and an amount for each.
  await payment.click();
  await dialog.getByLabel('Water, Dec \'26 (₱)').fill('250');
  await dialog.getByLabel('Date paid').fill('2026-12-24');
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-together-2.png') });
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(payment).toHaveText('Dec 24BA-1A rent and water₱5,250');
  await payment.click();
  await dialog.getByRole('button', { name: 'Delete payment' }).click();
  await expect(payment).not.toContainText('BA-1A');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(payment).toHaveText('Dec 24BA-1A rent and water₱5,250');

  // What a past month left is paid from there too.
  await page.clock.setFixedTime(new Date('2027-01-02T09:00:00'));
  await page.reload();
  await section(page, 'Units');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await unit(page, 'BA-4B');
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('phone-past.png') });
  await details(page).getByRole('button', { name: 'Record rent payment' }).click();
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('3000');
  await expect(dialog.getByRole('checkbox', { name: /^Rent, December 2026/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(details(page).getByRole('button', { name: 'Record rent payment' })).toBeHidden();
  await expect(details(page).locator('.payment', { hasText: '₱3,000' })).toHaveCount(1);
});

test('a past payment can be corrected', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-02T09:00:00'));
  await openSample(page);
  await expect(dates(page, 'January 2027')).toBeVisible();
  await section(page, 'Units');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await unit(page, 'BA-1B');
  await details(page).getByRole('button', { name: /^Nov 25.*Rent/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Rent, December 2026');
  await page.getByRole('dialog').getByLabel('Amount (₱)').fill('5000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('Payment saved');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(details(page).locator('.overdue-item', { hasText: 'Rent' })).toContainText('₱500');
});

test('a payment from before the new month is found, corrected and deleted', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00'));
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const payments = page.locator('.payment');
  const shot = async (label) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`phone-payment-${label}.png`) });
  };
  // Home still lists the last month's, and leads to all of them.
  await expect(dates(page, 'December 2026')).toBeVisible();
  await expect(page.locator('.latest .payment')).toHaveCount(4);
  await shot('1-home');
  await page.getByRole('button', { name: 'All payments' }).click();
  await expect(page.locator('.changes h2').first()).toContainText('December 2026');
  await shot('2-history');
  await page.getByLabel('Find a unit').fill('ba-1b');
  await expect(payments).toHaveCount(1);
  await expect(payments).toContainText('Nov 25');

  await payments.click();
  await dialog.getByLabel('Date paid').fill('2026-12-04');
  await shot('3-edit');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(payments).toContainText('Dec 4');

  // A deleted one goes back in its own month.
  await payments.click();
  await dialog.getByRole('button', { name: 'Delete payment' }).click();
  await expect(message(page)).toContainText('BA-1B payment deleted');
  await expect(payments).toHaveCount(0);
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(payments).toContainText('Dec 4');

  // The table of months opens it too, and so do the unit's details.
  await months(page, 'Rent');
  await shot('4-rent');
  await page.getByRole('row', { name: /^BA-1B/ }).getByRole('button', { name: 'Dec 4' }).click();
  await expect(dialog).toContainText('Rent, December 2026');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('.choice').getByRole('button', { name: 'Water' }).click();
  await expect(page.getByRole('row', { name: /^BA-1A/ })).toContainText('6 cu.m');
  await shot('5-water');
  await page.getByRole('row', { name: /^BA-1B/ }).getByRole('button', { name: 'BA-1B' }).click();
  await details(page).locator('.payment').first().scrollIntoViewIfNeeded();
  await shot('6-unit');
  await details(page).locator('.payment', { hasText: 'Dec 4' }).click();
  await expect(dialog.getByLabel('Date paid')).toHaveValue('2026-12-04');
});

test('recording rent that is already paid says so', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-1B/ }).click();
  const already = dialog.locator('.already-paid');
  await expect(already).toHaveText(['Rent, December 2026Already paid Nov 25Edit']);
  await dialog.getByLabel('Amount (₱)').fill('5500');
  await expect(dialog.locator('.ahead')).toContainText('extra goes to their next water bill.');
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-payment-7-already.png') });
  await already.getByRole('button', { name: /^Edit/ }).click();
  await expect(dialog.getByLabel('Date paid')).toHaveValue('2026-11-25');
});

test('a new month starts by itself, unless that closes one not finished', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T09:00:00'));
  await openSample(page);
  await expect(dates(page, 'December 2026')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.clock.setFixedTime(new Date('2026-12-11T09:00:00'));
  await page.reload();
  await expect(dates(page, 'December 2026')).toBeVisible(); // the water's month, not yet the rent's
  await expect(message(page)).toContainText('Dec 11 – Jan 10 started');

  // Blank one of the last month's readings: a month later, it's asked for first.
  await section(page, 'Water');
  await expect(dates(page, 'Dec 11 – Jan 10')).toBeVisible();
  await page.getByRole('button', { name: 'Previous month' }).click();
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = await reading.inputValue();
  await reading.fill('');
  await reading.blur();
  await expect(meter(page, 'BA-1A')).not.toContainText('₱');
  await page.clock.setFixedTime(new Date('2027-01-11T09:00:00'));
  await page.reload();
  await section(page, 'Home');
  await expect(dates(page, 'January 2027')).toBeVisible();
  await page.getByRole('button', { name: 'Start Jan 11 – Feb 10' }).click();
  await expect(page.getByRole('dialog')).toContainText('its water can’t be entered any more');
  await page.getByRole('button', { name: 'Not yet' }).click();
  await section(page, 'Water');
  await reading.fill(was);
  await reading.blur();
  await expect(message(page)).toContainText('Jan 11 – Feb 10 started');
});

test('a month started early can be removed', async ({ page }) => {
  await openSample(page);
  await section(page, 'Water');
  await dates(page, 'Nov 11 – Dec 10').click();
  await page.getByRole('dialog').getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await dates(page, 'Dec 11 – Jan 10').click();
  await page.getByRole('button', { name: 'Remove Dec 11 – Jan 10' }).click();
  await expect(dates(page, 'Nov 11 – Dec 10')).toBeVisible();
});

test('water bills come first on a phone, and fold away once entered', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSample(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-${label}.png`) });
  await section(page, 'Water');
  await expect(page.getByLabel('1F amount')).toBeHidden();
  await page.waitForTimeout(300);
  await shot('water-1-folded');
  await page.clock.setFixedTime(new Date('2026-12-24T09:00:00'));
  await page.reload();
  await expect(dates(page, 'Dec 11 – Jan 10')).toBeVisible();
  await expect(page.getByLabel('1F amount')).toBeVisible();
  await expect(page.getByLabel('Present reading for BA-1A')).toBeVisible();
  await page.waitForTimeout(300);
  await shot('water-2-empty');
  await expect(page.getByRole('button', { name: 'Done' })).toBeHidden();
  for (const [name, amount] of [['1F', '1500'], ['2F', '1600'], ['3F', '1700'], ['4F', '1800']]) {
    await page.getByLabel(`${name} amount`).fill(amount);
    await page.getByLabel(`${name} cu.m`).fill('35');
  }
  await page.getByLabel('4F cu.m').blur();
  await expect(page.locator('.totals')).toContainText('₱6,600');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByLabel('1F amount')).toBeHidden();
  await expect(page.locator('.bills')).toContainText('₱6,600');
  await shot('water-3-entered');
});

test('a deposit is recorded as a payment, apart from the rent', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2026-12-13T09:00:00'));
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const shot = async (label) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`phone-deposit-${label}.png`) });
  };
  const amount = dialog.getByLabel('Amount (₱)');
  const rent = dialog.getByRole('checkbox', { name: /^Rent, January 2027/ });
  const deposit = dialog.getByRole('checkbox', { name: /^Security deposit/ });
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-2A/ }).click();
  await amount.fill('5000');
  await expect(rent).toBeChecked(); // the same as the rent, so that's the guess
  await expect(deposit).not.toBeChecked();
  await deposit.check();
  await expect(rent).not.toBeChecked();
  await shot('1-alone');
  await rent.check();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toContainText('Nothing is left for the deposit.');
  await amount.fill('10000');
  await expect(dialog.locator('label:has(:checked)').last()).toHaveText('Security deposit₱5,000');
  await shot('2-with-rent');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('BA-2A ₱10,000 recorded');
  await openUnit(page, 'BA-2A');
  await expect(details(page)).toContainText('Security deposit held: ₱5,000');
  const part = details(page).locator('.payment', { hasText: 'Rent and security deposit' });
  await expect(part).toContainText('Dec 13');
  await shot('3-unit');
  await part.click();
  await dialog.getByRole('button', { name: 'Delete payment' }).click();
  await expect(part).toHaveCount(0);
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(part).toContainText('₱10,000');
});

test('Changes lists every change, also what was removed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const changes = page.locator('.change');
  await section(page, 'Water');
  for (const code of ['BA-1A', 'BA-1B']) {
    const reading = page.getByLabel(`Present reading for ${code}`);
    const saved = page.waitForResponse(/\/reading$/);
    await reading.fill(String(Number(await reading.inputValue()) + 1));
    await reading.blur();
    await saved;
  }
  await section(page, 'Home');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByRole('button', { name: /^BA-2A/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('5000');
  await dialog.locator('label:has(:checked)').click();
  await dialog.getByRole('checkbox', { name: /^Security deposit/ }).check();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(message(page)).toContainText('BA-2A ₱5,000 recorded');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Changes', exact: true }).click();
  await expect(changes.first()).toContainText('BA-2A deposit recorded');
  await expect(changes.first()).toContainText('₱5,000, paid');
  // An undo is a change too, and shows at once.
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(changes.first()).toContainText('BA-2A payment removed');
  await expect(changes.first()).toContainText('Security deposit, ₱5,000, paid');
  await expect(changes.nth(1)).toContainText('BA-2A deposit recorded');
  await expect(changes.last()).toContainText('Spreadsheet imported');
  await page.getByRole('button', { name: /^2 water readings/ }).click();
  await expect(page.locator('.change-list li')).toHaveCount(2);
  await expect(page.locator('.change-list')).toContainText('→');
  await expect(page.locator('.changes')).not.toContainText('@'); // all by this account
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-changes.png') });
  await page.getByLabel('Find a unit').fill('ba-1b');
  await expect(changes).toHaveCount(1);
  await expect(changes).toContainText('BA-1B reading');
  await page.getByLabel('Find a unit').fill('zz');
  await expect(page.getByText('No changes to a unit with that name.')).toBeVisible();
  await page.getByLabel('Find a unit').fill('');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(changes.first()).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('desktop-changes.png') });
});

test('a tenant leaves and another moves in', async ({ page }) => {
  await openSample(page);
  await section(page, 'Units');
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

test('a vacant month shows the rent added for it later, and what a former tenant owed', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  const dialog = page.getByRole('dialog');
  const show = async (code) => {
    await section(page, 'Units');
    await unit(page, code);
  };
  const leave = async (code, owed) => {
    await show(code);
    await details(page).getByRole('button', { name: 'Move tenant out' }).click();
    await dialog.getByLabel('Rent still owed (₱)').fill(owed);
    await dialog.getByRole('button', { name: 'Mark as vacant' }).click();
    await expect(details(page)).toContainText('Vacant since');
    await page.getByRole('button', { name: 'Close details' }).click();
  };
  await leave('Hill-B', '0');
  await leave('Shop-B', '1500');
  await page.clock.setFixedTime(new Date('2027-01-02T09:00:00'));
  await page.reload();
  await expect(dates(page, 'January 2027')).toBeVisible();

  const december = (code) => page.getByRole('row', { name: new RegExp(`^${code}`) }).getByRole('cell').nth(1);
  const history = async () => {
    await months(page, 'Rent');
  };
  const pay = async (code, amount) => {
    await show(code);
    await details(page).getByRole('button', { name: "Record payment of rent for Dec '26" }).click();
    await dialog.getByLabel('Amount (₱)').fill(amount);
    await dialog.getByRole('button', { name: 'Save payment' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Close details' }).click();
    await history();
  };
  await history();
  await expect(december('Hill-B')).toHaveText('Vacant');
  await expect(december('Shop-B')).toHaveText('Unpaid');

  // Someone lived there after all: December's rent goes in as an older debt.
  await show('Hill-B');
  await details(page).getByRole('button', { name: 'Move in a tenant' }).click();
  await dialog.getByRole('button', { name: 'Move in', exact: true }).click();
  await details(page).getByRole('button', { name: 'Add an older debt' }).click();
  await dialog.getByLabel('Month').selectOption("Dec '26");
  await dialog.getByLabel('Amount (₱)').fill('7000');
  await dialog.getByRole('button', { name: 'Add debt' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Close details' }).click();
  await history();
  await expect(december('Hill-B')).toHaveText('Unpaid');
  await pay('Hill-B', '2000');
  await expect(december('Hill-B')).toHaveText('Part paid');
  await pay('Hill-B', '5000');
  await expect(december('Hill-B')).toHaveText('Jan 2');
  await pay('Shop-B', '1500');
  await expect(december('Shop-B')).toHaveText('Jan 2');
  await december('Hill-B').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('phone-vacant-month-paid.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await december('Hill-B').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('desktop-vacant-month-paid.png') });

  // It opens the payment, to correct it.
  await december('Shop-B').getByRole('button').click();
  await dialog.getByLabel('Date paid').fill('2026-12-30');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(december('Shop-B')).toHaveText('Dec 30');
});

test('a tenant says when they leave, then does', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  await section(page, 'Units');
  await unit(page, 'BA-1A');
  const dialog = page.getByRole('dialog');
  const edit = () => details(page).getByRole('button', { name: 'Edit', exact: true }).click();
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-${label}.png`) });

  // Later: they stay until then.
  await edit();
  await dialog.getByLabel('Move-out date').fill('2026-12-31');
  await page.waitForTimeout(300);
  await shot('leaving-edit');
  await dialog.getByLabel('Move-out date').fill('2023-01-01'); // before they moved in
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Check “Move-out date”.');
  await dialog.getByLabel('Move-out date').fill('2026-12-31');
  await dialog.getByRole('button', { name: 'Save unit' }).click();
  await expect(dialog).toBeHidden();
  const plan = details(page).getByText('Moving out Dec 31, 2026');
  await expect(plan).toBeVisible();
  await expect(plan).not.toHaveClass('due');
  await shot('leaving-details');
  await details(page).getByRole('button', { name: 'Move tenant out' }).click();
  await expect(dialog.getByLabel('Move-out date')).toHaveValue('2026-12-31');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // Already gone: the rest of the form is saved, then what moving out needs.
  await edit();
  await dialog.getByLabel('Rent (₱)', { exact: true }).fill('5100');
  await dialog.getByLabel('Move-out date').fill('2026-12-08');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Move out of BA-1A');
  await expect(dialog.getByLabel('Move-out date')).toHaveValue('2026-12-08');
  await page.waitForTimeout(300);
  await shot('leaving-move-out');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByLabel('Rent (₱)', { exact: true })).toHaveValue('5100');
  await expect(dialog.getByLabel('Move-out date')).toHaveValue('2026-12-08');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Mark as vacant' }).click();
  await expect(details(page)).toContainText('Vacant since Dec 8');

  // Undone, the plan is back; once its day has passed, it stands out.
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(plan).toBeVisible();
  await page.clock.setFixedTime(new Date('2027-01-02T09:00:00'));
  await page.reload();
  await expect(plan).toHaveClass('due');
  await page.waitForTimeout(500);
  await shot('leaving-late');
});

test("last month's water is due until the new cut-off, then owed from before", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await openSample(page);
  await expect(dates(page, 'December 2026')).toBeVisible();
  await expect(collect(page)).toHaveText('₱25,210 to collect from 26 units');
  await expect(olderDebt(page)).toContainText('12 units'); // December's rent isn't late yet
  await page.screenshot({ path: test.info().outputPath('new-month.png'), fullPage: true });

  // Last month's slips come first, and the way back is Home.
  await page.evaluate(() => (window.print = () => dispatchEvent(new Event('beforeprint'))));
  await page.getByRole('button', { name: 'Print the slips' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await page.getByRole('button', { name: 'Print all 24' }).click();
  await section(page, 'Home');
  await expect(page.locator('.next')).toHaveCount(0); // what's left is on the cards
  await section(page, 'Units');
  await page.getByRole('button', { name: /^Owes/ }).click();
  await expect(page.locator('.tile')).toHaveCount(26);
  await unit(page, 'BA-1A');
  await expect(details(page)).toContainText('pay by Jan 20');
  await expect(details(page)).toContainText('Nothing');
  await details(page).getByRole('button', { name: "Record payment of water for Dec '26" }).click();
  await expect(page.getByLabel('Amount (₱)')).toHaveValue('270');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(details(page).locator('.last-bill')).toContainText('Paid ₱270 on Dec 22');
  await expect(page.locator('.tile')).toHaveCount(25);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(tile(page, 'BA-1A')).toHaveAccessibleName('BA-1A, Paid');
  await page.screenshot({ path: test.info().outputPath('water-due.png') });
  await section(page, 'Home');
  await expect(collect(page)).toHaveText('₱24,940 to collect from 25 units');

  // A slip lists all that's owed, late or not.
  await slips(page);
  await expect(page.locator('.slip', { hasText: 'BA-1D' })).toContainText('Nov 11 - Dec 10');
  const slip = page.locator('.slip', { hasText: 'BA-1B' });
  await expect(slip.locator('.to-pay')).toContainText('225.00');
  await expect(slip).toContainText("P210 Sep'26");
  await expect(slip).not.toContainText("P225"); // its own bill isn't asked for twice

  // Once the cut-off has passed, what's left is overdue.
  await page.clock.setFixedTime(new Date('2027-01-21T09:00:00'));
  await section(page, 'Units');
  await page.reload();
  await expect(dates(page, 'January 2027')).toBeVisible()
  await expect(tile(page, 'BA-1D')).toHaveAccessibleName('BA-1D, ₱6,500 due'); // January's rent isn't late yet, and the water is older debt
});

test('rent is by calendar month, only water has a cut-off', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'));
  await openSample(page);
  const at = async (day) => {
    await page.clock.setFixedTime(new Date(`${day}T09:00:00`));
    await page.reload();
    await section(page, 'Home');
  };
  await expect(dates(page, 'December 2026')).toBeVisible();
  await page.getByRole('button', { name: 'Show all 24' }).click();
  await expect(page.locator('.who', { hasText: /rent/i })).toHaveCount(3);
  await expect(olderDebt(page)).toContainText('12 units');
  const december = await collect(page).textContent();
  await page.screenshot({ path: test.info().outputPath('rent-month.png'), fullPage: true });

  // Money that comes in now pays December's first.
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /BA-4B/ }).click();
  await page.getByLabel('Amount (₱)').fill('3000');
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(page.getByLabel(/Rent, December 2026/)).toBeChecked();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await openUnit(page, 'BA-4B');
  await expect(details(page).locator('.part').first()).toContainText('₱3,000 left');
  await expect(details(page).getByRole('button', { name: 'Record rent payment' })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('rent-left.png') });

  // January's can be paid early, and counts in January.
  await openUnit(page, 'BA-1B');
  await details(page).getByRole('button', { name: 'Record rent for January 2027' }).click();
  await expect(page.getByLabel('Amount (₱)')).toHaveValue('5500');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(details(page).locator('.last-bill', { hasText: "Jan '27 rent" })).toContainText('Paid ₱5,500 on Dec 15');
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('rent-early.png') });
  await at('2026-12-31');
  await expect(dates(page, 'December 2026')).toBeVisible();
  await expect(collect(page)).toHaveText(december);
  await expect(olderDebt(page)).toContainText('12 units');

  // On the 1st January's is due, and what's left of December's is older debt.
  await at('2027-01-01');
  await expect(dates(page, 'January 2027')).toBeVisible();
  await expect(olderDebt(page)).toContainText('13 units');
  await page.screenshot({ path: test.info().outputPath('rent-next-month.png'), fullPage: true });
  await section(page, 'Units');
  await expect(tile(page, 'BA-1B')).toHaveAccessibleName('BA-1B, ₱225 due'); // only the water
  await expect(tile(page, 'BA-1A')).toHaveAccessibleName('BA-1A, ₱5,270 due');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.locator('.month')).toContainText('December 2026');
});

test('a unit for short stays only keeps what comes in', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);
  const owe = await page.getByRole('heading', { level: 1 }).textContent();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Add unit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Unit name').fill('Suite');
  await dialog.getByLabel('Property').selectOption({ label: 'Shop' });
  await page.screenshot({ path: test.info().outputPath('phone-add-monthly.png') });
  await dialog.getByRole('button', { name: 'Short stays' }).click();
  await expect(dialog.getByLabel('Rent (₱)')).toBeHidden();
  await expect(dialog.getByLabel('Moved in')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('phone-add-short.png') });
  await dialog.getByRole('button', { name: 'Add unit' }).click();

  // From Home there's only the amount and the date to enter.
  await section(page, 'Home');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(owe);
  for (const [amount, note] of [['2400', ''], ['4150.50', 'Dec 5 to 7']]) {
    await page.getByRole('button', { name: 'Record a payment' }).click();
    await dialog.getByRole('button', { name: /Suite/ }).click();
    await expect(dialog.getByText('Pays for')).toBeHidden();
    await dialog.getByLabel('Amount (₱)').fill(amount);
    if (note) {
      await dialog.getByRole('button', { name: 'Add a note' }).click();
      await dialog.getByLabel('Note').fill(note);
      await page.screenshot({ path: test.info().outputPath('phone-stay-payment.png') });
    }
    await dialog.getByRole('button', { name: 'Save payment' }).click();
    await expect(dialog).toBeHidden();
  }
  await section(page, 'Units');
  await expect(tile(page, 'Suite')).toHaveAccessibleName('Suite, ₱6,550.50 received');
  await unit(page, 'Suite');
  await expect(details(page)).toContainText('2 payments');
  await expect(details(page)).toContainText('Dec 5 to 7');
  await expect(details(page).getByRole('button', { name: 'Move tenant out' })).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('phone-stays.png') });

  await page.getByRole('button', { name: 'Close details' }).click();

  // It counts in the calendar month it was paid. Once that is over it starts again from nothing, with no debt.
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await page.reload();
  await section(page, 'Units');
  await expect(tile(page, 'Suite')).toHaveAccessibleName('Suite, ₱6,550.50 received');
  await page.clock.setFixedTime(new Date('2027-01-02T09:00:00'));
  await page.reload();
  await section(page, 'Units');
  await expect(tile(page, 'Suite')).toHaveAccessibleName('Suite, ₱0 received');

  // A short-stays unit added in January still places a December payment in December,
  // and past months allow adding short-stay payments directly.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Add unit', exact: true }).click();
  await dialog.getByLabel('Unit name').fill('Ph502');
  await dialog.getByLabel('Property').selectOption({ label: 'Shop' });
  await dialog.getByRole('button', { name: 'Short stays' }).click();
  await dialog.getByRole('button', { name: 'Add unit' }).click();

  await section(page, 'Units');
  await unit(page, 'Ph502');
  await details(page).getByRole('button', { name: 'Add payment' }).click();
  await dialog.getByLabel('Amount (₱)').fill('5000');
  await dialog.getByLabel('Date paid').fill('2026-12-20');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Close details' }).click();

  // Switch to December and add a payment from the past month's unit details.
  await page.getByRole('button', { name: 'Previous month' }).click();
  await unit(page, 'Ph502');
  await expect(details(page)).toContainText('₱5,000');
  await details(page).getByRole('button', { name: 'Add payment' }).click();
  await expect(dialog.getByLabel('Date paid')).toHaveValue('2026-12-01');
  await dialog.getByLabel('Amount (₱)').fill('2500');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();
  await expect(details(page)).toContainText('₱7,500');
  await page.getByRole('button', { name: 'Close details' }).click();

  await months(page, 'Amounts');
  const ph502Row = page.locator('.history tbody tr', { hasText: 'Ph502' });
  await expect(ph502Row.locator('td').nth(1)).toHaveText('₱7,500');
  await expect(ph502Row.locator('td').nth(2)).toHaveText('None');
});

test('a past month is only to look at, and starting one can be undone', async ({ page }) => {
  await openSample(page);
  await section(page, 'Water');
  await dates(page, 'Nov 11 – Dec 10').click();
  await page.getByRole('dialog').getByRole('button', { name: /^Start Dec 11/ }).click();
  await page.getByRole('button', { name: 'Start month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(page.getByLabel('Present reading for BA-1A')).toBeEnabled(); // it can come in late
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(dates(page, 'Nov 11 – Dec 10')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
});

test('a page of slips zooms in on a phone, and Back closes it', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 800 });
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);
  await slips(page);
  const dialog = page.getByRole('dialog');
  const width = () => dialog.locator('.paper').evaluate((e) => e.offsetWidth);
  const small = page.locator('main .paper').first();

  // It grows out of the page tapped.
  await small.click({ position: { x: 100, y: 60 } });
  await expect(dialog.getByRole('heading')).toHaveText('1st floor');
  await expect(small).toBeVisible();
  expect(await width()).toBe(344);
  await page.screenshot({ path: test.info().outputPath('phone-zoom-page.png') });

  // Two taps fit one slip to the screen, and two more the page.
  const slip = dialog.locator('.slip', { hasText: 'BA-1D' });
  await slip.dblclick();
  await expect(slip).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await slip.boundingBox()).width).toBeGreaterThan(300);
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.screenshot({ path: test.info().outputPath('phone-zoom-slip.png') });
  await slip.dblclick();
  expect(await width()).toBe(344);

  // Two fingers do too, around where they are.
  const touch = await page.context().newCDPSession(page);
  const fingers = (type, apart) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: apart ? [-1, 1].map((d, id) => ({ x: 170 + d * apart, y: 300, id })) : [] });
  await fingers('touchStart', 30);
  await fingers('touchMove', 45);
  await fingers('touchMove', 60);
  await fingers('touchEnd');
  await expect.poll(width).toBe(688);
  await dialog.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(width).toBe(430);

  // The phone's Back closes it, and stays on the slips.
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(small).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Slips' })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom 2nd floor' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('2nd floor');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('shapes stand in while the records load, and a slow save shows it', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 800 });
  await openSample(page);
  let arrive;
  await page.route('**/api/rentals/book', async (route) => {
    await new Promise((done) => (arrive = done));
    await route.continue();
  });
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Loading…');
  await page.screenshot({ path: test.info().outputPath('phone-loading.png') });
  // The sections can be opened already.
  await section(page, 'Units');
  await expect(page.locator('h1')).toHaveText('Units');
  await expect(page.locator('.tile.bone').first()).toBeVisible();
  arrive();
  await expect(tile(page, 'BA-1A')).toBeVisible();
  await expect(page.locator('.bone')).toHaveCount(0);

  let answer;
  await page.route('**/api/rentals/payments', async (route) => {
    await new Promise((done) => (answer = done));
    await route.continue();
  });
  await section(page, 'Home');
  await page.getByRole('button', { name: 'Record a payment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Shop-B/ }).click();
  await dialog.getByLabel('Amount (₱)').fill('9000');
  const save = dialog.getByRole('button', { name: 'Save payment' });
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await page.waitForTimeout(700);
  await page.screenshot({ path: test.info().outputPath('phone-saving.png') });
  answer();
  await expect(dialog).toBeHidden();

  // Signed out, it goes back to asking who it is.
  await page.context().clearCookies();
  await page.unroute('**/api/rentals/book');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('slips print a page for each floor', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);
  await slips(page);
  await expect(page.locator('.slip')).toHaveCount(24);
  // On screen they're on A4 pages too, at any width.
  await expect(page.locator('.paper')).toHaveCount(4);
  for (const width of [344, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const a4 = await page.locator('.paper').first().boundingBox();
    expect(a4.height / a4.width).toBeCloseTo(297 / 210, 1);
  }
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
  // A reading that looks mistyped is worth a look first.
  const print = page.getByRole('button', { name: 'Print all 24' });
  await expect(print).toHaveClass(/main/);
  await section(page, 'Water');
  const reading = page.getByLabel('Present reading for BA-1A');
  const was = await reading.inputValue();
  await reading.fill('1');
  await reading.blur();
  await slips(page);
  await expect(page.locator('main')).toContainText('Check BA-1A’s reading before printing.');
  await expect(print).not.toHaveClass(/main/);
  await page.getByRole('button', { name: 'Check the reading' }).click();
  await expect(reading).toBeFocused();
  await reading.fill(was);
  await reading.blur();
  await slips(page);
  await expect(print).toHaveClass(/main/);

  // Where nothing prints, as inside Messenger, it says so and they're still to print.
  await page.evaluate(() => (window.print = () => {}));
  await page.getByRole('button', { name: 'Print all 24' }).click();
  await expect(page.getByRole('dialog')).toContainText('in Chrome instead');
  await page.getByRole('button', { name: 'Got it' }).click();
  await section(page, 'Home');
  await expect(page.getByRole('button', { name: /Print the slips/ })).toBeVisible();
  await slips(page);
  await page.evaluate(() => (window.print = () => dispatchEvent(new Event('beforeprint'))));
  await page.getByRole('button', { name: 'Print all 24' }).click();
  await section(page, 'Home');
  await expect(collect(page)).toBeVisible();
  await expect(page.locator('.next')).toHaveCount(0);

  // The next month starts with that water still to collect.
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00'));
  await page.reload();
  await expect(collect(page)).toBeVisible();
  await expect(page.locator('.next')).toHaveCount(0);
});

test('a reading that looks mistyped comes before printing, also once the next month starts', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);
  await section(page, 'Water');
  const reading = page.getByLabel('Present reading for BA-1A');
  await reading.fill('1');
  await reading.blur();
  await page.clock.setFixedTime(new Date('2026-12-24T09:00:00'));
  await page.reload();
  await section(page, 'Home');
  await expect(dates(page, 'December 2026')).toBeVisible();
  await page.getByRole('button', { name: "Check BA-1A's reading" }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(reading).toBeFocused();
  // Back on Home it's this month, and last month's slips say the same.
  await section(page, 'Home');
  await expect(dates(page, 'December 2026')).toBeVisible();
  await slips(page);
  await page.getByRole('button', { name: 'Check the reading' }).click();
  await expect(page.getByText('Past month')).toBeVisible();
  await expect(reading).toBeFocused();
});

test('a new account is set up from nothing', async ({ page }) => {
  await signUp(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`desktop-new-${label}.png`) });
  await shot('1-first-month');
  await page.getByRole('button', { name: 'Start with an empty month' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // Every screen leads to the next step, not to a blank page.
  for (const name of ['Units', 'Water', 'Home']) {
    await section(page, name);
    await expect(page.getByRole('heading', { name: 'Add your first property' })).toBeVisible();
  }
  await section(page, 'Money');
  await expect(page.getByText('No income yet')).toBeVisible();
  await section(page, 'Home');
  await shot('2-home');
  await page.getByRole('button', { name: 'Add property' }).click();
  await page.getByLabel('Name').fill('Sunrise');
  await page.getByRole('dialog').getByRole('button', { name: 'Add property' }).click();
  await page.getByRole('button', { name: 'Add unit' }).click();
  await page.getByLabel('Unit name').fill('101');
  await page.getByLabel('Rent (₱)', { exact: true }).fill('5,500');
  await page.getByRole('dialog').getByRole('button', { name: 'Add unit' }).click();
  await expect(collect(page)).toHaveText('₱5,500 to collect from 1 unit');
  await section(page, 'Units');
  await expect(tile(page, '101')).toHaveAccessibleName('101, ₱5,500 due');

  // The same name again is refused, in the form.
  await section(page, 'Settings');
  await page.getByRole('button', { name: 'Add unit' }).click();
  await page.getByLabel('Unit name').fill('101');
  await page.getByRole('dialog').getByRole('button', { name: 'Add unit' }).click();
  await expect(page.getByRole('alert')).toHaveText('Another unit has this name.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await section(page, 'Home');
  await expect(collect(page)).toContainText('1 unit');
});

test('the app keeps its own look, whichever stylesheet loads first', async ({ page }) => {
  await openSample(page);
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
  await openSample(page);
  const aside = page.locator('aside');
  const width = async () => (await aside.boundingBox())?.width; // none while the loaded page takes over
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
  await page.clock.setFixedTime(new Date('2026-01-10T09:00:00')); // the sheet's last month
  await signUp(page);
  const file = page.locator('input[type=file]');
  await file.setInputFiles({ name: 'photo.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a spreadsheet') });
  await expect(page.getByRole('alert')).toBeVisible();

  // It is saved at once, and Home opens.
  await file.setInputFiles(`${__dirname}/files/water.xlsx`);
  await expect(message(page)).toContainText('6 units and 2 months added');
  await expect(collect(page)).toBeVisible();
  await expect(page.locator('.who', { hasText: '1B' })).toContainText('Rest of rent');
  await page.screenshot({ path: test.info().outputPath('desktop-imported.png') });

  // The name for the units without a water meter is only a start.
  // Its rent came early, on December 31.
  await expect(page.locator('.card-of', { hasText: 'Sunrise, rent only' }).locator('.top')).toHaveText('Sunrise, rent onlyReceived in DecPaid');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.locator('.card-of', { hasText: 'Sunrise, rent only' }).locator('.top')).toHaveText('Sunrise, rent only₱16,000 receivedPaid');
  await page.getByRole('button', { name: 'Next month' }).click();
  await section(page, 'Units');
  await expect(page.locator('.tile').first()).toHaveAccessibleName(/^SR-2/); // the top floor is on top
  await section(page, 'Settings');
  await page.locator('summary', { hasText: 'Sunrise, rent only' }).click();
  await page.locator('details[open]').getByRole('button', { name: 'Edit property' }).click();
  await page.getByLabel('Name').fill('Shops');
  await page.getByRole('button', { name: 'Save property' }).click();
  await section(page, 'Home');
  await expect(page.locator('.card-of', { hasText: 'Shops' })).toBeVisible();
});

test('a month paid without a date is given one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-01-10T09:00:00'));
  await signUp(page);
  await page.locator('input[type=file]').setInputFiles(`${__dirname}/files/undated.xlsx`);
  await expect(message(page)).toContainText('6 units and 2 months added');
  await months(page, 'Rent');
  // SR-2B's rent for December has no date in the spreadsheet, nor is it owed.
  const december = page.locator('.history tr', { hasText: 'SR-2B' }).locator('td').nth(1);
  await expect(december).toHaveText('Paid');
  await page.screenshot({ path: test.info().outputPath('phone-paid-undated.png') });
  await december.getByRole('button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText("Rent, Dec '25");
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('6200');
  await page.screenshot({ path: test.info().outputPath('phone-paid-undated-form.png') });
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Date paid');
  await dialog.getByLabel('Date paid').fill('2025-12-05');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(december).toHaveText('Dec 5');
  await page.screenshot({ path: test.info().outputPath('phone-paid-dated.png') });

  // It is a payment like any other; without it, the month is still paid.
  await december.getByRole('button').click();
  await dialog.getByRole('button', { name: 'Delete payment' }).click();
  await expect(december).toHaveText('Paid');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(december).toHaveText('Dec 5');
});

test('rent paid ahead has the date it was paid', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-10T09:00:00'));
  await signUp(page);
  await page.locator('input[type=file]').setInputFiles(`${__dirname}/files/undated.xlsx`);
  await expect(message(page)).toContainText('6 units and 2 months added');
  const { units } = await (await page.request.get('/api/rentals/book')).json();
  const post = async (path, data) => expect((await page.request.post(`/api/rentals${path}`, { data })).status()).toBe(200);
  await post('/payments', { unit_id: units.find((u) => u.code === 'SR-1A').id, kind: 'rent', amount: 5500, paid_on: '2026-01-08' });
  await post('/months', { starts_on: '2026-01-11', ends_on: '2026-02-10', cut_off_on: '2026-02-20' });
  await page.reload();
  await months(page, 'Rent');
  const february = page.locator('.history tr', { hasText: 'SR-1A' }).locator('td').last();
  await expect(february).toHaveText('Jan 8');
  await february.getByRole('button').click();
  await expect(page.getByRole('dialog').getByLabel('Date paid')).toHaveValue('2026-01-08');
});

test('the records can be downloaded as a spreadsheet', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const link = page.getByRole('link', { name: 'Download' });
  await link.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('phone-export.png') });
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/^rentals-\d{4}-\d\d-\d\d\.xlsx$/);
  expect(await download.failure()).toBeNull();
});

test('light or dark is kept, and otherwise follows the device', async ({ page }) => {
  await openSample(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [light, dark] = ['rgb(245, 245, 247)', 'rgb(14, 14, 16)'];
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

test('the help opens the first time, from the ? button, and with what is on screen first', async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await openSample(page, { howTo: true });
  const help = page.getByRole('dialog');
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-help-${label}.png`) });
  await expect(help.getByRole('heading', { name: 'How do I…' })).toBeVisible();
  await expect(help.locator('h3').first()).toHaveText('Payments');
  await page.waitForTimeout(300);
  await shot('1-list');

  // It plays by itself, and each step can be tapped.
  await help.getByRole('button', { name: 'Change a payment’s date or amount' }).click();
  const steps = help.getByRole('listitem').getByRole('button');
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step', { timeout: 10_000 });
  await shot('2-plays');
  await steps.nth(3).click();
  await expect(steps.nth(3)).toHaveAttribute('aria-current', 'step');
  await expect(help.locator('.film')).toHaveAttribute('data-done', 'true', { timeout: 10_000 });
  // Nothing in the picture takes the focus, or changes the owner's records.
  expect(await page.evaluate(() => document.activeElement.tagName)).not.toBe('IFRAME');

  // The phone's Back goes to the questions, then closes it.
  await page.goBack();
  await expect(help.getByRole('button', { name: 'Change a payment’s date or amount' })).toBeFocused();
  await help.getByRole('button', { name: 'Close' }).click();
  await expect(help).toBeHidden();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull(); // its step in the history has gone
  await page.reload();
  await expect(collect(page)).toBeVisible();
  await expect(help).toBeHidden();
  await expect(page.locator('.latest .payment')).toHaveCount(4);

  // From a unit's details, what's about tenants comes first, and an answer leads to where it's done.
  await openUnit(page, 'BA-1A');
  await page.waitForTimeout(400);
  await shot('3-unit');
  await details(page).getByRole('button', { name: 'How to use' }).click();
  await expect(help.locator('h3').first()).toHaveText('Tenants');
  await help.getByRole('button', { name: 'Remove an old debt' }).click();
  await help.getByRole('button', { name: 'Open Units', exact: true }).click();
  await expect(help).toBeHidden();
  await expect(page.getByRole('button', { name: 'Older debt', pressed: true }).first()).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation').getByRole('button', { name: 'How to use' }).click();
  await help.getByRole('button', { name: 'Record a payment' }).click();
  await page.waitForTimeout(3500);
  await page.screenshot({ path: test.info().outputPath('desktop-help.png') });

  // With less motion, it stays on what the step does, without a hand.
  await help.getByRole('button', { name: 'Back' }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await help.getByRole('button', { name: 'Record a payment' }).click();
  await steps.nth(3).click();
  await expect(help.locator('.film')).toHaveAttribute('data-done', 'true');
  await expect(help.locator('.hand')).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('desktop-help-still.png') });
});

// Each plays on the app's own screens, so a change to one of those that leaves
// the hand with nothing to tap logs an error, which fails the test.
for (const lang of ['en', 'fil']) {
  for (const part of [0, 1, 2]) {
    test(`every answer in the help plays to its end, ${lang} ${part + 1}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 344, height: 882 });
      await openSample(page);
      await page.evaluate((lang) => localStorage.setItem('rentals:language', lang), lang);
      await page.reload();
      await page.locator('.month .round.phone-only').first().click();
      const help = page.getByRole('dialog');
      const questions = help.locator('.questions .item');
      await expect(questions).toHaveCount(21);
      for (let i = part; i < 21; i += 3) {
        await questions.nth(i).click();
        const last = help.locator('li button').last();
        await last.click();
        await expect(help.locator('.film')).toHaveAttribute('data-done', 'true', { timeout: 15_000 });
        await page.screenshot({ path: test.info().outputPath(`phone-help-${lang}-${String(i + 1).padStart(2, '0')}.png`) });
        expect(await help.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
        await help.locator('header .round').first().click();
      }
    });
  }
}

test('the language is picked in Settings, and kept', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await openSample(page);
  const shot = (label) => page.screenshot({ path: test.info().outputPath(`phone-fil-${label}.png`), fullPage: true });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Filipino' }).click();
  await expect(page.getByRole('heading', { name: 'Wika' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fil');
  await page.waitForTimeout(300);
  await shot('settings');
  for (const [name, label] of [['Home', 'home'], ['Mga unit', 'units'], ['Tubig', 'water'], ['Pera', 'money']]) {
    await section(page, name);
    await page.waitForTimeout(300);
    await shot(label);
    expect(await overflow(), name).toBeLessThanOrEqual(0);
  }
  // The newest month is the one in sight.
  await section(page, 'Mga unit');
  await page.getByRole('button', { name: 'Bawat buwan' }).click();
  await expect(page.locator('.history th').last()).toBeInViewport();
  await section(page, 'Home');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'sisingilin sa 26 unit' })).toBeVisible();
  await page.getByRole('button', { name: 'Ilista ang bayad' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^BA-1B/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('phone-fil-pay.png') });
  // The server's own messages are translated too.
  await page.getByLabel('Halaga (₱)').fill('0');
  await page.getByRole('button', { name: 'I-save ang bayad' }).click();
  await expect(page.getByRole('alert')).toHaveText('Ilagay ang halaga.');
  await page.getByRole('button', { name: 'Kanselahin' }).click();
  await section(page, 'Mga unit');
  await unit(page, 'BA-1B');
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('phone-fil-unit.png') });
});

test('an admin opens the records from their own account', async ({ page, browser }) => {
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const helper = await other.newPage();
  for (const p of [page, helper]) await p.clock.setFixedTime(new Date('2026-01-10T09:00:00'));
  const helperEmail = await signUp(helper);
  const ownerEmail = await signUp(page);
  await page.locator('input[type=file]').setInputFiles(`${__dirname}/files/water.xlsx`);
  await expect(page.getByRole('heading', { name: /to collect from/ })).toBeVisible();
  await section(page, 'Settings');
  await page.getByRole('button', { name: 'Add an admin' }).click();
  await page.getByLabel('Their email address').fill(helperEmail);
  await page.getByRole('button', { name: 'Add admin' }).click();
  await expect(page.getByRole('button', { name: `Remove ${helperEmail}` })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('desktop-admins.png'), fullPage: true });

  await helper.reload();
  await expect(helper.getByText(`${ownerEmail} made you an admin`)).toBeVisible();
  await helper.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(helper.getByRole('heading', { name: /to collect from/ })).toBeVisible();
  await expect(helper.getByRole('note')).toContainText(ownerEmail);
  await helper.screenshot({ path: test.info().outputPath('desktop-helper.png') });
  await helper.setViewportSize({ width: 390, height: 844 });
  await expect(helper.getByRole('navigation', { name: 'Sections' })).toBeInViewport();
  await helper.waitForTimeout(400); // laid out again at the new size
  await helper.screenshot({ path: test.info().outputPath('phone-helper.png') });

  // The next visit starts there, and a lost signal doesn't leave it.
  await helper.reload();
  await expect(helper.getByRole('heading', { name: /to collect from/ })).toBeVisible();
  await expect(helper.getByRole('note')).toContainText(ownerEmail);
  await other.setOffline(true);
  await expect(helper.getByText('Offline', { exact: false }).first()).toBeVisible();
  const checked = helper.waitForResponse('**/api/me');
  await other.setOffline(false);
  await checked;
  await expect(helper.getByRole('note')).toContainText(ownerEmail);

  // Their own stays open too, once they go back to it.
  await helper.getByRole('button', { name: 'My account' }).click();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();
  await helper.reload();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();
  await expect(helper.getByRole('button', { name: 'Open', exact: true })).toBeVisible();

  await page.getByRole('button', { name: `Remove ${helperEmail}` }).click();
  await page.getByRole('button', { name: 'Remove admin' }).click();
  await expect(page.getByRole('button', { name: `Remove ${helperEmail}` })).toBeHidden();
  await helper.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(helper.getByRole('alert')).toContainText('You can no longer open this account.');
  await helper.getByRole('button', { name: 'Back to my account' }).click();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();
  // Left open there, the next visit goes back to their own.
  await helper.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(helper.getByRole('alert')).toContainText('You can no longer open this account.');
  await helper.reload();
  await expect(helper.getByRole('heading', { name: 'Bring in your spreadsheet' })).toBeVisible();
  await expect(helper.getByRole('button', { name: 'Open', exact: true })).toBeHidden();
  await other.close();
});

test('the Amounts table shows rent paid per unit and totals per month', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
  await openSample(page);
  await months(page, 'Amounts');
  const table = page.locator('.history table');
  await expect(table.locator('tfoot td').first()).toHaveText('Total');

  // Every month column total in tfoot equals the sum of the peso amounts shown in that column.
  const totals = await table.evaluate((el) => {
    const bodyRows = [...el.querySelectorAll('tbody tr')];
    const footCells = [...el.querySelectorAll('tfoot td')].slice(1);
    const parse = (s) => {
      const m = s.match(/₱([\d,]+(?:\.\d+)?)/);
      return m ? Number(m[1].replace(/,/g, '')) : 0;
    };
    return footCells.map((cell, i) => ({
      shown: parse(cell.textContent ?? ''),
      summed: Math.round(bodyRows.reduce((s, r) => s + parse(r.querySelectorAll('td')[i + 1]?.textContent ?? ''), 0) * 100) / 100,
    }));
  });
  expect(totals.length).toBeGreaterThan(0);
  for (const { shown, summed } of totals) {
    expect(shown).toBe(summed);
    expect(shown).toBeGreaterThan(0);
  }

  // Tapping a paid amount cell opens its payment dialog, just like on the Rent tab.
  await table.locator('tbody button.when').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.screenshot({ path: test.info().outputPath('desktop-history-amounts.png'), fullPage: true });
});
