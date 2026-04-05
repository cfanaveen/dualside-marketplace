import Database from 'better-sqlite3';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

const DB_PATH = path.join(process.cwd(), 'marketplace.db');

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    initSchema();
    seedData();
  }
  return db;
}

function initSchema(): void {
  const database = db;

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
}

function seedData(): void {
  const database = db;
  const existing = database.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existing.count > 0) return;

  // Seed sellers
  const sellers = [
    { id: uuidv4(), name: 'TechStore Pro', email: 'tech@store.com', role: 'seller', avatar: '🛍️' },
    { id: uuidv4(), name: 'Artisan Crafts', email: 'artisan@crafts.com', role: 'seller', avatar: '🎨' },
    { id: uuidv4(), name: 'Green Garden', email: 'green@garden.com', role: 'seller', avatar: '🌿' },
  ];

  // Seed buyers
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

  // Seed products
  const products = [
    {
      id: uuidv4(), seller_id: sellers[0].id, title: 'Wireless Noise-Cancelling Headphones',
      description: 'Premium over-ear headphones with 30hr battery life, active noise cancellation, and crystal-clear audio.',
      price: 149.99, category: 'Electronics', image_url: '🎧', stock: 25,
      tags: '["wireless","audio","noise-cancelling"]', rating: 4.7, review_count: 142
    },
    {
      id: uuidv4(), seller_id: sellers[0].id, title: 'Smart Watch Series X',
      description: 'Advanced smartwatch with health monitoring, GPS, and 7-day battery. Water resistant to 50m.',
      price: 299.99, category: 'Electronics', image_url: '⌚', stock: 18,
      tags: '["smartwatch","fitness","gps"]', rating: 4.5, review_count: 89
    },
    {
      id: uuidv4(), seller_id: sellers[0].id, title: 'Mechanical Keyboard RGB',
      description: 'Compact TKL mechanical keyboard with Cherry MX switches, per-key RGB, and aluminum frame.',
      price: 89.99, category: 'Electronics', image_url: '⌨️', stock: 40,
      tags: '["keyboard","mechanical","gaming"]', rating: 4.8, review_count: 215
    },
    {
      id: uuidv4(), seller_id: sellers[1].id, title: 'Hand-Painted Ceramic Mug Set',
      description: 'Set of 4 unique hand-painted ceramic mugs. Each piece is one-of-a-kind, dishwasher safe.',
      price: 48.00, category: 'Home & Kitchen', image_url: '☕', stock: 12,
      tags: '["ceramic","handmade","kitchen"]', rating: 4.9, review_count: 67
    },
    {
      id: uuidv4(), seller_id: sellers[1].id, title: 'Macramé Wall Hanging',
      description: 'Large bohemian macramé wall art, handcrafted from natural cotton rope. 24" x 36".',
      price: 65.00, category: 'Home Decor', image_url: '🪢', stock: 8,
      tags: '["macrame","boho","handmade","decor"]', rating: 4.6, review_count: 33
    },
    {
      id: uuidv4(), seller_id: sellers[1].id, title: 'Leather Journal Notebook',
      description: 'Handbound genuine leather journal with 200 pages of acid-free paper. Perfect for writing, sketching.',
      price: 34.99, category: 'Stationery', image_url: '📔', stock: 30,
      tags: '["leather","journal","handmade","writing"]', rating: 4.7, review_count: 98
    },
    {
      id: uuidv4(), seller_id: sellers[2].id, title: 'Succulent Collection (5-Pack)',
      description: 'Assorted live succulents in 2" pots. Low maintenance, perfect for home or office. Includes care guide.',
      price: 24.99, category: 'Plants', image_url: '🌵', stock: 50,
      tags: '["plants","succulents","indoor","low-maintenance"]', rating: 4.8, review_count: 176
    },
    {
      id: uuidv4(), seller_id: sellers[2].id, title: 'Organic Herb Garden Kit',
      description: 'Grow your own herbs! Kit includes basil, mint, cilantro, and parsley seeds with biodegradable pots.',
      price: 29.99, category: 'Garden', image_url: '🌱', stock: 35,
      tags: '["garden","herbs","organic","diy"]', rating: 4.6, review_count: 124
    },
    {
      id: uuidv4(), seller_id: sellers[2].id, title: 'Premium Bonsai Starter Kit',
      description: 'Everything you need to grow a bonsai from seed: seeds, soil, pots, tools, and illustrated guide.',
      price: 44.99, category: 'Garden', image_url: '🎋', stock: 20,
      tags: '["bonsai","zen","gardening","gift"]', rating: 4.7, review_count: 55
    },
  ];

  const insertProduct = database.prepare(`
    INSERT INTO products (id, seller_id, title, description, price, category, image_url, stock, tags, rating, review_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of products) {
    insertProduct.run(p.id, p.seller_id, p.title, p.description, p.price, p.category,
      p.image_url, p.stock, p.tags, p.rating, p.review_count);
  }

  // Seed some reviews
  const insertReview = database.prepare(
    'INSERT INTO reviews (id, product_id, buyer_id, rating, comment) VALUES (?, ?, ?, ?, ?)'
  );
  insertReview.run(uuidv4(), products[0].id, buyers[0].id, 5, 'Amazing sound quality! The noise cancellation is top notch.');
  insertReview.run(uuidv4(), products[0].id, buyers[1].id, 4, 'Great headphones, comfortable for long sessions.');
  insertReview.run(uuidv4(), products[3].id, buyers[0].id, 5, 'Beautiful mugs, each one is truly unique. A great gift!');
  insertReview.run(uuidv4(), products[6].id, buyers[1].id, 5, 'All arrived healthy and well-packed. Already thriving!');

  console.log('✅ Database seeded with sample data');
}

// Types
export interface User {
  id: string;
  name: string;
  email: string;
  role: 'buyer' | 'seller';
  avatar: string;
  created_at: string;
}

export interface Product {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  stock: number;
  tags: string;
  rating: number;
  review_count: number;
  ai_description?: string;
  created_at: string;
}

export interface Order {
  id: string;
  buyer_id: string;
  product_id: string;
  quantity: number;
  total_price: number;
  status: string;
  created_at: string;
}

export interface Review {
  id: string;
  product_id: string;
  buyer_id: string;
  rating: number;
  comment: string;
  created_at: string;
}
