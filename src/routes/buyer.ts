import { Router, Request, Response } from 'express';
import { getDb, Product } from '../db';
import { getRecommendations, answerProductQuestion, summarizeReviews, streamShoppingAssistant } from '../services/claude';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

// GET /api/buyer/products — list all products with optional search & category filter
router.get('/products', (req: Request, res: Response) => {
  const db = getDb();
  const { search, category, sort = 'rating' } = req.query as Record<string, string>;

  let query = `
    SELECT p.*, u.name as seller_name, u.avatar as seller_avatar
    FROM products p
    JOIN users u ON p.seller_id = u.id
    WHERE p.stock > 0
  `;
  const params: string[] = [];

  if (search) {
    query += ` AND (p.title LIKE ? OR p.description LIKE ? OR p.tags LIKE ?)`;
    const s = `%${search}%`;
    params.push(s, s, s);
  }
  if (category && category !== 'all') {
    query += ` AND p.category = ?`;
    params.push(category);
  }

  const sortMap: Record<string, string> = {
    rating: 'p.rating DESC',
    price_asc: 'p.price ASC',
    price_desc: 'p.price DESC',
    newest: 'p.created_at DESC',
  };
  query += ` ORDER BY ${sortMap[sort] ?? 'p.rating DESC'}`;

  const products = db.prepare(query).all(...params);
  res.json(products);
});

// GET /api/buyer/products/categories — list unique categories
router.get('/products/categories', (_req: Request, res: Response) => {
  const db = getDb();
  const cats = db.prepare('SELECT DISTINCT category FROM products WHERE stock > 0 ORDER BY category').all();
  res.json(cats.map((c: unknown) => (c as Record<string, string>).category));
});

// GET /api/buyer/products/:id — get single product with reviews
router.get('/products/:id', (req: Request, res: Response) => {
  const db = getDb();
  const product = db.prepare(`
    SELECT p.*, u.name as seller_name, u.avatar as seller_avatar
    FROM products p
    JOIN users u ON p.seller_id = u.id
    WHERE p.id = ?
  `).get(req.params.id);

  if (!product) return res.status(404).json({ error: 'Product not found' });

  const reviews = db.prepare(`
    SELECT r.*, u.name as buyer_name, u.avatar as buyer_avatar
    FROM reviews r
    JOIN users u ON r.buyer_id = u.id
    WHERE r.product_id = ?
    ORDER BY r.created_at DESC
  `).all(req.params.id);

  return res.json({ product, reviews });
});

