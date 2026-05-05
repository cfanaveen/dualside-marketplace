#!/usr/bin/env node
/**
 * Demo buyer generator. See generate_demo_vendors.ts for shape.
 *
 *   npx ts-node seed/generators/generate_demo_buyers.ts --dry-run
 *   npx ts-node seed/generators/generate_demo_buyers.ts --count 100
 */

import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';
import { SEED_CONFIG, BUYER_PERSONA_WEIGHTS } from '../config';
import {
  randInt, pick, weightedPick,
  makePersonName, demoEmail, demoPhone,
  type CityDef,
} from './_lib';

requireDemoMode('generate_demo_buyers');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const citiesFile = require(path.join(__dirname, '..', 'taxonomy', 'cities.json'));

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const countArg = args.indexOf('--count');
const COUNT = isDryRun ? 10 :
  countArg >= 0 ? parseInt(args[countArg + 1], 10) : SEED_CONFIG.DEFAULT_DEMO_BUYER_COUNT;

if (!Number.isFinite(COUNT) || COUNT <= 0) {
  console.error('invalid --count');
  process.exit(1);
}
const cities: CityDef[] = citiesFile.cities;

const PERSONAS = Object.keys(BUYER_PERSONA_WEIGHTS);

interface BuyerRow {
  user_id: string;
  profile_id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  locality: string;
  buyer_persona: string;
}

function generateOne(idx: number): BuyerRow {
  const city = weightedPick(cities, (c) => c.buyer_weight);
  const persona = weightedPick(PERSONAS, (p) => BUYER_PERSONA_WEIGHTS[p]);
  const name = makePersonName();
  return {
    user_id: uuidv4(),
    profile_id: uuidv4(),
    name,
    email: demoEmail(name, idx),
    phone: demoPhone(),
    city: city.id,
    state: city.state,
    locality: pick(city.key_localities),
    buyer_persona: persona,
  };
}

if (isDryRun) {
  const samples = Array.from({ length: 10 }, (_, i) => generateOne(i + 1));
  console.log(JSON.stringify(samples, null, 2));
  process.exit(0);
}

const db = getDb();
const insertUser = db.prepare(
  `INSERT INTO users (id, name, email, role, avatar) VALUES (?, ?, ?, 'buyer', ?)`
);
const insertProfile = db.prepare(
  `INSERT INTO construction_profiles
   (id, user_id, role, phone, city, state, locality, buyer_persona,
    vertical, is_demo, demo_persona_id)
   VALUES (?, ?, 'buyer', ?, ?, ?, ?, ?, 'construction', 1, ?)`
);
const insertMeta = db.prepare(
  `INSERT INTO demo_metadata (id, entity_type, entity_id, persona, generator_version)
   VALUES (?, 'buyer', ?, ?, ?)`
);

const BATCH = 500;
let created = 0;
const startedAt = Date.now();

for (let batchStart = 0; batchStart < COUNT; batchStart += BATCH) {
  const size = Math.min(BATCH, COUNT - batchStart);
  const tx = db.transaction(() => {
    for (let i = 0; i < size; i++) {
      const idx = batchStart + i + 1;
      const b = generateOne(idx);
      const personaId = uuidv4();
      insertUser.run(b.user_id, b.name, b.email, '🏠');
      insertProfile.run(
        b.profile_id, b.user_id, b.phone, b.city, b.state, b.locality,
        b.buyer_persona, personaId
      );
      insertMeta.run(uuidv4(), b.user_id, JSON.stringify(b), SEED_CONFIG.GENERATOR_VERSION);
      created++;
    }
  });
  tx();
  console.log(`[${created}/${COUNT}] buyers created`);
}

const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`\n✅ ${created} demo buyers generated in ${elapsed}s`);
