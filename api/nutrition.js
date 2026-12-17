import { GoogleGenAI } from '@google/genai';
import {
  loadDatasets,
  readJsonBody,
  sendJson,
  getGeminiApiKey,
  resolveIngredientKey,
  gramsOf,
  calcRecipeNutrition
} from './_lib/dataset.js';
import { guardApiRequest, sanitizeError } from './_lib/security.js';

const NUTRITION_SCHEMA = {
  type: 'object',
  properties: {
    resolved: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'number' },
          matchedName: { type: 'string' },
          kcal100: { type: 'number' },
          p100: { type: 'number' },
          c100: { type: 'number' },
          f100: { type: 'number' },
          pcsGrams: { type: 'number' },
          gramsForQty: { type: 'number' }
        },
        required: ['index', 'matchedName', 'kcal100', 'p100', 'c100', 'f100']
      }
    }
  },
  required: ['resolved']
};

function sanitizeMacros(raw) {
  const p = Math.max(0, Math.min(100, Number(raw.p100) || 0));
  const c = Math.max(0, Math.min(100, Number(raw.c100) || 0));
  const f = Math.max(0, Math.min(100, Number(raw.f100) || 0));
  let k = Math.max(0, Math.min(920, Number(raw.kcal100) || 0));
  const atw = 4 * p + 4 * c + 9 * f;
  if (!k || (atw > 5 && (k < atw * 0.5 || k > atw * 1.25 + 15))) {
    k = Math.round(atw);
  }
  const pcsG = Math.max(0, Number(raw.pcsGrams) || 0);
  const gQty = Math.max(0, Number(raw.gramsForQty) || 0);
  return {
    nu: [Math.round(k), Math.round(p * 10) / 10, Math.round(c * 10) / 10, Math.round(f * 10) / 10, Math.round(pcsG), 400],
    gramsForQty: gQty,
    matchedLabel: String(raw.matchedName || '').trim()
  };
}

async function resolveViaGemini(apiKey, unresolved) {
  const listText = unresolved
    .map((u) => `- index=${u.index}: "${u.name}" (${u.q} ${u.u})`)
    .join('\n');
  const prompt = [
    'Return USDA FoodData Central standard nutritional composition per 100g edible portion for these recipe ingredients (English or Arabic):',
    listText,
    'For each item return: index, matchedName (concise English food name), kcal100, p100 (protein g/100g), c100 (carbs g/100g), f100 (fat g/100g), pcsGrams (typical whole piece weight in g if count-based else 0), and gramsForQty (realistic edible gram weight for the requested qty+unit).'
  ].join('\n');

  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: NUTRITION_SCHEMA
    }
  });
  const parsed = JSON.parse(interaction.output_text || '{}');
  const out = {};
  for (const row of (parsed.resolved || [])) {
    const idx = Number(row.index);
    if (!Number.isFinite(idx)) continue;
    out[idx] = { ...sanitizeMacros(row), source: 'ai-usda' };
  }
  return out;
}

