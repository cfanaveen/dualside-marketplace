import Database from 'better-sqlite3';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { dbFilename, isDemoMode } from './services/demo-mode';

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    const dbPath = path.join(process.cwd(), dbFilename());
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initSchema();
    seedData();
    if (isDemoMode()) {
      // initialize the category_liquidity ledger from taxonomy on first boot
      initCategoryLiquidity();
    }
  }
  return db;
}

function initSchema(): void {
  const database = db;

  // -- Original DualSide marketplace tables (kept intact) --
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('buyer', 'seller')),
      avatar TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL,
      category TEXT NOT NULL,
      image_url TEXT,
      stock INTEGER DEFAULT 0,
      tags TEXT DEFAULT '[]',
      rating REAL DEFAULT 0,
      review_count INTEGER DEFAULT 0,
      ai_description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (seller_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      buyer_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      total_price REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','shipped','delivered','cancelled')),
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (buyer_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      buyer_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user','assistant')),
      content TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id) REFERENCES users(id)
    );
  `);

  // -- Construction-vertical tables (additive) --
  database.exec(`
    CREATE TABLE IF NOT EXISTS construction_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('vendor','buyer')),
      business_name TEXT,
      phone TEXT,
      city TEXT,
      state TEXT,
      locality TEXT,
      address TEXT,
      gst TEXT,
      service_radius_km INTEGER DEFAULT 25,
      categories TEXT DEFAULT '[]',
      buyer_persona TEXT,
      years_in_business INTEGER,
      vertical TEXT DEFAULT 'construction',
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_persona_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_cp_role ON construction_profiles(role);
    CREATE INDEX IF NOT EXISTS idx_cp_is_demo ON construction_profiles(is_demo);
    CREATE INDEX IF NOT EXISTS idx_cp_city ON construction_profiles(city);

    CREATE TABLE IF NOT EXISTS broadcasts (
      id TEXT PRIMARY KEY,
      buyer_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category_id TEXT NOT NULL,
      subcategory_id TEXT NOT NULL,
      quantity REAL,
      unit TEXT,
      city TEXT NOT NULL,
      locality TEXT,
      delivery_address TEXT,
      timeline TEXT,
      budget_cents INTEGER,
      brand_preferences TEXT,
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active','closed_won','closed_no_winner','cancelled','expired')),
      vertical TEXT DEFAULT 'construction',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT,
      closed_at TEXT,
      winning_quote_id TEXT,
      FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_b_status ON broadcasts(status);
    CREATE INDEX IF NOT EXISTS idx_b_category ON broadcasts(category_id);
    CREATE INDEX IF NOT EXISTS idx_b_city ON broadcasts(city);
    CREATE INDEX IF NOT EXISTS idx_b_is_demo ON broadcasts(is_demo);
    CREATE INDEX IF NOT EXISTS idx_b_created ON broadcasts(created_at);

    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      broadcast_id TEXT NOT NULL,
      vendor_id TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active','accepted','lost','withdrawn')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
      FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_q_broadcast ON quotes(broadcast_id);
    CREATE INDEX IF NOT EXISTS idx_q_vendor ON quotes(vendor_id);
    CREATE INDEX IF NOT EXISTS idx_q_is_demo ON quotes(is_demo);

    CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY,
      broadcast_id TEXT NOT NULL,
      winning_quote_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      vendor_id TEXT NOT NULL,
      deal_value_cents INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      closed_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
      FOREIGN KEY (winning_quote_id) REFERENCES quotes(id),
      FOREIGN KEY (buyer_id) REFERENCES users(id),
      FOREIGN KEY (vendor_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_d_is_demo ON deals(is_demo);
    CREATE INDEX IF NOT EXISTS idx_d_closed ON deals(closed_at);

    CREATE TABLE IF NOT EXISTS demo_metadata (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('vendor','buyer','broadcast','quote','deal')),
      entity_id TEXT NOT NULL,
      persona TEXT NOT NULL,
      generator_version TEXT DEFAULT '1.0.0',
      generated_at TEXT DEFAULT (datetime('now')),
      notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_dm_entity ON demo_metadata(entity_type, entity_id);

    CREATE TABLE IF NOT EXISTS real_user_alerts (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      alert_type TEXT NOT NULL,
      alert_data TEXT,
      notified INTEGER NOT NULL DEFAULT 0,
      notified_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rua_notified ON real_user_alerts(notified);
    CREATE INDEX IF NOT EXISTS idx_rua_type ON real_user_alerts(alert_type);
    CREATE INDEX IF NOT EXISTS idx_rua_created ON real_user_alerts(created_at);

    CREATE TABLE IF NOT EXISTS category_liquidity (
      category_id TEXT PRIMARY KEY,
      real_vendor_count INTEGER NOT NULL DEFAULT 0,
      real_buyer_count INTEGER NOT NULL DEFAULT 0,
      demo_broadcasts_enabled INTEGER NOT NULL DEFAULT 1,
      graduated_to_organic_at TEXT,
      last_recalculated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id TEXT PRIMARY KEY,
      admin_user_id TEXT,
      action TEXT NOT NULL,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function initCategoryLiquidity(): void {
  // Seed the liquidity ledger from taxonomy if empty.
  const row = db.prepare('SELECT COUNT(*) as c FROM category_liquidity').get() as { c: number };
  if (row.c > 0) return;

  let taxonomy: { categories: { id: string }[] };
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    taxonomy = require('../seed/taxonomy/categories.json');
  } catch {
    return;
  }
  const ins = db.prepare(
    'INSERT INTO category_liquidity (category_id, last_recalculated_at) VALUES (?, datetime(\'now\'))'
  );
  const tx = db.transaction((cats: { id: string }[]) => {
    for (const c of cats) ins.run(c.id);
  });
  tx(taxonomy.categories);
}

function seedData(): void {
  const database = db;
  const existing = database.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existing.count > 0) return;

  // Original DualSide seed data (preserved). New construction data is generated
  // explicitly via seed/generators/* — never auto-seeded on first boot.
  const sellers = [
    { id: uuidv4(), name: 'TechStore Pro', email: 'tech@store.com', role: 'seller', avatar: '🛍️' },
    { id: uuidv4(), name: 'Artisan Crafts', email: 'artisan@crafts.com', role: 'seller', avatar: '🎨' },
    { id: uuidv4(), name: 'Green Garden', email: 'green@garden.com', role: 'seller', avatar: '🌿' },
  ];
  const buyers = [
    { id: uuidv4(), name: 'Alice Johnson', email: 'alice@email.com', role: 'buyer', avatar: '👩' },
    { id: uuidv4(), name: 'Bob Smith', email: 'bob@email.com', role: 'buyer', avatar: '👨' },
  ];
  const insertUser = database.prepare(
    'INSERT INTO users (id, name, email, role, avatar) VALUES (?, ?, ?, ?, ?)'
  );
  for (const u of [...sellers, ...buyers]) {
    insertUser.run(u.id, u.name, u.email, u.role, u.avatar);
  }
  const products = [
    { id: uuidv4(), seller_id: sellers[0].id, title: 'Wireless Noise-Cancelling Headphones', description: 'Premium over-ear headphones with 30hr battery life, active noise cancellation, and crystal-clear audio.', price: 149.99, category: 'Electronics', image_url: '🎧', stock: 25, tags: '["wireless","audio","noise-cancelling"]', rating: 4.7, review_count: 142 },
    { id: uuidv4(), seller_id: sellers[1].id, title: 'Hand-Painted Ceramic Mug Set', description: 'Set of 4 unique hand-painted ceramic mugs.', price: 48.00, category: 'Home & Kitchen', image_url: '☕', stock: 12, tags: '["ceramic","handmade","kitchen"]', rating: 4.9, review_count: 67 },
    { id: uuidv4(), seller_id: sellers[2].id, title: 'Succulent Collection (5-Pack)', description: 'Assorted live succulents in 2" pots.', price: 24.99, category: 'Plants', image_url: '🌵', stock: 50, tags: '["plants","succulents"]', rating: 4.8, review_count: 176 },
  ];
  const insertProduct = database.prepare(`
    INSERT INTO products (id, seller_id, title, description, price, category, image_url, stock, tags, rating, review_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of products) {
    insertProduct.run(p.id, p.seller_id, p.title, p.description, p.price, p.category, p.image_url, p.stock, p.tags, p.rating, p.review_count);
  }
  console.log('✅ Database initialized');
}

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------
export interface User {
  id: string;
  name: string;
  email: string;
  role: 'buyer' | 'seller';
  avatar: string | null;
  created_at: string;
}

export interface ConstructionProfile {
  id: string;
  user_id: string;
  role: 'vendor' | 'buyer';
  business_name: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  locality: string | null;
  address: string | null;
  gst: string | null;
  service_radius_km: number;
  categories: string;          // JSON string of subcategory_ids
  buyer_persona: string | null;
  years_in_business: number | null;
  vertical: string;
  is_demo: number;
  demo_persona_id: string | null;
  created_at: string;
}

export interface Broadcast {
  id: string;
  buyer_id: string;
  title: string;
  description: string;
  category_id: string;
  subcategory_id: string;
  quantity: number | null;
  unit: string | null;
  city: string;
  locality: string | null;
  delivery_address: string | null;
  timeline: string | null;
  budget_cents: number | null;
  brand_preferences: string | null;
  status: 'active' | 'closed_won' | 'closed_no_winner' | 'cancelled' | 'expired';
  vertical: string;
  is_demo: number;
  created_at: string;
  expires_at: string | null;
  closed_at: string | null;
  winning_quote_id: string | null;
}

export interface Quote {
  id: string;
  broadcast_id: string;
  vendor_id: string;
  price_cents: number;
  message: string | null;
  status: 'active' | 'accepted' | 'lost' | 'withdrawn';
  is_demo: number;
  created_at: string;
}

export interface Deal {
  id: string;
  broadcast_id: string;
  winning_quote_id: string;
  buyer_id: string;
  vendor_id: string;
  deal_value_cents: number;
  is_demo: number;
  closed_at: string;
}

export interface RealUserAlert {
  id: string;
  user_id: string | null;
  alert_type: string;
  alert_data: string | null;
  notified: number;
  notified_at: string | null;
  created_at: string;
}

// Original types kept for compatibility
export interface Product {
  id: string; seller_id: string; title: string; description: string;
  price: number; category: string; image_url: string; stock: number;
  tags: string; rating: number; review_count: number;
  ai_description?: string; created_at: string;
}
export interface Order {
  id: string; buyer_id: string; product_id: string; quantity: number;
  total_price: number; status: string; created_at: string;
}
export interface Review {
  id: string; product_id: string; buyer_id: string;
  rating: number; comment: string; created_at: string;
}
