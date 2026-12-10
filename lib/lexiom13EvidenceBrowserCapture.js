/**
 * Lexiom 1.3 — host browser capture for SCREEN-SHOT evidences.
 * Opens the bud preview URL, runs a small generic interact scenario, writes PNG.
 */

import { promises as fsp } from 'fs';
import path from 'path';

/** @type {null | ((args: object) => Promise<object>)} */
let testCaptureFn = null;
/** @type {null | boolean} */
let playwrightProbeCache = null;

/** Test-only hook. Pass null to clear. */
export function setEvidenceBrowserCaptureForTests(fn) {
  testCaptureFn = typeof fn === 'function' ? fn : null;
}

/** Test-only: reset cached Chromium availability probe. */
export function resetPlaywrightChromiumProbeForTests() {
  playwrightProbeCache = null;
}

/** True when Playwright reports a missing browser binary (install required). */
export function isPlaywrightBrowserMissingDetail(detail) {
  const d = String(detail || '');
  return (
    /Executable doesn't exist/i.test(d) ||
    /browserType\.launch/i.test(d) ||
    /npx playwright install/i.test(d) ||
    /Looks like Playwright was just installed/i.test(d)
  );
}

/**
 * Soft-defer SCREEN-SHOT when the host cannot capture (missing browsers / module),
 * so a green builder SUD is not discarded. Preview HTTP failures also defer.
 */
export function shouldDeferScreenshotFailure(reason, detail) {
  const r = String(reason || '');
  if (r === 'evidence_shot_no_playwright') return true;
  if (r === 'evidence_shot_preview_http') return true;
  if (r === 'evidence_shot_failed' && isPlaywrightBrowserMissingDetail(detail)) {
    return true;
  }
  return false;
}

/**
 * Cheap probe: can Chromium launch? Cached for the process lifetime.
 * @returns {Promise<{ ok: boolean, detail?: string }>}
 */
export async function probePlaywrightChromiumAvailable() {
  if (playwrightProbeCache === true) return { ok: true };
  if (playwrightProbeCache === false) {
    return {
      ok: false,
      detail:
        'Playwright Chromium not available. Run: npx playwright install chromium'
    };
  }
  let chromium;
  try {
    ({ chromium } = await import('@playwright/test'));
  } catch (error) {
    playwrightProbeCache = false;
    return {
      ok: false,
      detail: error?.message || '@playwright/test not available'
    };
  }
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    playwrightProbeCache = true;
    return { ok: true };
  } catch (error) {
    playwrightProbeCache = false;
    const detail = error?.message || String(error);
    return {
      ok: false,
      detail: isPlaywrightBrowserMissingDetail(detail)
        ? `${detail.split('\n')[0]}\nRun: npx playwright install chromium`
        : detail
    };
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
  }
}

export function softwarePreviewUrl(runId, port) {
  const p = Number(port) || parseInt(process.env.PORT || '8080', 10) || 8080;
  const id = encodeURIComponent(String(runId || '').trim());
  return `http://127.0.0.1:${p}/lexiom13/preview/${id}/`;
}

/** Fixed probe for Input-safety–class SCREEN-SHOT DoEs (white-heat markup injection). */
export const PROHIBITED_INPUT_PROBE = '<script>alert(1)</script>';

/**
 * Choose a headless interact scenario from the DoE inspection_prompt.
 * Safety: prohibited/blocked/reject + input/validation/markup/action.
 * Default: greeting happy-path (Ram).
 * @param {string} [doeClaim]
 * @returns {'greeting' | 'prohibited_input'}
 */
export function selectSoftwareInteractScenario(doeClaim) {
  const claim = String(doeClaim || '');
  const safetySignal = /prohibit|reject|blocked/i.test(claim);
  const inputSignal = /input|validat|markup|action/i.test(claim);
  if (safetySignal && inputSignal) return 'prohibited_input';
  return 'greeting';
}

async function locateSoftwareFormControls(page) {
  const input = page
    .locator(
      'input[type="text"], input[type="search"], input:not([type]), textarea'
    )
    .first();
  if ((await input.count()) === 0) {
    return { input: null, submit: null };
  }
  const submit = page
    .locator(
      'button[type="submit"], input[type="submit"], button:has-text("Submit")'
    )
    .first();
  return {
    input,
    submit: (await submit.count()) > 0 ? submit : null
  };
}

