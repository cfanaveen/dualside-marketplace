import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { getDb } from './db';
import buyerRoutes from './routes/buyer';
import sellerRoutes from './routes/seller';
import profilesRoutes from './routes/profiles';
import broadcastsRoutes from './routes/broadcasts';
import quotesRoutes from './routes/quotes';
import adminRoutes from './routes/admin';
import activityRoutes from './routes/activity';
import { getMode, isDemoMode, demoBannerHtml } from './services/demo-mode';

const app = express();
const PORT = process.env.PORT ?? 3000;

app.use(cors());
app.use(express.json({ limit: '256kb' }));

// Initialize DB on startup
getDb();

// ----------------------------------------------------------------------------
// API
// ----------------------------------------------------------------------------
app.use('/api/buyer', buyerRoutes);
app.use('/api/seller', sellerRoutes);

// Construction-vertical APIs
app.use('/api/profiles', profilesRoutes);
app.use('/api/broadcasts', broadcastsRoutes);
app.use('/api/quotes', quotesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/activity', activityRoutes);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    mode: getMode(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/mode', (_req, res) => {
  res.json({ mode: getMode(), is_demo: isDemoMode() });
});

// ----------------------------------------------------------------------------
// Static + HTML rendering with demo banner injected
// ----------------------------------------------------------------------------
const PUBLIC_DIR = path.join(process.cwd(), 'public');

// Custom middleware that injects the demo banner into HTML responses *before*
// express.static gets to serve them. We can't easily monkeypatch static, so
// we intercept HTML files explicitly and pass everything else through.
app.get(/.*\.html$/, (req, res, next) => {
  const filePath = path.join(PUBLIC_DIR, req.path);
  if (!filePath.startsWith(PUBLIC_DIR)) return res.status(403).end();
  fs.readFile(filePath, 'utf8', (err, html) => {
    if (err) return next();
    const banner = demoBannerHtml();
    const out = html.replace(
      /<!--\s*DEMO_BANNER\s*-->/g,
      banner
    );
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.send(out);
  });
});

app.use(express.static(PUBLIC_DIR));

// Construction landing page is the default in demo mode; in production, the
// original DualSide index continues to serve.
app.get('/', (_req, res) => {
  const file = isDemoMode() ? 'construction.html' : 'index.html';
  fs.readFile(path.join(PUBLIC_DIR, file), 'utf8', (err, html) => {
    if (err) return res.status(404).end();
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.send(html.replace(/<!--\s*DEMO_BANNER\s*-->/g, demoBannerHtml()));
  });
});

// Fallback for non-API routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.listen(PORT, () => {
  const mode = getMode();
  console.log(`🚀 BidConnect / DualSide running at http://localhost:${PORT}`);
  console.log(`   Mode: ${mode.toUpperCase()}`);
  if (isDemoMode()) {
    console.log('   ⚠️  DEMO MODE — synthetic data is loaded; real users blocked from API.');
  }
});

export default app;
