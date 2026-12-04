const https = require('https');
const express = require('express');
const mongoose = require('mongoose');
const { parseSuggestions, sanitiseSuggestions } = require('../utils/priceSuggestions');
const Invoice = require('../models/Invoice');
const { authenticate } = require('../middleware/auth');
const { daysAgo, yesterday } = require('../utils/date');

const router = express.Router();

// ─── OpenAI API helper ────────────────────────────────────────────────────────
function callOpenAI(userPrompt, systemPrompt = 'You are a helpful hardware shop business advisor.', maxTokens = 300) {
  return new Promise((resolve, reject) => {
    const key = process.env.OPENAI_API_KEY;
    if (!key) return reject(new Error('OPENAI_API_KEY not configured'));

    const body = JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });

    const options = {
      hostname: 'api.openai.com',
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
        'Content-Length': Buffer.byteLength(body),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          const text = parsed.choices?.[0]?.message?.content;
          if (text) resolve(text.trim());
          else reject(new Error(parsed.error?.message || 'Empty OpenAI response'));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(20000, () => { req.destroy(); reject(new Error('OpenAI API timeout')); });
    req.write(body);
    req.end();
  });
}

// ─── POST /v1/ai/daily-tip ────────────────────────────────────────────────────
// A tip drawn from yesterday's bills.
router.post('/daily-tip', authenticate, async (req, res) => {
  try {
    const { shopId } = req.body;

    const dateStr = yesterday();

    const match = { date: dateStr, status: { $ne: 'cancelled' } };
    if (shopId) match.shopId = new mongoose.Types.ObjectId(String(shopId));

    const [totals] = await Invoice.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          billed: { $sum: '$grandTotal' },
          discount: { $sum: '$discountTotal' },
          cash: { $sum: '$payment.cash' },
          upi: { $sum: '$payment.upi' },
          card: { $sum: '$payment.card' },
          credit: { $sum: '$payment.credit' },
          outstanding: { $sum: '$balanceDue' },
        },
      },
    ]);

    if (!totals) {
      return res.json({ tip: 'No bills were raised yesterday, so there is nothing to go on yet.' });
    }

    const movers = await Invoice.aggregate([
      { $match: match },
      { $unwind: '$items' },
      { $group: { _id: '$items.sku', name: { $first: '$items.name' }, revenue: { $sum: '$items.lineTotal' } } },
      { $sort: { revenue: -1 } },
      { $limit: 5 },
    ]);

    const upiPct = totals.billed > 0 ? Math.round((totals.upi / totals.billed) * 100) : 0;

    const prompt = `Yesterday at a hardware shop (${dateStr}):
- Bills raised: ${totals.count}
- Billed: ₹${Math.round(totals.billed)} (average ₹${Math.round(totals.billed / Math.max(totals.count, 1))} a bill)
- Discounts given: ₹${Math.round(totals.discount)}
- Paid: ₹${Math.round(totals.cash)} cash, ₹${Math.round(totals.upi)} UPI (${upiPct}%), ₹${Math.round(totals.card)} card
- Went out on udhaar: ₹${Math.round(totals.credit)}, with ₹${Math.round(totals.outstanding)} still outstanding
- Biggest earners: ${movers.map((m) => `${m.name} ₹${Math.round(m.revenue)}`).join(', ') || 'none'}

Write ONE specific, actionable tip for the shop owner in 1-2 sentences. Use the actual numbers.`;

    const tip = await callOpenAI(prompt, 'You are a concise hardware shop business advisor. Give practical, specific tips based on real data.');
    res.json({ tip });
  } catch (err) {
    console.error('[AI daily-tip]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /v1/ai/inventory-alert ─────────────────────────────────────────────
// Says what to reorder, from the racks running low and what has been selling.
router.post('/inventory-alert', authenticate, async (req, res) => {
  try {
    const { shopId } = req.body;
    const { InventoryItem } = require('../models/Shop');
    const Invoice = require('../models/Invoice');

    const rackFilter = {};
    if (shopId) rackFilter.shopId = new mongoose.Types.ObjectId(String(shopId));

    const racks = await InventoryItem.find(rackFilter).lean();
    // A rack is low when it is at or under the threshold the admin set for it.
    const low = racks
      .filter((r) => r.currentStock <= (r.minThreshold || 0))
      .sort((a, b) => (a.currentStock - a.minThreshold) - (b.currentStock - b.minThreshold))
      .slice(0, 12);

    const cutoffDate = daysAgo(14);
    const saleMatch = { date: { $gte: cutoffDate }, status: { $ne: 'cancelled' } };
    if (shopId) saleMatch.shopId = new mongoose.Types.ObjectId(String(shopId));

    const movers = await Invoice.aggregate([
      { $match: saleMatch },
      { $unwind: '$items' },
      { $group: { _id: '$items.sku', name: { $first: '$items.name' }, qty: { $sum: '$items.qty' } } },
      { $sort: { qty: -1 } },
      { $limit: 8 },
    ]);

    if (!low.length && !movers.length) {
      return res.json({
        alert: 'Nothing is running low and no sales are recorded yet, so there is nothing to reorder.',
        lowStockCount: 0,
        lowStockItems: [],
      });
    }

    const lowLines = low.length
      ? low.map((r) => `- ${r.name} (${r.sku || 'no SKU'}): ${r.currentStock} ${r.unit} left, reorder level ${r.minThreshold}`).join('\n')
      : '- Nothing below its reorder level';
    const moverLines = movers.length
      ? movers.map((m) => `- ${m.name}: ${Math.round(m.qty)} sold in 14 days`).join('\n')
      : '- No sales recorded';

    const prompt = `Hardware shop stock position.

Running low:
${lowLines}

Selling fastest (last 14 days):
${moverLines}

Write ONE or TWO sentences telling the shop owner exactly what to reorder first and why. Name the actual items and quantities.`;

    const alert = await callOpenAI(prompt, 'You are a hardware shop stock controller. Give a single, specific, actionable recommendation.');
    res.json({
      alert,
      lowStockCount: low.length,
      lowStockItems: low.slice(0, 5).map((r) => ({
        sku: r.sku, name: r.name, currentStock: r.currentStock, unit: r.unit,
      })),
    });
  } catch (err) {
    console.error('[AI inventory-alert]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /v1/ai/price-optimize ──────────────────────────────────────────────
// Returns price adjustment suggestions based on per-item sales velocity.
router.post('/price-optimize', authenticate, async (req, res) => {
  try {
    const { shopId, products } = req.body;
    if (!products?.length) return res.status(400).json({ error: 'products required' });

    const cutoffDate = daysAgo(30);

    // Sales velocity comes off the invoices: a day-close report knows the
    // day's total, never which SKUs it was made of.
    const Invoice = require('../models/Invoice');
    const match = { date: { $gte: cutoffDate }, status: { $ne: 'cancelled' } };
    if (shopId) match.shopId = new mongoose.Types.ObjectId(String(shopId));

    const sold = await Invoice.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.sku',
          qty: { $sum: '$items.qty' },
          revenue: { $sum: '$items.lineTotal' },
        },
      },
    ]);
    const soldBySku = new Map(sold.map((row) => [row._id, row]));

    // Batched, because the reply is JSON under a token budget: twenty products
    // in one call overran max_tokens and came back cut off mid-object, with no
    // closing bracket, which is what "Could not parse price suggestions" was.
    // Eight at a time keeps each reply comfortably inside its budget.
    const BATCH = 8;
    const batches = [];
    for (let i = 0; i < products.length; i += BATCH) batches.push(products.slice(i, i + BATCH));

    const collected = [];
    for (const batch of batches) {
      const itemLines = batch.map((item) => {
        const row = soldBySku.get(item.sku) || { qty: 0, revenue: 0 };
        const margin = item.costPrice ? ` (costs ₹${item.costPrice})` : '';
        return `- ${item.name} [${item.sku}]: ${row.qty} ${item.unit || 'units'} sold in 30 days at ₹${item.price} each${margin}`;
      }).join('\n');

      const prompt = `Hardware shop catalogue with sales data (last 30 days):
${itemLines}

For each product, suggest a price adjustment. Rules:
- Never suggest a price below the stated cost price
- Fast movers with healthy margin: hold the price
- Fast movers priced near cost: raise towards a 20-25% margin
- Products with no sales in 30 days: consider a small reduction to clear stock
- Round every suggestion to the nearest ₹5
- Keep each reason under 12 words

Respond ONLY with valid JSON array, no extra text:
[{"sku":"...","itemName":"...","currentPrice":0,"suggestedPrice":0,"reason":"one short sentence"}]`;

      // Sized to the batch rather than fixed, so the budget grows with the ask.
      const budget = 140 * batch.length + 120;

      try {
        const raw = await callOpenAI(
          prompt,
          'You are a retail pricing analyst for an Indian hardware shop. Respond only with the JSON array requested, no markdown, no explanation.',
          budget,
        );
        collected.push(...parseSuggestions(raw));
      } catch (err) {
        // One batch failing should not lose the ones that worked.
        console.error('[AI price-optimize] batch failed', err.message);
      }
    }

    const suggestions = sanitiseSuggestions(collected, products);
    if (!suggestions.length) {
      return res.status(502).json({ error: 'The pricing service did not return any usable suggestions' });
    }
    res.json({ suggestions });
  } catch (err) {
    console.error('[AI price-optimize]', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
