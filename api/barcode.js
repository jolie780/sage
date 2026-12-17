import {
  loadDatasets,
  getQuery,
  sendJson,
  matchKey,
  isoFromOffset,
  daysUntilISO,
  defaultExpType,
  parseGS1Barcode
} from './_lib/dataset.js';
import { guardApiRequest, sanitizeError } from './_lib/security.js';

function inferKeyFromProduct(product) {
  const tags = Array.isArray(product.categories_tags) ? product.categories_tags.join(' ') : '';
  const combined = `${product.product_name_en || ''} ${product.product_name || ''} ${tags}`.toLowerCase();
  return matchKey(combined);
}

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['GET'],
    bucket: 'barcode',
    maxPerMin: 40,
    maxPerHour: 240,
    requirePasscode: false
  })) {
    return;
  }

  const query = getQuery(req);
  const rawCode = String(query.get('code') || '').trim();
  if (rawCode.length > 120) {
    return sendJson(res, 400, { ok: false, error: 'Barcode query exceeds maximum length.' });
  }
  const gs1 = parseGS1Barcode(rawCode);
  const code = (gs1?.ean || rawCode.replace(/\D/g, '')).trim();

  if (!code || code.length < 4) {
    return sendJson(res, 400, { ok: false, error: 'Please pass a valid numeric barcode (4+ digits).' });
  }

  const fields = 'product_name,product_name_en,brands,nutriments,nutriscore_grade,ecoscore_grade,quantity,categories_tags,image_front_small_url,allergens_tags';
  const endpoint = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${fields}`;

  try {
    const resp = await fetch(endpoint, {
      headers: { 'User-Agent': 'SageKitchenAI/2.0 (competition-demo)' },
      signal: AbortSignal.timeout(7000)
    });

    if (!resp.ok) {
      return sendJson(res, 200, { ok: false, code, gs1: gs1 || undefined, error: 'Open Food Facts lookup temporarily unavailable' });
    }

    const data = await resp.json();
    if (data.status !== 1 || !data.product) {
      return sendJson(res, 200, {
        ok: false,
        code,
        gs1: gs1 || undefined,
        error: 'Product barcode not found in Open Food Facts. You can add it manually below.'
      });
    }

    const p = data.product;
    const { nutritionMap } = loadDatasets();
    const key = inferKeyFromProduct(p);
    const info = nutritionMap[key] || { cat: 'Pantry Staples', loc: 'Pantry', emoji: '📦', shelfDays: 90, co2PerKg: 2.0, waterLPerKg: 1200 };
    const nutriments = p.nutriments || {};
    const name = p.product_name_en || p.product_name || `Product ${code}`;
    const hasExactExp = Boolean(gs1?.expires);
    const shelfDays = hasExactExp ? Math.max(0, daysUntilISO(gs1.expires)) : (info.shelfDays || 90);
    const expires = hasExactExp ? gs1.expires : isoFromOffset(shelfDays);
    const expType = gs1?.expType || defaultExpType(key, info.cat);
    const expConf = hasExactExp ? 'exact' : 'estimated';

    return sendJson(res, 200, {
      ok: true,
      source: hasExactExp ? 'Open Food Facts + GS1 2D' : 'Open Food Facts API v2',
      code,
      gs1: gs1 || undefined,
      item: {
        name,
        brand: p.brands || '',
        key,
        emoji: info.emoji || '📦',
        qty: 1,
        unit: 'pack',
        quantityLabel: p.quantity || '',
        cat: info.cat || 'Pantry Staples',
        loc: info.loc || 'Pantry',
        shelfDays,
        expires,
        expType,
        expConf,
        opened: false,
        co2PerKg: info.co2PerKg || 2.0,
        waterLPerKg: info.waterLPerKg || 1200,
        nutriscore: p.nutriscore_grade ? String(p.nutriscore_grade).toUpperCase() : '',
        ecoscore: p.ecoscore_grade ? String(p.ecoscore_grade).toUpperCase() : '',
        imageUrl: p.image_front_small_url || '',
        kcalPer100g: Math.round(Number(nutriments['energy-kcal_100g']) || (info.nu ? info.nu[0] : 0)),
        proteinG: Math.round((Number(nutriments.proteins_100g) || (info.nu ? info.nu[1] : 0)) * 10) / 10,
        carbsG: Math.round((Number(nutriments.carbohydrates_100g) || (info.nu ? info.nu[2] : 0)) * 10) / 10,
        fatG: Math.round((Number(nutriments.fat_100g) || (info.nu ? info.nu[3] : 0)) * 10) / 10,
        allergens: Array.isArray(p.allergens_tags) ? p.allergens_tags.map((a) => a.replace('en:', '')) : []
      }
    });
  } catch (err) {
    return sendJson(res, 200, {
      ok: false,
      code,
      gs1: gs1 || undefined,
      error: sanitizeError(err, 'Open Food Facts lookup failed')
    });
  }
}