// POST /api/buyer/orders — place an order
router.post('/orders', (req: Request, res: Response) => {
  const { buyer_id, product_id, quantity = 1 } = req.body;
  if (!buyer_id || !product_id) return res.status(400).json({ error: 'buyer_id and product_id required' });

  const db = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(product_id) as Product | undefined;
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (product.stock < quantity) return res.status(400).json({ error: 'Insufficient stock' });

  const order = {
    id: uuidv4(),
    buyer_id,
    product_id,
    quantity,
    total_price: product.price * quantity,
    status: 'confirmed',
  };

  db.prepare(`INSERT INTO orders (id, buyer_id, product_id, quantity, total_price, status) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(order.id, order.buyer_id, order.product_id, order.quantity, order.total_price, order.status);

  db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, product_id);

  return res.json({ success: true, order });
});

// GET /api/buyer/orders/:buyer_id — get orders for a buyer
router.get('/orders/:buyer_id', (req: Request, res: Response) => {
  const db = getDb();
  const orders = db.prepare(`
    SELECT o.*, p.title, p.image_url, p.price, u.name as seller_name
    FROM orders o
    JOIN products p ON o.product_id = p.id
    JOIN users u ON p.seller_id = u.id
    WHERE o.buyer_id = ?
    ORDER BY o.created_at DESC
  `).all(req.params.buyer_id);
  res.json(orders);
});

// POST /api/buyer/reviews — add a review
router.post('/reviews', (req: Request, res: Response) => {
  const { product_id, buyer_id, rating, comment } = req.body;
  if (!product_id || !buyer_id || !rating) return res.status(400).json({ error: 'Missing required fields' });

  const db = getDb();
  const id = uuidv4();
  db.prepare('INSERT INTO reviews (id, product_id, buyer_id, rating, comment) VALUES (?, ?, ?, ?, ?)')
    .run(id, product_id, buyer_id, rating, comment ?? '');

  // Update product rating
  const stats = db.prepare('SELECT AVG(rating) as avg, COUNT(*) as cnt FROM reviews WHERE product_id = ?').get(product_id) as { avg: number; cnt: number };
  db.prepare('UPDATE products SET rating = ?, review_count = ? WHERE id = ?')
    .run(Math.round(stats.avg * 10) / 10, stats.cnt, product_id);

  return res.json({ success: true, id });
});

// POST /api/buyer/ai/recommendations — AI-powered product recommendations
router.post('/ai/recommendations', async (req: Request, res: Response) => {
  const { preferences, budget, buyer_id } = req.body;
  if (!preferences) return res.status(400).json({ error: 'preferences required' });

  const db = getDb();
  const products = db.prepare('SELECT id, title, category, price, description, rating FROM products WHERE stock > 0').all() as
    Array<{ id: string; title: string; category: string; price: number; description: string; rating: number }>;

  try {
    const result = await getRecommendations({ preferences, budget, availableProducts: products });

    // Fetch full product details for recommended IDs
    const recommended = result.product_ids
      .map(id => db.prepare('SELECT p.*, u.name as seller_name FROM products p JOIN users u ON p.seller_id = u.id WHERE p.id = ?').get(id))
      .filter(Boolean);

    return res.json({ products: recommended, reasoning: result.reasoning });
  } catch (err) {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/buyer/ai/question — Ask AI about a product
router.post('/ai/question', async (req: Request, res: Response) => {
  const { product_id, question } = req.body;
  if (!product_id || !question) return res.status(400).json({ error: 'product_id and question required' });

  const db = getDb();
  const product = db.prepare('SELECT title, description FROM products WHERE id = ?').get(product_id) as
    { title: string; description: string } | undefined;
  if (!product) return res.status(404).json({ error: 'Product not found' });

  try {
    const answer = await answerProductQuestion({
      productTitle: product.title,
      productDescription: product.description,
      question,
    });
    return res.json({ answer });
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/buyer/ai/review-summary — AI summary of product reviews
router.post('/ai/review-summary', async (req: Request, res: Response) => {
  const { product_id } = req.body;
  if (!product_id) return res.status(400).json({ error: 'product_id required' });

  const db = getDb();
  const product = db.prepare('SELECT title FROM products WHERE id = ?').get(product_id) as { title: string } | undefined;
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const reviews = db.prepare('SELECT rating, comment FROM reviews WHERE product_id = ?').all(product_id) as
    Array<{ rating: number; comment: string }>;

  try {
    const summary = await summarizeReviews({ productTitle: product.title, reviews });
    return res.json(summary);
  } catch {
    return res.status(500).json({ error: 'AI service unavailable' });
  }
});

// POST /api/buyer/ai/chat — streaming shopping assistant chat
router.post('/ai/chat', async (req: Request, res: Response) => {
  const { messages } = req.body;
  if (!messages?.length) return res.status(400).json({ error: 'messages required' });

  const db = getDb();
  const products = db.prepare('SELECT id, title, category, price, description, rating FROM products WHERE stock > 0').all() as
    Array<{ id: string; title: string; category: string; price: number; description: string; rating: number }>;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    for await (const chunk of streamShoppingAssistant({ messages, products })) {
      res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: 'AI service error' })}\n\n`);
  }
  res.end();
});

// GET /api/buyer/users — list all buyers (for demo login)
router.get('/users', (_req: Request, res: Response) => {
  const db = getDb();
  const buyers = db.prepare("SELECT id, name, email, avatar FROM users WHERE role = 'buyer'").all();
  res.json(buyers);
});

export default router;
