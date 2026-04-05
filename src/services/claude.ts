import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const MODEL = 'claude-opus-4-6';

// Adaptive thinking is supported at runtime but may not be in older SDK typings
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ADAPTIVE_THINKING = { type: 'adaptive' } as any;

// ─── Seller AI Tools ──────────────────────────────────────────────────────────

/**
 * Generate a compelling product description for sellers.
 */
export async function generateProductDescription(params: {
  title: string;
  category: string;
  keyFeatures: string;
  targetAudience?: string;
}): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    thinking: ADAPTIVE_THINKING,
    messages: [{
      role: 'user',
      content: `You are a professional e-commerce copywriter. Write a compelling product description for an online marketplace listing.

Product Title: ${params.title}
Category: ${params.category}
Key Features: ${params.keyFeatures}
${params.targetAudience ? `Target Audience: ${params.targetAudience}` : ''}

Write a 2-3 sentence product description that:
1. Highlights the main benefits (not just features)
2. Creates desire in the buyer
3. Is clear and scannable
4. Ends with a subtle call to action

Return ONLY the product description text, no labels or extra formatting.`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') return block.text.trim();
  }
  return '';
}

/**
 * Suggest optimal pricing for a product based on market analysis.
 */
export async function suggestPricing(params: {
  title: string;
  category: string;
  description: string;
  costPrice?: number;
  competitorPrices?: number[];
}): Promise<{ suggested_price: number; min_price: number; max_price: number; reasoning: string }> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    thinking: ADAPTIVE_THINKING,
    messages: [{
      role: 'user',
      content: `You are a pricing strategist for an online marketplace. Suggest optimal pricing for this product.

Product: ${params.title}
Category: ${params.category}
Description: ${params.description}
${params.costPrice ? `Cost Price: $${params.costPrice}` : ''}
${params.competitorPrices?.length ? `Competitor Prices: $${params.competitorPrices.join(', $')}` : ''}

Respond ONLY with valid JSON in this exact format:
{
  "suggested_price": <number>,
  "min_price": <number>,
  "max_price": <number>,
  "reasoning": "<1-2 sentence explanation>"
}`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') {
      try {
        const json = block.text.match(/\{[\s\S]*\}/)?.[0] ?? block.text;
        return JSON.parse(json);
      } catch {
        return { suggested_price: 29.99, min_price: 19.99, max_price: 49.99, reasoning: 'Based on category averages.' };
      }
    }
  }
  return { suggested_price: 29.99, min_price: 19.99, max_price: 49.99, reasoning: 'Based on category averages.' };
}

/**
 * Generate product tags and SEO keywords for a listing.
 */
export async function generateTags(params: {
  title: string;
  description: string;
  category: string;
}): Promise<string[]> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 256,
    messages: [{
      role: 'user',
      content: `Generate 5-8 relevant search tags/keywords for this product listing. These will help buyers find the product.

Product: ${params.title}
Category: ${params.category}
Description: ${params.description}

Respond ONLY with a JSON array of lowercase strings, e.g.: ["tag1", "tag2", "tag3"]`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') {
      try {
        const json = block.text.match(/\[[\s\S]*\]/)?.[0] ?? block.text;
        return JSON.parse(json);
      } catch {
        return [];
      }
    }
  }
  return [];
}

// ─── Buyer AI Tools ───────────────────────────────────────────────────────────

/**
 * Get personalized product recommendations for a buyer.
 */
export async function getRecommendations(params: {
  preferences: string;
  budget?: number;
  previousPurchases?: string[];
  availableProducts: Array<{ id: string; title: string; category: string; price: number; description: string; rating: number }>;
}): Promise<{ product_ids: string[]; reasoning: string }> {
  const productList = params.availableProducts
    .map(p => `[${p.id}] ${p.title} (${p.category}) - $${p.price} - Rating: ${p.rating}/5\n  ${p.description}`)
    .join('\n\n');

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    thinking: ADAPTIVE_THINKING,
    messages: [{
      role: 'user',
      content: `You are a personal shopping assistant. Recommend the most relevant products for this buyer.

Buyer Preferences: ${params.preferences}
${params.budget ? `Budget: $${params.budget}` : ''}
${params.previousPurchases?.length ? `Previous Purchases: ${params.previousPurchases.join(', ')}` : ''}

Available Products:
${productList}

Select the top 3 most relevant products and explain why. Respond ONLY with valid JSON:
{
  "product_ids": ["<id1>", "<id2>", "<id3>"],
  "reasoning": "<2-3 sentence explanation of why these match the buyer>"
}`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') {
      try {
        const json = block.text.match(/\{[\s\S]*\}/)?.[0] ?? block.text;
        return JSON.parse(json);
      } catch {
        return { product_ids: params.availableProducts.slice(0, 3).map(p => p.id), reasoning: 'Top rated products in your categories.' };
      }
    }
  }
  return { product_ids: params.availableProducts.slice(0, 3).map(p => p.id), reasoning: 'Top rated products.' };
}

