/**
 * Tunables for the construction-vertical demo system.
 *
 * Anything that controls the *volume* or *cadence* of demo activity lives
 * here so we never have to grep the codebase for magic numbers.
 *
 * Important: these settings only matter in demo mode. In production mode
 * (BIDCONNECT_MODE=production) the schedulers refuse to run.
 */

export const SEED_CONFIG = {
  // ---- Volume ----
  DEFAULT_DEMO_VENDOR_COUNT: 10_000,
  DEFAULT_DEMO_BUYER_COUNT: 10_000,

  // ---- Pacing for the demo broadcast scheduler ----
  // Daily volume range when --simulate-day is used without an explicit count.
  DEMO_BROADCASTS_PER_DAY_MIN: 80,
  DEMO_BROADCASTS_PER_DAY_MAX: 200,

  // Quote latency (minutes after broadcast creation) — front-loaded.
  DEMO_QUOTE_DELAY_MIN_MIN: 5,
  DEMO_QUOTE_DELAY_MAX_MIN: 360,
  DEMO_QUOTES_PER_BROADCAST_MIN: 4,
  DEMO_QUOTES_PER_BROADCAST_MAX: 12,

  // Auto-close window for demo broadcasts.
  DEMO_BROADCAST_AUTOCLOSE_HOURS: 36,

  // ---- Graduation ----
  // Once a category has this many real vendors, demo broadcasts in that
  // category stop. Configurable per-category via the admin dashboard.
  REAL_VENDOR_THRESHOLD_PER_CATEGORY: 50,

  // ---- Master kill switch (within demo mode) ----
  SEED_ENABLED: true,

  // ---- Demo signatures (do not change without updating audit.ts) ----
  DEMO_EMAIL_DOMAIN: "demo.bidconnect.local",
  DEMO_PHONE_PREFIX: "+91-DEMO-",   // e.g. "+91-DEMO-4123-9981"
  DEMO_GST_PREFIX: "DEMO-",         // e.g. "DEMO-V-00001"

  // ---- Generator metadata ----
  GENERATOR_VERSION: "1.0.0",
} as const;

/** Subset of categories used to weight vendor specialization realistically. */
export const VENDOR_CATEGORY_WEIGHTS: Record<string, number> = {
  structural_materials: 18,
  plumbing_sanitary: 10,
  electrical: 10,
  flooring: 9,
  carpentry_woodwork: 8,
  labour_contractors: 7,
  hardware: 7,
  wall_finishing: 7,
  furniture: 6,
  equipment_rental: 5,
  doors_windows_glass: 4,
  waterproofing: 3,
  hvac_cooling: 3,
  borewell_water: 2,
  lighting_decor: 2,
  security_automation: 2,
  solar_renewable: 1,
  landscaping_exterior: 1,
  architecture_design: 1,
  logistics_disposal: 1,
  foundation_earthwork: 3,
};

export const BUYER_PERSONA_WEIGHTS: Record<string, number> = {
  homeowner_renovation: 30,
  homeowner_new: 25,
  small_contractor: 15,
  architect_designer: 10,
  builder_developer: 8,
  commercial_small: 7,
  flipper: 5,
};
