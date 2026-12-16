import { expect, type Page, test } from '@playwright/test';

interface Started {
  at: number;
  stopAt: number;
  length: number;
}

interface Probe {
  ctx: BaseAudioContext | null;
  hits: Started[];
}

/** Record every hit the app puts on the real audio clock, and when it is cut. */
async function recordHits(page: Page) {
  await page.addInitScript(() => {
    const probe: Probe = { ctx: null, hits: [] };
    (window as unknown as { probe: Probe }).probe = probe;
    const bySource = new WeakMap<AudioScheduledSourceNode, Started>();
    const proto = AudioBufferSourceNode.prototype;
    const start = proto.start;
    const stop = proto.stop;
    proto.start = function (when = 0, offset = 0) {
      const hit = { at: when, stopAt: Infinity, length: this.buffer?.duration ?? 0 };
      probe.ctx = this.context;
      probe.hits.push(hit);
      bySource.set(this, hit);
      start.call(this, when, offset);
    };
    proto.stop = function (when = 0) {
      const hit = bySource.get(this);
      if (hit) hit.stopAt = when;
      stop.call(this, when);
    };
  });
}

/** Seconds of sound still to come, and how many hits have been scheduled so far. */
function outstanding(page: Page) {
  return page.evaluate(() => {
    const { ctx, hits } = (window as unknown as { probe: Probe }).probe;
    const now = ctx?.currentTime ?? 0;
    const tail = hits.map((h) => Math.min(h.stopAt, h.at + h.length) - now);
    return { seconds: Math.max(0, ...tail), count: hits.length };
  });
}

/** Covers the first play, which fetches and decodes every sample. */
const LOAD = { timeout: 15_000 };

const play = (page: Page) => page.getByRole('button', { name: 'play', exact: true });
const pause = (page: Page) => page.getByRole('button', { name: 'pause', exact: true });

test.describe('playback', () => {
  test('pause silences queued and ringing hits, and play resumes', async ({ page }) => {
    await recordHits(page);
    await page.goto('/');
    for (let round = 0; round < 3; round++) {
      await play(page).click();
      const before = (await outstanding(page)).count;
      await expect
        .poll(async () => (await outstanding(page)).count, LOAD)
        .toBeGreaterThan(before + 4);
      await pause(page).click();
      const paused = await outstanding(page);
      expect(paused.seconds).toBeLessThan(0.05);
      await page.waitForTimeout(500);
      expect((await outstanding(page)).count).toBe(paused.count);
    }
  });

  test('a second click while samples load cancels the start', async ({ page }) => {
    await recordHits(page);
    await page.route('**/kits/**', async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.continue();
    });
    await page.goto('/');
    const button = page.locator('button.play');
    await button.click();
    await button.click();
    await page.waitForTimeout(1500);
    await expect(button).toHaveText('play');
    expect((await outstanding(page)).count).toBe(0);

    await button.click();
    await expect.poll(async () => (await outstanding(page)).count, LOAD).toBeGreaterThan(0);
    await pause(page).click();
    const { count } = await outstanding(page);
    await page.waitForTimeout(500);
    expect((await outstanding(page)).count).toBe(count);
  });

  test('changing the kit while samples load still starts', async ({ page }) => {
    await recordHits(page);
    await page.route('**/kits/acoustic/**', async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.continue();
    });
    await page.route('**/kits/electronic/**', async (route) => {
      await new Promise((done) => setTimeout(done, 900));
      await route.continue();
    });
    await page.goto('/');
    await page.locator('button.play').click();
    await page.getByRole('button', { name: 'electronic' }).click();
    await expect(pause(page)).toBeVisible(LOAD);
    await expect.poll(async () => (await outstanding(page)).count, LOAD).toBeGreaterThan(0);
  });

  test('a failed sample load is reported and can be retried', async ({ page }) => {
    await page.route('**/kits/**', (route) => route.abort());
    await page.goto('/');
    await play(page).click();
    await expect(page.getByText('sounds failed to load')).toBeVisible();
    await page.unroute('**/kits/**');
    await play(page).click();
    await expect(pause(page)).toBeVisible(LOAD);
  });

  test('edits to levels, voices, and tempo keep playback running', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await recordHits(page);
    await page.goto('/');
    await play(page).click();
    await expect.poll(async () => (await outstanding(page)).count, LOAD).toBeGreaterThan(4);
    await page.getByRole('button', { name: 'add level' }).click();
    await page.getByRole('button', { name: 'remove kick' }).evaluate((b) => {
      (b as HTMLButtonElement).click();
    });
    await page.getByLabel('bpm').focus();
    await page.keyboard.press('Shift+ArrowUp');
    const { count } = await outstanding(page);
    await expect.poll(async () => (await outstanding(page)).count, LOAD).toBeGreaterThan(count + 4);
    expect(errors).toEqual([]);
  });
});

test.describe('controls', () => {
  test('removing a voice keeps mute on the voice it was set on', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'mute snare' }).click();
    await page.getByRole('button', { name: 'remove kick' }).click();
    await expect(page.getByRole('button', { name: 'remove kick' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'mute snare' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: 'mute hat', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.getByRole('button', { name: 'remove hat' }).click();
    await page.getByRole('button', { name: 'remove perc' }).click();
    await expect(page.getByRole('button', { name: 'remove snare' })).toBeDisabled();
  });

  test('export highlights the chosen length', async ({ page }, info) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'export' }).click();
    const bars = page.getByRole('group', { name: 'bars' });
    await bars.getByRole('button', { name: '64' }).click();
    await expect(bars.getByRole('button', { name: '64' })).toHaveAttribute('aria-pressed', 'true');
    await expect(bars.getByRole('button', { name: '16' })).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: info.outputPath('export.png') });
  });

  test('an open editor follows added voices and levels', async ({ page }, info) => {
    await page.goto('/');
    const canvas = page.locator('canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no canvas');
    await canvas.click({ position: { x: box.width * 0.5, y: box.height - 10 } });
    await page.getByLabel('add voice').selectOption('clap', { force: true });
    await expect(page.getByRole('heading', { name: 'clap' })).toBeAttached();
    await page.getByRole('button', { name: 'close editor' }).click();
    await page.keyboard.press('l');
    await canvas.click({ position: { x: box.width * 0.6, y: 8 } });
    await expect(page.getByText('over L2 nodes')).toBeVisible();
    await page.keyboard.press('l');
    await expect(page.getByText('over L3 nodes')).toBeVisible();
    await page.screenshot({ path: info.outputPath('editor.png') });
  });
});