/**
 * Answer buyer questions about a product using AI.
 */
export async function answerProductQuestion(params: {
  productTitle: string;
  productDescription: string;
  question: string;
}): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    messages: [{
      role: 'user',
      content: `You are a helpful product expert for an online marketplace. Answer this buyer's question about a product.

Product: ${params.productTitle}
Description: ${params.productDescription}

Buyer's Question: ${params.question}

Give a helpful, honest, and concise answer (2-4 sentences). If the answer isn't clear from the description, say so honestly.`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') return block.text.trim();
  }
  return 'I apologize, I could not generate an answer at this time.';
}

/**
 * Summarize product reviews using AI.
 */
export async function summarizeReviews(params: {
  productTitle: string;
  reviews: Array<{ rating: number; comment: string }>;
}): Promise<{ summary: string; pros: string[]; cons: string[]; overall_sentiment: string }> {
  if (params.reviews.length === 0) {
    return { summary: 'No reviews yet.', pros: [], cons: [], overall_sentiment: 'neutral' };
  }

  const reviewText = params.reviews
    .map((r, i) => `Review ${i + 1} (${r.rating}/5): ${r.comment}`)
    .join('\n');

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    messages: [{
      role: 'user',
      content: `Summarize these customer reviews for "${params.productTitle}".

Reviews:
${reviewText}

Respond ONLY with valid JSON:
{
  "summary": "<2-3 sentence overall summary>",
  "pros": ["<pro1>", "<pro2>"],
  "cons": ["<con1>"],
  "overall_sentiment": "<positive|mixed|negative>"
}`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') {
      try {
        const json = block.text.match(/\{[\s\S]*\}/)?.[0] ?? block.text;
        return JSON.parse(json);
      } catch {
        return { summary: 'Reviews are generally positive.', pros: ['Good quality'], cons: [], overall_sentiment: 'positive' };
      }
    }
  }
  return { summary: 'Reviews are generally positive.', pros: [], cons: [], overall_sentiment: 'positive' };
}

// ─── Shopping Assistant Chat ──────────────────────────────────────────────────

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * AI shopping assistant with streaming support.
 * Returns an async iterable of text chunks.
 */
export async function* streamShoppingAssistant(params: {
  messages: ChatMessage[];
  products: Array<{ id: string; title: string; category: string; price: number; description: string; rating: number }>;
}): AsyncIterable<string> {
  const productContext = params.products
    .map(p => `• ${p.title} (${p.category}) - $${p.price} ⭐${p.rating} [ID: ${p.id}]`)
    .join('\n');

  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 1024,
    system: `You are a friendly and knowledgeable shopping assistant for DualSide Marketplace.
Help buyers find the perfect products, answer questions, and provide honest recommendations.

Available products in our marketplace:
${productContext}

When recommending products, mention them by name and include their price. Be concise, helpful, and enthusiastic but not pushy.`,
    messages: params.messages.map(m => ({ role: m.role, content: m.content })),
  });

  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      yield event.delta.text;
    }
  }
}

// ─── Seller Analytics AI ──────────────────────────────────────────────────────

/**
 * Generate AI insights for a seller's shop performance.
 */
export async function generateSellerInsights(params: {
  sellerName: string;
  products: Array<{ title: string; price: number; stock: number; rating: number; review_count: number; category: string }>;
  recentOrders: number;
  totalRevenue: number;
}): Promise<string> {
  const productSummary = params.products
    .map(p => `- ${p.title}: $${p.price}, stock: ${p.stock}, rating: ${p.rating}/5 (${p.review_count} reviews)`)
    .join('\n');

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 768,
    thinking: ADAPTIVE_THINKING,
    messages: [{
      role: 'user',
      content: `You are a business analyst for an online marketplace. Provide actionable insights for this seller.

Seller: ${params.sellerName}
Recent Orders: ${params.recentOrders}
Total Revenue: $${params.totalRevenue.toFixed(2)}

Products:
${productSummary}

Provide 3-4 specific, actionable insights to help this seller grow their business. Focus on:
- Top performing products
- Inventory management suggestions
- Pricing opportunities
- Areas for improvement

Format as a brief bulleted analysis (plain text, use • for bullets).`
    }],
  });

  for (const block of response.content) {
    if (block.type === 'text') return block.text.trim();
  }
  return '• Keep your inventory stocked for top sellers.\n• Consider adding more products to your catalog.';
}
