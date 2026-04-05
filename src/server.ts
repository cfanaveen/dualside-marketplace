import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { getDb } from './db';
import buyerRoutes from './routes/buyer';
import sellerRoutes from './routes/seller';

const app = express();
const PORT = process.env.PORT ?? 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(process.cwd(), 'public')));

// Initialize DB on startup
getDb();

// API Routes
app.use('/api/buyer', buyerRoutes);
app.use('/api/seller', sellerRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve frontend for all non-API routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'Not found' });
  }
  return res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🚀 DualSide Marketplace running at http://localhost:${PORT}`);
  console.log(`   🛍️  Buyer portal: http://localhost:${PORT}/buyer.html`);
  console.log(`   🏪  Seller portal: http://localhost:${PORT}/seller.html`);
});

export default app;
