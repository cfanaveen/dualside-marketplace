/**
 * Shared helpers for the demo generators.
 *
 * Important conventions:
 *   - Every email uses the @demo.bidconnect.local domain.
 *   - Every phone is +91-DEMO-NNNN-NNNN (literal "DEMO" segment).
 *   - Every GST starts with the literal prefix "DEMO-" so they can never be
 *     mistaken for real GSTINs.
 *   - Random values are seeded by Math.random by default; to make a run
 *     reproducible, set BIDCONNECT_SEED_RNG to a numeric string.
 *
 * Refuses to run outside demo mode (see requireDemoMode).
 */

import { SEED_CONFIG } from '../config';

export interface CategoryDef {
  id: string;
  name: string;
  subcategories: SubcategoryDef[];
}
export interface SubcategoryDef {
  id: string;
  name: string;
  unit: string;
  typical_price_range_inr: [number, number];
  service_or_product: 'service' | 'product' | 'both';
  aliases: string[];
}
export interface CityDef {
  id: string;
  name: string;
  state: string;
  state_code: string;
  vendor_weight: number;
  buyer_weight: number;
  key_localities: string[];
}

let _rng: () => number = Math.random;
const seed = process.env.BIDCONNECT_SEED_RNG;
if (seed && /^\d+$/.test(seed)) {
  // Mulberry32 — deterministic, tiny.
  let s = parseInt(seed, 10) >>> 0;
  _rng = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = () => _rng();
export const randInt = (lo: number, hi: number) => Math.floor(lo + rand() * (hi - lo + 1));
export const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
export function weightedPick<T>(items: T[], weight: (it: T) => number): T {
  const total = items.reduce((s, it) => s + weight(it), 0);
  let r = rand() * total;
  for (const it of items) {
    r -= weight(it);
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

const FIRST_NAMES = ['Sharma','Gupta','Singh','Aggarwal','Verma','Jain','Khanna','Malhotra','Yadav','Bansal','Goel','Mittal','Chadha','Kapoor','Sethi','Ahuja','Chopra','Bhardwaj','Sinha','Rastogi','Saxena','Tyagi','Bhatia','Arora'];
const SUFFIXES_VENDOR = ['Hardware','Materials','Traders','Suppliers','Enterprises','Mart','House','Store','& Co.','Industries'];
const PREFIXES_VENDOR = ['Shree','New Delhi','Capital','Northern','Royal','Modern','Star','Aarav','Krish','Aadhya','Vivaan'];

export function makeBusinessName(): string {
  const style = randInt(0, 3);
  switch (style) {
    case 0: return `${pick(FIRST_NAMES)} ${pick(SUFFIXES_VENDOR)}`;
    case 1: return `${pick(PREFIXES_VENDOR)} ${pick(['Tiles','Cement','Plywood','Hardware','Sanitary','Paints','Marbles','Lighting','Interiors'])}`;
    case 2: return `${pick(['Karol Bagh','Rohini','Sector 14','DLF','Sushant','Pitampura'])} ${pick(['Sanitary Mart','Hardware','Paints','Plywood','Cement Depot'])}`;
    default: return `${pick(PREFIXES_VENDOR)} ${pick(SUFFIXES_VENDOR)}`;
  }
}

export function makePersonName(): string {
  const FIRST = ['Aarav','Vivaan','Aadhya','Diya','Arjun','Ishaan','Saanvi','Riya','Rahul','Priya','Vikram','Neha','Anjali','Rohan','Aditya','Sneha','Karan','Nidhi','Pooja','Manav'];
  return `${pick(FIRST)} ${pick(FIRST_NAMES)}`;
}

export function demoEmail(business: string, n: number): string {
  const slug = business.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${slug}-${n}@${SEED_CONFIG.DEMO_EMAIL_DOMAIN}`;
}

export function demoPhone(): string {
  // +91-DEMO-NNNN-NNNN — non-real-looking, scannable.
  const a = String(randInt(1000, 9999));
  const b = String(randInt(1000, 9999));
  return `${SEED_CONFIG.DEMO_PHONE_PREFIX}${a}-${b}`;
}

export function demoGst(stateCode: string, idx: number): string {
  // Format: DEMO-{stateCode}-VENDOR-{idx} — clearly not a real GSTIN, easy to filter.
  return `${SEED_CONFIG.DEMO_GST_PREFIX}${stateCode}-VENDOR-${String(idx).padStart(6, '0')}`;
}

export function makeAddress(locality: string, city: string): string {
  const shop = randInt(1, 250);
  const market = pick(['Main Market','Sector Bazaar','Industrial Area','Mall Road','Old Market','Trade Centre']);
  return `Shop No. ${shop}, ${market}, ${locality}, ${city}`;
}
