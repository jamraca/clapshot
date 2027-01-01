import { readFile } from 'node:fs/promises';
import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['iPad (gen 7)'], browserName: 'webkit' });

test('touch play, scrub, save a JPEG drawing and reopen its frame', async ({ page }) => {
  // Exercise the JPEG fallback used by browsers that cannot encode WebP.
  await page.addInitScript(() => {
    const encode = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
      return encode.call(this, type === 'image/webp' ? 'image/png' : type, quality);
    };
  });

  const drawingOnWire: { drawing?: string; timecode?: string } = {};
  page.on('websocket', (ws) => {
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const message = JSON.parse(payload);
      if (message.addComment) Object.assign(drawingOnWire, message.addComment);
    });
  });

  await page.goto('/');
  await page.locator('input[type=file][accept*="video"]').setInputFiles({
    name: 'touch-review.mp4',
    mimeType: 'video/mp4',
    buffer: await readFile('/assets/sample.mp4'),
  });
  const tile = page.getByTitle('touch-review.mp4', { exact: true }).first();
  await expect(tile).toBeVisible({ timeout: 90_000 });
  await tile.tap();

  const video = page.locator('video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await expect(video).toHaveAttribute('playsinline', '');
  const play = page.getByRole('button', { name: 'Play/Pause' });
  await play.tap();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await play.tap();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);

  const timeline = page.locator('progress');
  const bar = await timeline.boundingBox();
  if (!bar) throw new Error('Timeline is missing');
  await timeline.tap({ position: { x: bar.width * 0.55, y: bar.height / 2 } });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) =>
    !v.seeking && Math.abs(v.currentTime / v.duration - 0.55) < 0.03,
  )).toBe(true);
  const frameTime = await video.evaluate((v: HTMLVideoElement) => v.currentTime);

  await page.getByRole('button', { name: 'Draw on video' }).tap();
  const canvas = page.locator('canvas:visible');
  const before = await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  // Playwright's WebKit touchscreen supports taps. Send the stroke through the
  // board's touch event listeners instead of substituting desktop mouse events.
  await canvas.evaluate(async (c) => {
    const bounds = c.getBoundingClientRect();
    function touch(type: string, fraction: number) {
      const contact = {
        pageX: bounds.left + window.scrollX + fraction * bounds.width,
        pageY: bounds.top + window.scrollY + 0.45 * bounds.height,
      };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [contact] });
      c.dispatchEvent(event);
    }
    touch('touchstart', 0.2);
    for (const x of [0.3, 0.4, 0.5]) {
      touch('touchmove', x);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }
    touch('touchend', 0.5);
  });
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(before);
  const note = 'Review this frame';
  await page.getByPlaceholder(/Add a comment/).fill(note);
  await page.getByRole('button', { name: 'Send' }).tap();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  expect(drawingOnWire.drawing).toMatch(/^data:image\/jpeg;base64,/);
  expect(drawingOnWire.timecode).toMatch(/^\d\d:\d\d:\d\d:\d\d$/);

  await page.reload();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await page.getByText(note, { exact: true }).tap();
  await expect(canvas).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Timecode' })).toHaveValue(drawingOnWire.timecode!);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => Math.abs(v.currentTime - frameTime)))
    .toBeLessThan(0.06);
  await expect.poll(() => canvas.evaluate(c => {
    const annotation = c.getBoundingClientRect();
    const frame = document.querySelector('video')!.getBoundingClientRect();
    return annotation.x === frame.x && annotation.y === frame.y &&
      annotation.width === frame.width && annotation.height === frame.height;
  })).toBe(true);
  expect(await canvas.evaluate(async (c: HTMLCanvasElement, drawing: string) => {
    const image = new Image();
    image.src = drawing;
    await image.decode();
    const original = document.createElement('canvas');
    original.width = c.width;
    original.height = c.height;
    const expected = original.getContext('2d')!;
    expected.drawImage(image, 0, 0, c.width, c.height);
    const actual = c.getContext('2d')!;
    const x = Math.round(c.width * 0.4), y = Math.round(c.height * 0.45);
    return Array.from(actual.getImageData(x, y, 1, 1).data)
      .every((channel, index) => channel === expected.getImageData(x, y, 1, 1).data[index]);
  }, drawingOnWire.drawing!)).toBe(true);
});
