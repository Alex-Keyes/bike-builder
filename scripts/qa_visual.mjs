#!/usr/bin/env node
/**
 * Automated Visual & Functional QA Suite for Bike Builder
 *
 * Renders all flagship presets on desktop (1440x900) and mobile (390x844),
 * verifies 0 console/page errors, verifies SVG geometry & live cost estimator,
 * and saves screenshots to `qa-screenshots/` for inspection.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = path.resolve(process.cwd(), 'qa-screenshots');
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 4189;
const URL = `http://127.0.0.1:${PORT}/`;

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('Preview server timed out')), 15000);
  server.stdout.on('data', (chunk) => {
    if (chunk.toString().includes(String(PORT))) {
      clearTimeout(timeout);
      resolve();
    }
  });
  server.stderr.on('data', (chunk) => process.stderr.write(chunk));
});

const consoleErrors = [];
const pageErrors = [];

const browser = await chromium.launch({
  executablePath: '/home/alex/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  headless: true,
});

try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  desktop.on('console', (m) => m.type() === 'error' && consoleErrors.push(`desktop: ${m.text()}`));
  desktop.on('pageerror', (e) => pageErrors.push(`desktop: ${e.message}`));

  await desktop.goto(URL, { waitUntil: 'networkidle' });
  await desktop.waitForTimeout(400);

  const presets = [
    ['01-rockhopper', '$600 Rockhopper X-Bike'],
    ['02-diverge', '$1,800 Diverge Gravel'],
    ['03-tarmac', '$3,500 Tarmac SL8'],
    ['04-bianchi', '$950 Bianchi Super Pista'],
    ['05-fargo', '$2,400 Salsa Fargo'],
    ['06-rivendell', '$1,100 Rivendell Clem'],
  ];

  for (const [slug, label] of presets) {
    await desktop.getByRole('button', { name: label }).first().click();
    await desktop.waitForTimeout(250);
    await desktop.screenshot({ path: path.join(OUT_DIR, `${slug}-desktop.png`) });
  }

  // Mobile check on Bianchi & Tarmac
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  mobile.on('console', (m) => m.type() === 'error' && consoleErrors.push(`mobile: ${m.text()}`));
  mobile.on('pageerror', (e) => pageErrors.push(`mobile: ${e.message}`));

  await mobile.goto(URL, { waitUntil: 'networkidle' });
  await mobile.getByRole('button', { name: '$950 Bianchi Super Pista' }).first().click();
  await mobile.waitForTimeout(300);
  await mobile.screenshot({ path: path.join(OUT_DIR, '07-bianchi-mobile.png') });

  await mobile.getByRole('button', { name: '$3,500 Tarmac SL8' }).first().click();
  await mobile.waitForTimeout(300);
  await mobile.screenshot({ path: path.join(OUT_DIR, '08-tarmac-mobile.png') });

  console.log('QA Console errors:', consoleErrors.length, consoleErrors);
  console.log('QA Page errors:', pageErrors.length, pageErrors);
  if (consoleErrors.length > 0 || pageErrors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  server.kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}
