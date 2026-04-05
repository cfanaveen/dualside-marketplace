import { Router, Request, Response } from 'express';
import { getDb } from '../db';
import {
  generateProductDescription,
  suggestPricing,
  generateTags,
  generateSellerInsights,
} from '../services/claude';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

// GET /api/seller/users — list all sellers (for demo login)
router.get('/users', (_req: Request, res: Response) => {
  const db = getDb();
  const sellers = db.prepare("SELECT id, name, email, avatar FROM users WHERE role = 'seller'").all();
  res.json(sellers);
});

// GET /api/seller/:seller_id/products — get seller's listings
router.get('/:seller_id/products', (req: Request, res: Response) => {
  const db = getDb();
  const products = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM orders o WHERE o.product_id = p.id) as order_count,
      (SELECT COALESCE(SUM(o.total_price), 0) FROM orders o WHERE o.product_id = p.id) as revenue
    FROM products p
    WHERE p.seller_id = ?
    ORDER BY p.created_at DESC
  `).all(req.params.seller_id);
  res.json(products);
});

// GET /api/seller/:seller_id/dashboard — seller dashboard stats
router.get('/:seller_id/dashboard', (req: Request, res: Response) => {
  const db = getDb();
  const sellerId = req.params.seller_id;

  const seller = db.prepare('SELECT * FROM users WHERE id = ? AND role = ?').get(sellerId, 'seller');
  if (!seller) return res.status(404).json({ error: 'Seller not found' });

  const stats = db.prepare(`
    SELECT
      COUNT(DISTINCT p.id) as total_products,
      COALESCE(SUM(o.total_price), 0) as total_revenue,
      COUNT(o.id) as total_orders,
      COALESCE(AVG(p.rating), 0) as avg_rating
    FROM products p
    LEFT JOIN orders o ON p.id = o.product_id
    WHERE p.seller_id = ?
  `).get(sellerId) as {
    total_products: number;
    total_revenue: number;
    total_orders: number;
    avg_rating: number;
  };

  const recentOrders = db.prepare(`
    SELECT o.*, p.title as product_title, p.image_url, u.name as buyer_name
    FROM orders o
    JOIN products p ON o.product_id = p.id
    JOIN users u ON o.buyer_id = u.id
    WHERE p.seller_id = ?
    ORDER BY o.created_at DESC
    LIMIT 10
  `).all(sellerId);

  const lowStock = db.prepare(`
    SELECT id, title, stock, price FROM products WHERE seller_id = ? AND stock < 10 ORDER BY stock ASC
  `).all(sellerId);

  return res.json({ seller, stats, recentOrders, lowStock });
});

// POST /api/seller/products — create a new product listing
router.post('/products', (req: Request, res: Response) => {
  const { seller_id, title, description, price, category, image_url, stock, tags } = req.body;
  if (!seller_id || !title || !description || !price || !category) {
    return res.status(400).json({ error: 'Missing required fields: seller_id, title, description, price, category' });
  }

  const db = getDb();
  const id = uuidv4();
  db.prepare(`
    INSERT INTO products (id, seller_id, title, description, price, category, image_url, stock, tags)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, seller_id, title, description, price, category, image_url ?? '📦', stock ?? 1, JSON.stringify(tags ?? []));

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  return res.json({ success: true, product });
});

// PUT /api/seller/products/:id — update a product
router.put('/products/:id', (req: Request, res: Response) => {
  const { title, description, price, stock, category, image_url } = req.body;
  const db = getDb();
  db.prepare(`
    UPDATE products SET title = COALESCE(?, title), description = COALESCE(?, description),
    price = COALESCE(?, price), stock = COALESCE(?, stock),
    category = COALESCE(?, category), image_url = COALESCE(?, image_url)
    WHERE id = ?
  `).run(title, description, price, stock, category, image_url, req.params.id);

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  res.json({ success: true, product });
});

// DELETE /api/seller/products/:id — remove a product
router.delete('/products/:id', (req: Request, res: Response) => {
  const db = getDb();
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ─── AI Tools for Sellers ──────────────────────────────────────────────────────

// POST /api/seller/ai/description — generate product description
router.post('/ai/description', async (req: Request, res: Response) => {
  const { title, category, keyFeatures, targetAudience } = req.body;
  if (!title || !category || !keyFeatures) {
    return res.status(400).json({ error: 'title, category, and keyFeatures required' });
  }

  try {
    const description = await generateProductDescription({ title, category, keyFeatures, targetAudience });
    return res.json({ description });
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/seller/ai/pricing — suggest optimal pricing
router.post('/ai/pricing', async (req: Request, res: Response) => {
  const { title, category, description, costPrice, competitorPrices } = req.body;
  if (!title || !category || !description) {
    return res.status(400).json({ error: 'title, category, and description required' });
  }

  try {
    const pricing = await suggestPricing({ title, category, description, costPrice, competitorPrices });
    return res.json(pricing);
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/seller/ai/tags — generate product tags
router.post('/ai/tags', async (req: Request, res: Response) => {
  const { title, description, category } = req.body;
  if (!title || !description || !category) {
    return res.status(400).json({ error: 'title, description, and category required' });
  }

  try {
    const tags = await generateTags({ title, description, category });
    return res.json({ tags });
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/seller/ai/insights — generate seller performance insights
router.post('/ai/insights', async (req: Request, res: Response) => {
  const { seller_id } = req.body;
  if (!seller_id) return res.status(400).json({ error: 'seller_id required' });

  const db = getDb();
  const seller = db.prepare('SELECT name FROM users WHERE id = ?').get(seller_id) as { name: string } | undefined;
  if (!seller) return res.status(404).json({ error: 'Seller not found' });

  const products = db.prepare(`
    SELECT title, price, stock, rating, review_count, category FROM products WHERE seller_id = ?
  `).all(seller_id) as Array<{ title: string; price: number; stock: number; rating: number; review_count: number; category: string }>;

  const orderStats = db.prepare(`
    SELECT COUNT(o.id) as cnt, COALESCE(SUM(o.total_price), 0) as rev
    FROM orders o
    JOIN products p ON o.product_id = p.id
    WHERE p.seller_id = ?
  `).get(seller_id) as { cnt: number; rev: number };

  try {
    const insights = await generateSellerInsights({
      sellerName: seller.name,
      products,
      recentOrders: orderStats.cnt,
      totalRevenue: orderStats.rev,
    });
    return res.json({ insights });
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

export default router;
