#!/usr/bin/env node
/**
 * Demo vendor generator.
 *
 *   npx ts-node seed/generators/generate_demo_vendors.ts --dry-run
 *   npx ts-node seed/generators/generate_demo_vendors.ts --count 100
 *   npx ts-node seed/generators/generate_demo_vendors.ts --cleanup    # alias for cleanup.ts --execute (vendors only)
 *
 * Refuses to run unless BIDCONNECT_MODE=demo.
 */

import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';
import { SEED_CONFIG, VENDOR_CATEGORY_WEIGHTS } from '../config';
import {
  rand, randInt, pick, weightedPick,
  makeBusinessName, makePersonName,
  demoEmail, demoPhone, demoGst, makeAddress,
  type CategoryDef, type CityDef,
} from './_lib';

requireDemoMode('generate_demo_vendors');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const taxonomy = require(path.join(__dirname, '..', 'taxonomy', 'categories.json'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const citiesFile = require(path.join(__dirname, '..', 'taxonomy', 'cities.json'));

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const countArg = args.indexOf('--count');
const COUNT = isDryRun ? 10 :
  countArg >= 0 ? parseInt(args[countArg + 1], 10) : SEED_CONFIG.DEFAULT_DEMO_VENDOR_COUNT;

if (!Number.isFinite(COUNT) || COUNT <= 0) {
  console.error('invalid --count');
  process.exit(1);
}

const categories: CategoryDef[] = taxonomy.categories;
const cities: CityDef[] = citiesFile.cities;

interface VendorRow {
  user_id: string;
  profile_id: string;
  name: string;
  email: string;
  business_name: string;
  phone: string;
  gst: string;
  city: string;
  state: string;
  state_code: string;
  locality: string;
  address: string;
  service_radius_km: number;
  categories: string[];
  years_in_business: number;
}

function generateOne(idx: number): VendorRow {
  const city = weightedPick(cities, (c) => c.vendor_weight);
  const cat = weightedPick(categories, (c) => VENDOR_CATEGORY_WEIGHTS[c.id] ?? 1);
  const numSubcats = randInt(1, Math.min(4, cat.subcategories.length));
  const chosenSubcats = [...cat.subcategories]
    .sort(() => rand() - 0.5)
    .slice(0, numSubcats)
    .map((s) => s.id);
  const business = makeBusinessName();
  return {
    user_id: uuidv4(),
    profile_id: uuidv4(),
    name: makePersonName(),
    business_name: business,
    email: demoEmail(business, idx),
    phone: demoPhone(),
    gst: demoGst(city.state_code, idx),
    city: city.id,
    state: city.state,
    state_code: city.state_code,
    locality: pick(city.key_localities),
    address: makeAddress(pick(city.key_localities), city.name),
    service_radius_km: randInt(5, 50),
    categories: chosenSubcats,
    years_in_business: randInt(1, 35),
  };
}

if (isDryRun) {
  const samples = Array.from({ length: 10 }, (_, i) => generateOne(i + 1));
  console.log(JSON.stringify(samples, null, 2));
  process.exit(0);
}

const db = getDb();
const insertUser = db.prepare(
  `INSERT INTO users (id, name, email, role, avatar) VALUES (?, ?, ?, 'seller', ?)`
);
const insertProfile = db.prepare(
  `INSERT INTO construction_profiles
   (id, user_id, role, business_name, phone, city, state, locality, address,
    gst, service_radius_km, categories, years_in_business, vertical, is_demo, demo_persona_id)
   VALUES (?, ?, 'vendor', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'construction', 1, ?)`
);
const insertMeta = db.prepare(
  `INSERT INTO demo_metadata (id, entity_type, entity_id, persona, generator_version)
   VALUES (?, 'vendor', ?, ?, ?)`
);

const BATCH = 500;
let created = 0;
const startedAt = Date.now();

for (let batchStart = 0; batchStart < COUNT; batchStart += BATCH) {
  const batchSize = Math.min(BATCH, COUNT - batchStart);
  const tx = db.transaction(() => {
    for (let i = 0; i < batchSize; i++) {
      const idx = batchStart + i + 1;
      const v = generateOne(idx);
      const personaId = uuidv4();
      insertUser.run(v.user_id, v.name, v.email, '🧱');
      insertProfile.run(
        v.profile_id, v.user_id,
        v.business_name, v.phone, v.city, v.state, v.locality, v.address,
        v.gst, v.service_radius_km, JSON.stringify(v.categories),
        v.years_in_business, personaId
      );
      insertMeta.run(uuidv4(), v.user_id, JSON.stringify(v), SEED_CONFIG.GENERATOR_VERSION);
      created++;
    }
  });
  tx();
  console.log(`[${created}/${COUNT}] vendors created`);
}

const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`\n✅ ${created} demo vendors generated in ${elapsed}s`);
console.log(`   Email domain: @${SEED_CONFIG.DEMO_EMAIL_DOMAIN}`);
console.log(`   Phone prefix: ${SEED_CONFIG.DEMO_PHONE_PREFIX}`);
console.log(`   GST prefix:   ${SEED_CONFIG.DEMO_GST_PREFIX}`);