/**
 * Fill the first text-like input and click Submit when present (Hello-World–class SPAs).
 * Safe no-op when controls are missing.
 */
export async function runDefaultSoftwareInteract(page) {
  const { input, submit } = await locateSoftwareFormControls(page);
  if (!input) return { interacted: false, scenario: 'greeting' };
  await input.fill('Ram');
  if (submit) {
    await submit.click();
    try {
      await page
        .getByText(/hello\s+ram/i)
        .first()
        .waitFor({ state: 'visible', timeout: 4000 });
    } catch {
      await page.waitForTimeout(500);
    }
  }
  return { interacted: true, scenario: 'greeting' };
}

/**
 * Inject prohibited markup, submit, briefly wait for a validation alert, then return.
 * Always leaves the page in the post-attempt state for a first-hand screenshot
 * (alert present or not — never falls back to the greeting path).
 */
export async function runProhibitedInputSoftwareInteract(page) {
  const { input, submit } = await locateSoftwareFormControls(page);
  if (!input) return { interacted: false, scenario: 'prohibited_input' };
  await input.fill(PROHIBITED_INPUT_PROBE);
  if (submit) {
    await submit.click();
    try {
      await page
        .locator(
          '[role="alert"], .alert-danger, .validation-alert.show, .invalid-feedback'
        )
        .or(
          page.getByText(
            /prohibit|invalid|blocked|reject|not allowed|validation/i
          )
        )
        .first()
        .waitFor({ state: 'visible', timeout: 4000 });
    } catch {
      await page.waitForTimeout(500);
    }
  }
  return { interacted: true, scenario: 'prohibited_input' };
}

/**
 * Run the interact scenario selected from the DoE claim.
 * @param {import('@playwright/test').Page} page
 * @param {string} [doeClaim]
 */
export async function runSoftwareInteractForDoe(page, doeClaim) {
  const scenario = selectSoftwareInteractScenario(doeClaim);
  if (scenario === 'prohibited_input') {
    return runProhibitedInputSoftwareInteract(page);
  }
  return runDefaultSoftwareInteract(page);
}

/**
 * @param {{
 *   outDir: string,
 *   runId: string,
 *   expectedRelativePath: string,
 *   previewUrl?: string,
 *   viewport?: { width: number, height: number },
 *   interact?: boolean,
 *   doeClaim?: string
 * }} args
 */
export async function captureSoftwareEvidenceScreenshot(args) {
  if (testCaptureFn) {
    return testCaptureFn(args);
  }

  const outDir = args.outDir;
  const rel = String(args.expectedRelativePath || '').replace(/\\/g, '/');
  if (!outDir || !rel) {
    return { ok: false, reason: 'evidence_shot_bad_args', detail: 'Missing outDir or path' };
  }

  const abs = path.join(outDir, ...rel.split('/'));
  await fsp.mkdir(path.dirname(abs), { recursive: true });

  const url =
    args.previewUrl ||
    softwarePreviewUrl(args.runId, parseInt(process.env.PORT || '8080', 10));
  const viewport = args.viewport || { width: 1280, height: 720 };
  const doInteract = args.interact !== false;
  const doeClaim = args.doeClaim;

  let chromium;
  try {
    ({ chromium } = await import('@playwright/test'));
  } catch (error) {
    return {
      ok: false,
      reason: 'evidence_shot_no_playwright',
      detail: error?.message || '@playwright/test not available'
    };
  }

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport });
    const res = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: 45000
    });
    if (!res || !res.ok()) {
      return {
        ok: false,
        reason: 'evidence_shot_preview_http',
        detail: `Preview HTTP ${res ? res.status() : 'null'} for ${url}`
      };
    }
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    let interactMeta = null;
    if (doInteract) {
      interactMeta = await runSoftwareInteractForDoe(page, doeClaim);
    }
    await page.screenshot({ path: abs, type: 'png', fullPage: false });
    return {
      ok: true,
      artifact_path: rel,
      preview_url: url,
      collected_by: 'host_browser_shot',
      interact_scenario: interactMeta?.scenario || null
    };
  } catch (error) {
    const detail = error?.message || String(error);
    if (isPlaywrightBrowserMissingDetail(detail)) {
      return {
        ok: false,
        reason: 'evidence_shot_no_playwright',
        detail: `${detail.split('\n')[0]}\nRun: npx playwright install chromium`
      };
    }
    return {
      ok: false,
      reason: 'evidence_shot_failed',
      detail
    };
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
  }
}