async function lookupOpenFoodFacts(name) {
  const clean = String(name || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim();
  if (!clean) return null;
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(clean)}&search_simple=1&action=process&json=1&page_size=5&fields=product_name,nutriments`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'SageKitchenApp/2.0 (nutrition lookup)' },
    signal: AbortSignal.timeout(4500)
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  for (const p of (data.products || [])) {
    const nu = p.nutriments || {};
    const kcal = Number(nu['energy-kcal_100g'] ?? nu['energy-kcal']);
    const prot = Number(nu.proteins_100g ?? nu.proteins);
    const carbs = Number(nu.carbohydrates_100g ?? nu.carbohydrates);
    const fat = Number(nu.fat_100g ?? nu.fat);
    if ([kcal, prot, carbs, fat].every((v) => Number.isFinite(v) && v >= 0) && (kcal > 0 || prot > 0 || carbs > 0 || fat > 0)) {
      const san = sanitizeMacros({
        kcal100: kcal,
        p100: prot,
        c100: carbs,
        f100: fat,
        matchedName: p.product_name || clean
      });
      return { ...san, source: 'openfoodfacts' };
    }
  }
  return null;
}

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['POST'],
    bucket: 'nutrition',
    maxPerMin: 25,
    maxPerHour: 150,
    requirePasscode: true
  })) {
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, 64 * 1024);
  } catch (err) {
    return sendJson(res, 400, { ok: false, error: sanitizeError(err, 'Invalid JSON body') });
  }

  const rawIng = Array.isArray(body.ingredients) ? body.ingredients.slice(0, 30) : [];
  const servings = Math.max(1, Number(body.servings) || 1);
  const { nutritionMap, aliases } = loadDatasets();

  const items = rawIng.map((item, idx) => {
    const n = String(item?.n || item?.name || '').trim().slice(0, 120);
    const q = Math.max(0, Number(item?.q ?? item?.qty) || 0);
    const u = String(item?.u || item?.unit || 'g').trim().slice(0, 32) || 'g';
    const preKey = item?.k && nutritionMap[item.k] ? item.k : null;
    const key = resolveIngredientKey(n, aliases, nutritionMap) || preKey;
    return { index: idx, n, name: n, q, u, k: key || item?.k || '' };
  });

  const unresolved = items.filter((it) => it.n && !(it.k && nutritionMap[it.k]));
  const aiResolved = {};

  if (unresolved.length) {
    const apiKey = getGeminiApiKey();
    if (apiKey) {
      try {
        Object.assign(aiResolved, await resolveViaGemini(apiKey, unresolved));
      } catch {
        // Fallback smoothly to Open Food Facts / estimated
      }
    }
    const stillPending = unresolved.filter((u) => !aiResolved[u.index]);
    if (stillPending.length) {
      await Promise.all(stillPending.slice(0, 8).map(async (u) => {
        try {
          const hit = await lookupOpenFoodFacts(u.n);
          if (hit) aiResolved[u.index] = hit;
        } catch {
          // Offline / timeout fallback handled below
        }
      }));
    }
  }

  const resolvedIng = [];
  const itemized = items.map((it) => {
    if (!it.n) return null;
    const info = it.k && nutritionMap[it.k] ? nutritionMap[it.k] : null;
    const ai = aiResolved[it.index] || null;
    let source = 'estimated';
    let matchedLabel = it.n;
    let customNu = null;
    let exactGrams = 0;

    if (info) {
      source = 'usda';
      matchedLabel = body.lang === 'ar' && info.nameAr ? info.nameAr : info.name;
    } else if (ai) {
      source = ai.source;
      matchedLabel = ai.matchedLabel || it.n;
      customNu = ai.nu;
      if (ai.gramsForQty > 0) exactGrams = Math.round(ai.gramsForQty * 10) / 10;
    }

    const ingObj = {
      n: it.n,
      q: it.q,
      u: it.u,
      k: info ? it.k : (it.k || 'item'),
      customNu: customNu || undefined,
      exactGrams: exactGrams > 0 ? exactGrams : undefined,
      exactQ: exactGrams > 0 ? it.q : undefined,
      exactU: exactGrams > 0 ? it.u : undefined
    };

    const g = gramsOf(ingObj, undefined, nutritionMap);
    const nu = info ? info.nu : (customNu || [100, 3, 12, 3, 100, 400]);
    const g100 = g / 100;
    resolvedIng.push(ingObj);

    return {
      index: it.index,
      n: it.n,
      q: it.q,
      u: it.u,
      k: ingObj.k,
      grams: Math.round(g * 10) / 10,
      kcal: Math.round(g100 * nu[0]),
      p: Math.round(g100 * nu[1] * 10) / 10,
      c: Math.round(g100 * nu[2] * 10) / 10,
      f: Math.round(g100 * nu[3] * 10) / 10,
      customNu: customNu,
      exactGrams: exactGrams > 0 ? exactGrams : 0,
      source,
      matchedLabel
    };
  }).filter(Boolean);

  const totalK = itemized.reduce((s, x) => s + x.kcal, 0);
  const totalP = itemized.reduce((s, x) => s + x.p, 0);
  const totalC = itemized.reduce((s, x) => s + x.c, 0);
  const totalF = itemized.reduce((s, x) => s + x.f, 0);
  const perServing = calcRecipeNutrition({ serv: servings, ing: resolvedIng }, nutritionMap);

  return sendJson(res, 200, {
    ok: true,
    servings,
    items: itemized,
    perServing,
    wholeBatch: {
      kcal: Math.round(totalK),
      p: Math.round(totalP),
      c: Math.round(totalC),
      f: Math.round(totalF)
    }
  });
}
