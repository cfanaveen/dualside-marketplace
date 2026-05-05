/**
 * Single source of truth for "are we in demo mode?".
 *
 * Demo mode is gated by the BIDCONNECT_MODE env var. The check is
 * intentionally strict: anything other than the literal string "demo" is
 * treated as production.
 *
 * Why a separate database file?
 *   In demo mode we open `marketplace.demo.db`. In production we open
 *   `marketplace.db`. Real and synthesized data therefore cannot share a
 *   table — a code bug, a misclick, or a hostile prompt cannot leak demo
 *   rows into the production environment.
 */

export type Mode = "production" | "demo";

export function getMode(): Mode {
  return process.env.BIDCONNECT_MODE === "demo" ? "demo" : "production";
}

export function isDemoMode(): boolean {
  return getMode() === "demo";
}

export function dbFilename(): string {
  return isDemoMode() ? "marketplace.demo.db" : "marketplace.db";
}

/** Throws if called outside demo mode. Use at the top of seed generators. */
export function requireDemoMode(scriptName: string): void {
  if (!isDemoMode()) {
    throw new Error(
      `[${scriptName}] refused to run: BIDCONNECT_MODE is not 'demo'. ` +
        `Set BIDCONNECT_MODE=demo to use this script. See docs/DEMO_PRINCIPLES.md.`
    );
  }
}

/**
 * Banner copy injected into HTML templates. Always rendered when
 * isDemoMode() is true; empty string in production.
 */
export function demoBannerHtml(): string {
  if (!isDemoMode()) return "";
  return `<div class="demo-banner" role="status" aria-live="polite">
    <strong>DEMO ENVIRONMENT</strong>
    — listings on this page are synthetic and exist for demonstration only.
    See <a href="/docs/DEMO_PRINCIPLES.md">demo principles</a>.
  </div>`;
}

export function demoBannerText(): string {
  if (!isDemoMode()) return "";
  return "DEMO ENVIRONMENT — synthetic data for demonstration only.";
}
