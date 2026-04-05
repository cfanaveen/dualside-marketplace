# DualSide Marketplace

An AI-powered two-sided marketplace built with Claude (claude-opus-4-6), TypeScript, Express, and SQLite.

## Features

### Buyer Portal
- Browse & search products with category filters and sorting
- **AI Recommendations** — describe what you want, Claude finds the best matches
- **AI Shopping Assistant** — streaming chat powered by Claude with full product knowledge
- **AI Product Q&A** — ask questions about any product, Claude answers from the description
- **AI Review Summarizer** — Claude analyzes all reviews and extracts pros/cons
- Place orders and track purchase history
- Submit reviews with star ratings

### Seller Portal
- Dashboard with revenue, order count, and rating stats
- Manage product listings (create, edit, delete)
- **AI Description Generator** — enter key features, Claude writes compelling copy
- **AI Pricing Optimizer** — Claude suggests price range based on product & market
- **AI Tag Generator** — Claude generates SEO keywords for better discoverability
- **AI Business Insights** — Claude analyzes shop performance and gives actionable advice
- Low stock alerts and recent order tracking

## Tech Stack

- **Backend**: TypeScript, Node.js, Express
- **AI**: Anthropic Claude claude-opus-4-6 (adaptive thinking, streaming)
- **Database**: SQLite via `better-sqlite3`
- **Frontend**: Vanilla HTML/CSS/JS (no build step)

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Set your API key
cp .env.example .env
# Edit .env and add your ANTHROPIC_API_KEY

# 3. Build and start
npm run build
npm start

# Or for development (requires ts-node)
npm run dev
```

Open http://localhost:3000

## Project Structure

```
src/
  server.ts          # Express server entry point
  db.ts              # SQLite schema, seed data, types
  services/
    claude.ts        # All Claude API integrations
  routes/
    buyer.ts         # Buyer API endpoints + AI routes
    seller.ts        # Seller API endpoints + AI routes
public/
  index.html         # Landing page
  buyer.html         # Buyer portal
  seller.html        # Seller portal
  styles.css         # Shared styles
```

## Claude AI Integration Points

| Feature | Claude Capability |
|---------|------------------|
| Product Description | Adaptive thinking + copywriting |
| Pricing Suggestion | Adaptive thinking + market reasoning |
| Tag Generation | Keyword extraction |
| Product Q&A | Factual reasoning from description |
| Review Summary | Sentiment analysis + summarization |
| Recommendations | Adaptive thinking + preference matching |
| Shopping Chat | Streaming SSE conversation |
| Business Insights | Adaptive thinking + business analysis |
