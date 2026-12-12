import { afterAll, beforeAll, expect, test } from 'bun:test';
import { compileString } from 'sass';
import type { BrowserContext } from 'playwright';
import { launchChromium } from '../../scripts/browser-profile';

// The divider is absolutely positioned over the bottom pixel of the 48px tab row.
// It must not take pointer events, or that pixel is dead for a tab's hit target.
let css: string;
let context: BrowserContext;

beforeAll(async () => {
  css = compileString("@use 'components/tabs';", { loadPaths: ['src/styles'] }).css;
  context = await launchChromium({ headless: true });
});

afterAll(async () => {
  await context?.close();
});

test('tabs divider does not intercept hits on the tab bottom pixel', async () => {
  const page = await context.newPage();
  try {
    await page.setContent(
      '<!doctype html><html><body>' +
        '<div class="mtrl-tabs mtrl-tabs--primary" style="width:320px">' +
        '<button class="mtrl-button mtrl-tab" type="button"><span>Tab</span></button>' +
        '<div class="mtrl-tabs__divider"></div>' +
        '</div></body></html>',
    );
    await page.addStyleTag({ content: css });
    const measured = await page.evaluate(() => {
      const row = document.querySelector('.mtrl-tabs') as HTMLElement;
      const tab = document.querySelector('.mtrl-tab') as HTMLElement;
      const rect = tab.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 0.5) as Element | null;
      return {
        rowHeight: row.getBoundingClientRect().height,
        tabHeight: rect.height,
        hitTarget: hit?.closest('.mtrl-tab') ? 'tab' : (hit?.className ?? 'none'),
      };
    });
    expect(measured.rowHeight).toBe(48);
    expect(measured.tabHeight).toBe(48);
    expect(measured.hitTarget).toBe('tab');
  } finally {
    await page.close();
  }
});
