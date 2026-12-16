import { expect, type Page, test, type TestInfo } from '@playwright/test';

const named = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const hash = (page: Page) => page.evaluate(() => location.hash);
const stepsOf = (page: Page, voice: string) =>
  page.getByRole('img', { name: new RegExp(`^${voice}:`) });

async function shot(page: Page, name: string, info: TestInfo) {
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
}

async function open(page: Page) {
  await page.goto('/');
  await expect.poll(async () => (await hash(page)).length).toBeGreaterThan(20);
}

/** Current pattern, read off the chip the playhead marks. */
const playing = (page: Page) => page.locator('.chip.now').getAttribute('aria-label');

test.describe('workspace', () => {
  test('reaches every matrix of every level from the tabs', async ({ page }, info) => {
    await open(page);
    for (let i = 0; i < 3; i++) await named(page, 'add level').click();
    await expect(named(page, 'add level')).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'root' })).toBeVisible();
    await expect(page.getByRole('grid')).toBeVisible();
    for (let level = 1; level <= 4; level++) {
      await named(page, `level ${level}`).click();
      for (let m = 1; m <= 4; m++) {
        const name = `L${level} matrix ${m}`;
        await named(page, name).click();
        await expect(page.getByRole('heading', { name })).toBeVisible();
        await expect(page.getByRole('grid')).toBeVisible();
      }
    }
    await shot(page, 'levels', info);
    await named(page, 'remove L4').click();
    await expect(named(page, 'level 4')).toHaveCount(0);
  });

  test('density and accent change the beat', async ({ page }, info) => {
    await open(page);
    await named(page, 'snare').click();
    const density = page.getByRole('slider', { name: 'density' });
    const before = await hash(page);
    await density.fill('98');
    const full = (await stepsOf(page, 'snare').getAttribute('aria-label')) ?? '';
    await density.fill('2');
    const empty = (await stepsOf(page, 'snare').getAttribute('aria-label')) ?? '';
    const rests = (s: string) => s.split('rest').length - 1;
    expect(rests(empty)).toBeGreaterThan(rests(full));
    await density.fill('98');
    await page.getByRole('slider', { name: 'accent' }).fill('98');
    await expect(stepsOf(page, 'snare')).toHaveAttribute('aria-label', /accent/);
    await expect.poll(() => hash(page)).not.toBe(before);
    await shot(page, 'pattern', info);
  });

  test('all patterns moves the voice everywhere', async ({ page }) => {
    await open(page);
    const density = page.getByRole('slider', { name: 'density' });
    await named(page, 'pattern 2').click();
    await density.fill('30');
    const before = Number(await density.inputValue());
    await named(page, 'pattern 1').click();
    await density.fill('50');
    await named(page, 'all patterns').click();
    await density.fill('90');
    await named(page, 'pattern 2').click();
    expect(Number(await density.inputValue())).toBeGreaterThan(before + 10);
  });

  test('a picked cell can be set with its slider', async ({ page }) => {
    await open(page);
    await named(page, 'root').click();
    await page.getByRole('gridcell').nth(1).click();
    await page.getByRole('slider', { name: 'selected cell' }).fill('80');
    await expect(page.getByRole('gridcell').nth(1)).toHaveText('.80');
  });

  test('loop repeats the selection until it is turned off', async ({ page }, info) => {
    test.setTimeout(60_000);
    await open(page);
    await named(page, 'pattern 3').click();
    await named(page, 'loop').click();
    await named(page, 'play').click();
    await expect(named(page, 'pause')).toBeVisible({ timeout: 15_000 });
    for (let i = 0; i < 12; i++) {
      expect(await playing(page)).toBe('pattern 3');
      await page.waitForTimeout(250);
    }
    await shot(page, 'looping', info);
    await named(page, 'loop').click();
    await expect.poll(() => playing(page), { timeout: 30_000 }).not.toBe('pattern 3');
    await named(page, 'root').click();
    await expect(named(page, 'loop')).toBeDisabled();
  });

  test('counts and voices change in place', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page);
    await named(page, 'more patterns').click();
    await expect(page.getByRole('slider', { name: 'density' })).toBeVisible();
    await expect(named(page, 'pattern 7')).toHaveAttribute('aria-pressed', 'true');
    await named(page, 'fewer patterns').click();
    await expect(named(page, 'pattern 6')).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('add voice').selectOption('clap');
    await expect(page.getByRole('heading', { name: 'clap' })).toBeVisible();
    await named(page, 'remove clap').click();
    await expect(page.getByRole('heading', { name: 'kick' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('clicking the timeline selects what is there', async ({ page }) => {
    await open(page);
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no canvas');
    await page.locator('canvas').click({ position: { x: 20, y: 10 } });
    await expect(page.getByRole('heading', { name: /^L1 matrix \d$/ })).toBeVisible();
    await page.locator('canvas').click({ position: { x: box.width * 0.6, y: box.height - 8 } });
    await expect(page.getByRole('group', { name: 'beats', exact: true })).toBeVisible();
  });

  test('fits the screen without sideways scrolling', async ({ page }, info) => {
    await open(page);
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    for (const voice of ['clap', 'tom', 'ride', 'shaker'])
      await page.getByLabel('add voice').selectOption(voice);
    for (let i = 0; i < 2; i++) await named(page, 'more patterns').click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await named(page, 'level 1').click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await shot(page, 'crowded', info);
  });

  test('keeps play in view on a phone and returns to a voice from a level', async ({ page }) => {
    await open(page);
    await named(page, 'level 1').click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    if ((page.viewportSize()?.width ?? 0) < 600)
      await expect(named(page, 'play')).toBeInViewport({ ratio: 1 });
    await named(page, 'hat').click();
    await expect(page.getByRole('heading', { name: 'hat' })).toBeVisible();
  });

  test('keyboard focus survives a rebuild', async ({ page }) => {
    await open(page);
    await named(page, 'snare').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'snare' })).toBeVisible();
    await expect(named(page, 'snare')).toBeFocused();
    await named(page, 'more patterns').focus();
    await page.keyboard.press('Enter');
    await expect(named(page, 'more patterns')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(named(page, 'more patterns')).toBeDisabled();
    await expect(named(page, 'patterns')).toBeFocused();
    const perBeat = page.getByRole('group', { name: 'steps per beat' });
    await perBeat.getByRole('button', { name: '4' }).focus();
    await page.keyboard.press('l');
    await expect(named(page, 'level 2')).toBeVisible();
    await expect(perBeat.getByRole('button', { name: '4' })).toBeFocused();
  });

  test('losing the focused control leaves the rows in place', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 500 });
    await open(page);
    const remove = named(page, 'remove perc');
    await remove.scrollIntoViewIfNeeded();
    await remove.focus();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const rowTop = async () => (await named(page, 'remove hat').boundingBox())?.y ?? NaN;
    const before = await rowTop();
    await page.keyboard.press('Enter');
    await expect(remove).toHaveCount(0);
    expect(Math.abs((await rowTop()) - before)).toBeLessThan(2);
  });

  test('looping survives removing what is looped', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page);
    await named(page, 'pattern 6').click();
    await named(page, 'loop').click();
    await named(page, 'play').click();
    await expect(named(page, 'pause')).toBeVisible({ timeout: 15_000 });
    await named(page, 'fewer patterns').click();
    await expect.poll(() => playing(page), { timeout: 15_000 }).toBe('pattern 5');
    expect(errors).toEqual([]);
  });
});
