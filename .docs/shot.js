import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

const scriptDir = path.dirname(new URL(import.meta.url).pathname);
loadEnv(path.join(scriptDir, '.env.default'));
loadEnv(path.join(scriptDir, '.env'));
loadEnv(path.join(scriptDir, '..', '.env'));

const BASE = (process.env.SHOT_BASE_URL || 'http://home').replace(/\/+$/, '');
const OUT = process.env.SHOT_OUT_DIR || './screenshots';
const VIEWPORT = { width: 1300, height: 1000 };
const ZOOM = '1.0';
const THEMES = (process.env.SHOT_THEMES || 'light,dark').split(',').map((s) => s.trim()).filter(Boolean);

const log = (...a) => console.log('[shot]', ...a);

async function goto(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
}

async function scrollToTop(page) {
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  });
  await page.waitForTimeout(150);
}

async function newThemedContext(browser, theme) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await context.addInitScript(({ zoom, theme: forcedTheme }) => {
    const apply = () => {
      document.documentElement.style.zoom = zoom;
      document.documentElement.setAttribute('data-theme', forcedTheme);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
    else apply();
  }, { zoom: ZOOM, theme });
  return context;
}

async function shot(page, file, theme) {
  await page.evaluate((forcedTheme) => {
    document.documentElement.setAttribute('data-theme', forcedTheme);
  }, theme);
  await scrollToTop(page);
  await page.screenshot({ path: file, fullPage: true });
  log(file);
}

function linkNode(page, label) {
  return page.locator('.home-link').filter({
    has: page.locator('.home-link__label', { hasText: new RegExp(`^${label}$`, 'i') }),
  });
}

async function expandLink(page, label) {
  const node = linkNode(page, label);
  await node.locator('.home-link__head').click();
  await node.locator('.home-link__children').first().waitFor({ timeout: 15000 });
}

async function clickLinkEdit(page, label) {
  const node = linkNode(page, label);
  await node.locator('.home-link__actions').first().locator('.home-link__action').first().click();
}

// Order of the tabs rendered by SettingsPage (TABS in src/pages/SettingsPage.jsx).
const SETTINGS_TAB_SLUGS = ['system', 'paths', 'users'];

async function captureSettings(page, theme) {
  await goto(page, BASE + '/settings');
  await page.waitForSelector('.settings__tabs', { timeout: 15000 });
  await page.waitForSelector('.settings__panel, .settings-hint', { timeout: 15000 });
  await page.waitForTimeout(400);

  const tabs = await page.$$('.settings__tab');
  if (tabs.length === 0) throw new Error('No settings tabs found');

  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i];
    if (await tab.isDisabled()) continue;
    await tab.click();
    await page.waitForSelector('.settings__panel', { timeout: 15000 });
    await page.waitForTimeout(400);
    const slug = SETTINGS_TAB_SLUGS[i] || `tab-${i}`;
    await shot(page, path.join(OUT, `settings-${slug}-${theme}.png`), theme);
  }
}

async function authenticate(page) {
  // The picker seeds the user selection (localStorage "lanhome.user"),
  // which the other routes require.
  await goto(page, BASE + '/picker');
  await page.waitForSelector('.picker__card', { timeout: 15000 });

  const users = await page.$$('.picker__users .picker__user:not([disabled])');
  if (users.length === 0) {
    throw new Error('No selectable users on /picker; is the server reachable and seeded?');
  }
  await users[0].click();
  await page.waitForURL(/\/home\/?$/u, { timeout: 15000 });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const launchOptions = { headless: true, args: ['--no-sandbox', '--disable-cache'] };
  if (process.env.SHOT_CHROME_PATH) launchOptions.executablePath = process.env.SHOT_CHROME_PATH;
  const browser = await chromium.launch(launchOptions);

  for (const theme of THEMES) {
    const context = await newThemedContext(browser, theme);
    const page = await context.newPage();

    // 1) Picker (before any user is selected)
    await goto(page, BASE + '/picker');
    await page.waitForSelector('.picker__card', { timeout: 15000 });
    await page.waitForTimeout(600);
    await shot(page, path.join(OUT, `picker-${theme}.png`), theme);

    // 2) Authenticate by selecting the first user, then capture the app pages
    await authenticate(page);

    // 3) Home (with the "AI" group expanded)
    await goto(page, BASE + '/home');
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.home-link__head', { timeout: 15000 });
    await expandLink(page, 'AI');
    await page.waitForTimeout(400);
    await shot(page, path.join(OUT, `home-${theme}.png`), theme);

    // 4) Edit mode via the top-right "Edit" button
    await page.click('.topnav__edit');
    await page.waitForSelector('.home-link__actions', { timeout: 15000 });
    await page.waitForTimeout(400);
    await shot(page, path.join(OUT, `edit-mode-${theme}.png`), theme);

    // 5) Edit modal for the "AI" link while in edit mode
    await clickLinkEdit(page, 'AI');
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.waitForTimeout(300);
    await shot(page, path.join(OUT, `ai-edit-${theme}.png`), theme);

    // 6) Profile
    await goto(page, BASE + '/profile');
    await page.waitForSelector('.settings__container', { timeout: 15000 });
    await page.waitForTimeout(600);
    await shot(page, path.join(OUT, `profile-${theme}.png`), theme);

    // 7) Settings: one screenshot per unlocked tab
    await captureSettings(page, theme);

    await context.close();
  }

  await browser.close();
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});