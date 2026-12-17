import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let _cache = null;

function readDataFile(filename) {
  const candidates = [
    path.resolve(__dirname, '../../data', filename),
    path.resolve(process.cwd(), 'data', filename)
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
  throw new Error(`Dataset file not found: ${filename}`);
}

export function loadDatasets() {
  if (_cache) return _cache;
  const nutrition = readDataFile('nutrition_co2_dataset.json');
  const recipesData = readDataFile('recipes_dataset.json');
  _cache = {
    nutrition,
    recipesData,
    nutritionMap: nutrition.ingredients || {},
    aliases: nutrition.aliases || [],
    recipes: recipesData.recipes || [],
    chefs: recipesData.chefs || [],
    photos: recipesData.photos || {}
  };
  return _cache;
}

export function getQuery(req) {
  if (req && req.query && typeof req.query === 'object' && !(req.query instanceof URLSearchParams)) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (v !== undefined && v !== null) params.set(k, String(v));
    }
    return params;
  }
  const url = new URL(req?.url || '/', 'http://localhost');
  return url.searchParams;
}

export async function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  if (req && req.body && typeof req.body === 'object') return req.body;
  if (req && typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function getGeminiApiKey(req, body) {
  const headerKey = req?.headers?.['x-gemini-key'];
  const bodyKey = body?.apiKey;
  const candidate = (typeof headerKey === 'string' && headerKey.trim())
    || (typeof bodyKey === 'string' && bodyKey.trim())
    || (typeof process.env.GEMINI_API_KEY === 'string' && process.env.GEMINI_API_KEY.trim())
    || '';
  return candidate;
}

export function normalizeFoodText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveIngredientKey(name, aliasesOverride, nutritionMapOverride) {
  const ds = (aliasesOverride && nutritionMapOverride) ? null : loadDatasets();
  const aliases = aliasesOverride || ds.aliases;
  const nutritionMap = nutritionMapOverride || ds.nutritionMap;
  const s = normalizeFoodText(name);
  if (!s) return null;
  if (nutritionMap[s]) return s;
  for (const [needle, key] of aliases) {
    const n = normalizeFoodText(needle);
    if (!n) continue;
    if (n.length <= 4 && /^[a-z-]+$/.test(n)) {
      const re = new RegExp(`(?:^|[^a-z])${n}(?:s|es)?(?:$|[^a-z])`);
      if (re.test(s)) return key;
    } else if (s.includes(n)) {
      return key;
    }
  }
  return null;
}

export function matchKey(name, aliasesOverride) {
  const resolved = resolveIngredientKey(name, aliasesOverride);
  if (resolved) return resolved;
  const s = normalizeFoodText(name);
  return s.split(/\s+/)[0].replace(/[^a-z-]/g, '') || 'spice';
}

const HANDFUL_30G_KEYS = new Set(['nuts', 'walnuts', 'almonds', 'cashews', 'pistachios', 'peanuts']);

export function gramsOf(ing, qOverride, nutritionMapOverride) {
  if (!ing) return 0;
  const q = Number(qOverride !== undefined ? qOverride : ing.q) || 0;
  if (q <= 0) return 0;
  const u = ing.u || 'g';
  if (qOverride === undefined && Number(ing.exactGrams) > 0 && ing.exactQ === ing.q && ing.exactU === u) {
    return Number(ing.exactGrams);
  }
  const { nutritionMap, aliases } = nutritionMapOverride ? { nutritionMap: nutritionMapOverride, aliases: null } : loadDatasets();
  const key = ing.nk || (ing.k && nutritionMap[ing.k] ? ing.k : null) || resolveIngredientKey(ing.n, aliases, nutritionMap);
  const info = (key && nutritionMap[key]) || {};
  const n = (Array.isArray(ing.customNu) && ing.customNu.length >= 4) ? ing.customNu : (info.nu || [100, 3, 12, 3, 100, 400]);
  const ug = info.unitGrams || {};

  if (u === 'g') return q;
  if (u === 'kg') return q * 1000;
  if (u === 'oz') return q * 28.35;
  if (u === 'lb') return q * 453.6;
  if (u === 'ml') return q * (key && key.endsWith('-oil') ? 0.92 : key === 'honey' ? 1.42 : 1);
  if (u === 'L') return q * 1000;
  if (u === 'cup') return q * (ug.cup || 150);
  if (u === 'tbsp') return q * (ug.tbsp || (key && key.endsWith('-oil') ? 13.6 : key === 'honey' ? 21 : 15));
  if (u === 'tsp') return q * (ug.tsp || (ug.tbsp ? ug.tbsp / 3 : 5));
  if (u === 'pcs') return q * (n[4] || 100);
  if (u === 'slice') return q * (ug.slice || 30);
  if (u === 'clove') return q * 4;
  if (u === 'scoop') return q * (ug.scoop || 30);
  if (u === 'can') return q * (n[5] || ug.can || 400);
  if (u === 'handful') return q * (HANDFUL_30G_KEYS.has(key) ? 30 : 15);
  if (u === 'bunch') return q * 30;
  if (u === 'thumb') return q * 15;
  if (u === 'pack') return q * 250;
  if (u === 'set') return 0;
  return q * 100;
}

export function calcRecipeNutrition(recipe, nutritionMapOverride) {
  const { nutritionMap, aliases } = nutritionMapOverride ? { nutritionMap: nutritionMapOverride, aliases: null } : loadDatasets();
  let k = 0; let p = 0; let c = 0; let f = 0;
  let verifiedCount = 0; let estimatedCount = 0;
  for (const ing of (recipe.ing || [])) {
    if (!ing || (!ing.n && !ing.k)) continue;
    const key = ing.nk || (ing.k && nutritionMap[ing.k] ? ing.k : null) || resolveIngredientKey(ing.n, aliases, nutritionMap);
    const hasCustom = Array.isArray(ing.customNu) && ing.customNu.length >= 4;
    const info = (key && nutritionMap[key]) || null;
    if (hasCustom || info) verifiedCount += 1;
    else estimatedCount += 1;
    const n = hasCustom ? ing.customNu : (info?.nu || [100, 3, 12, 3, 100, 400]);
    const g100 = gramsOf(ing, ing.q, nutritionMap) / 100;
    k += g100 * n[0];
    p += g100 * n[1];
    c += g100 * n[2];
    f += g100 * n[3];
  }
  const s = Math.max(1, Number(recipe.serv) || 1);
  return {
    kcal: recipe.kcalOverride > 0 ? Math.round(recipe.kcalOverride) : Math.round(k / s),
    p: recipe.pOverride > 0 ? Math.round(recipe.pOverride) : Math.round(p / s),
    c: recipe.cOverride > 0 ? Math.round(recipe.cOverride) : Math.round(c / s),
    f: recipe.fOverride > 0 ? Math.round(recipe.fOverride) : Math.round(f / s),
    verifiedCount,
    estimatedCount
  };
}

export function calcRecipeCO2(recipe, nutritionMapOverride) {
  const { nutritionMap, aliases } = nutritionMapOverride ? { nutritionMap: nutritionMapOverride, aliases: null } : loadDatasets();
  let totalKgCO2 = 0;
  let totalWaterL = 0;
  for (const ing of (recipe.ing || [])) {
    if (!ing || (!ing.n && !ing.k)) continue;
    const key = ing.nk || (ing.k && nutritionMap[ing.k] ? ing.k : null) || resolveIngredientKey(ing.n, aliases, nutritionMap);
    const info = (key && nutritionMap[key]) || { co2PerKg: 1.5, waterLPerKg: 1000 };
    const kg = gramsOf(ing, ing.q, nutritionMap) / 1000;
    totalKgCO2 += kg * (info.co2PerKg ?? 1.5);
    totalWaterL += kg * (info.waterLPerKg ?? 1000);
  }
  const s = Math.max(1, Number(recipe.serv) || 1);
  return {
    totalKg: Math.round(totalKgCO2 * 100) / 100,
    perServingKg: Math.round((totalKgCO2 / s) * 100) / 100,
    waterLPerServing: Math.round(totalWaterL / s)
  };
}

export function daysUntilISO(isoDate) {
  if (!isoDate) return 999;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return 999;
  return Math.round((dt.getTime() - now.getTime()) / 86400000);
}

export function isoFromOffset(offsetDays = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Math.round(offsetDays));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function scoreRecipeAgainstPantry(recipe, pantry = [], soonDays = 3) {
  const keys = {};
  const expiring = {};
  for (const item of pantry) {
    if (!item) continue;
    const k = item.key || matchKey(item.name);
    keys[k] = true;
    const d = item.expires ? daysUntilISO(item.expires) : 999;
    if (d <= soonDays) expiring[k] = true;
  }
  const need = (recipe.ing || []).filter((i) => !i.s);
  let have = 0;
  let expiringHits = 0;
  const missing = [];
  for (const ing of need) {
    const k = ing.k || matchKey(ing.n);
    if (keys[k]) {
      have += 1;
      if (expiring[k]) expiringHits += 1;
    } else {
      missing.push(ing.n || k);
    }
  }
  const pct = need.length ? Math.round((have / need.length) * 100) : 100;
  const co2 = calcRecipeCO2(recipe);
  const nutr = calcRecipeNutrition(recipe);
  return {
    have,
    need: need.length,
    missing,
    expiringHits,
    pct,
    matchedAll: missing.length === 0,
    co2PerServingKg: co2.perServingKg,
    waterLPerServing: co2.waterLPerServing,
    kcal: nutr.kcal,
    nutr
  };
}

export function calcKitchenImpact(clientState = {}) {
  const { nutritionMap, recipes } = loadDatasets();
  const pantry = Array.isArray(clientState.pantry) ? clientState.pantry : [];
  const cookedIds = Array.isArray(clientState.cooked) ? clientState.cooked : [];
  const receiptCount = Number(clientState.receiptsCount) || 0;
  const soonDays = Number(clientState.soonDays) || 3;

  let expiringCount = 0;
  let expiredCount = 0;
  let pantryValueAed = 0;
  let pantryCo2AtRiskKg = 0;

  for (const item of pantry) {
    const k = item.key || matchKey(item.name);
    const info = nutritionMap[k] || { co2PerKg: 1.5, aedPerKg: 15, nu: [100, 3, 12, 3, 100, 400] };
    const price = Number(item.price) > 0 ? Number(item.price) : ((Number(item.qty) || 1) * (info.aedPerKg || 15) * 0.25);
    pantryValueAed += price;

    const d = item.expires ? daysUntilISO(item.expires) : 999;
    if (d < 0) expiredCount += 1;
    else if (d <= soonDays) {
      expiringCount += 1;
      const g = gramsOf({ k, u: item.unit || 'g' }, item.qty || 1, nutritionMap);
      pantryCo2AtRiskKg += (g / 1000) * (info.co2PerKg || 1.8);
    }
  }

  let savedMealsCo2Kg = Number(clientState.savedCo2Kg) || 0;
  let savedWaterL = Number(clientState.savedWaterL) || 0;
  let healthyCookedCount = 0;

  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  for (const rid of cookedIds) {
    const r = recipeMap.get(rid);
    if (!r) continue;
    const co2 = calcRecipeCO2(r, nutritionMap);
    // Household batch cooking prevents ~25% typical domestic ingredient spoilage vs ordering out
    savedMealsCo2Kg += Math.max(0.45, co2.totalKg * 0.35);
    savedWaterL += Math.round(co2.waterLPerServing * (r.serv || 2) * 0.25);
    if ((r.diet || []).includes('healthy') || r.cuisine === 'Healthy') healthyCookedCount += 1;
  }

  const savedItemsCount = Number(clientState.savedItems) || 0;
  savedMealsCo2Kg += savedItemsCount * 0.85;
  savedWaterL += savedItemsCount * 420;
  const greenReceiptsCo2Kg = receiptCount * 0.04; // ~40g CO2e paper/ink/transport saved per digital e-receipt
  const moneySavedAed = Math.round((savedItemsCount * 14 + cookedIds.length * 22 + receiptCount * 2) * 10) / 10;
  const healthyPct = cookedIds.length ? Math.round((healthyCookedCount / cookedIds.length) * 100) : 0;

  const totalCo2SavedKg = Math.round((savedMealsCo2Kg + greenReceiptsCo2Kg) * 100) / 100;
  const sustainabilityScore = Math.min(100, Math.round(
    35 + (savedItemsCount * 6) + (cookedIds.length * 5) + (receiptCount * 4) - (expiredCount * 8)
  ));

  return {
    totalCo2SavedKg,
    savedWaterL: Math.round(savedWaterL),
    moneySavedAed,
    pantryValueAed: Math.round(pantryValueAed * 10) / 10,
    pantryCo2AtRiskKg: Math.round(pantryCo2AtRiskKg * 100) / 100,
    expiringCount,
    expiredCount,
    cookedCount: cookedIds.length,
    healthyCookedCount,
    healthyPct,
    receiptCount,
    sustainabilityScore
  };
}

const USE_BY_KEYS = new Set([
  'chicken', 'beef', 'lamb', 'salmon', 'shrimp', 'milk', 'cream', 'yogurt', 'tofu', 'mascarpone', 'mozzarella'
]);

const FREEZER_180_KEYS = new Set([
  'chicken', 'beef', 'lamb', 'salmon', 'shrimp', 'spinach', 'broccoli', 'berries', 'banana', 'mango', 'carrot', 'pepper', 'coriander', 'mint', 'ginger'
]);

const FREEZER_90_KEYS = new Set([
  'pita', 'tortilla', 'kataifi', 'milk', 'butter', 'halloumi', 'mozzarella', 'parmesan', 'feta'
]);

const OPENED_CAN_KEYS = new Set([
  'chickpea', 'black-beans', 'tomato-can', 'coconut-milk', 'tuna', 'vine-leaves'
]);

const OPENED_DAIRY_7_KEYS = new Set([
  'yogurt', 'cream', 'feta', 'mozzarella', 'halloumi', 'mascarpone', 'tofu'
]);

const OPENED_PANTRY_180_KEYS = new Set([
  'rice', 'pasta', 'lentil', 'oats', 'flour', 'sugar', 'spice', 'chia', 'quinoa', 'bulgur', 'couscous', 'cocoa', 'coffee', 'dates', 'nuts', 'walnuts', 'olive-oil', 'soy-sauce', 'pomegranate', 'tahini', 'honey'
]);

export function defaultExpType(key, cat) {
  if (USE_BY_KEYS.has(key) || cat === 'Protein') return 'use-by';
  return 'best-before';
}

export function shelfDaysFor(key, loc = 'Fridge', opened = false, nutritionMapOverride) {
  const { nutritionMap } = nutritionMapOverride ? { nutritionMap: nutritionMapOverride } : loadDatasets();
  const base = Number(nutritionMap[key]?.shelfDays) || 14;

  if (loc === 'Freezer') {
    if (key === 'peas') return 240;
    if (FREEZER_180_KEYS.has(key)) return 180;
    if (FREEZER_90_KEYS.has(key)) return 90;
    return Math.max(base, 90);
  }

  if (opened) {
    if (OPENED_CAN_KEYS.has(key)) return 4;
    if (key === 'milk' || key === 'almond-milk') return 5;
    if (OPENED_DAIRY_7_KEYS.has(key)) return 7;
    if (OPENED_PANTRY_180_KEYS.has(key)) return Math.min(base, 180);
    return Math.min(base, 5);
  }

  if (loc === 'Pantry') {
    if (USE_BY_KEYS.has(key)) return 1;
    if (key === 'lemon') return 7;
    if (key === 'pita') return 4;
  } else if (loc === 'Fridge') {
    if (key === 'lemon') return 21;
    if (key === 'pita') return 7;
  }

  return base;
}

function gs1DateToISO(yymmdd) {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const year = 2000 + Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  let day = Number(yymmdd.slice(4, 6));
  if (month < 1 || month > 12) return '';
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day === 0) day = maxDay;
  if (day < 1 || day > maxDay) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseGS1Barcode(rawInput) {
  const s = String(rawInput || '').trim();
  if (!s) return null;

  let gtin = '';
  let ai = '';
  let rawDate = '';

  const pGtin = s.match(/\(01\)(\d{8,14})/);
  const p17 = s.match(/\(17\)(\d{6})/);
  const p15 = s.match(/\(15\)(\d{6})/);
  if (pGtin) gtin = pGtin[1];
  if (p17) { ai = '17'; rawDate = p17[1]; }
  else if (p15) { ai = '15'; rawDate = p15[1]; }

  if (!gtin) {
    const uGtin = s.match(/\/01\/(\d{8,14})/);
    const uDate = s.match(/(?:\/(17|15)\/|[\?&](17|15)=)(\d{6})/);
    if (uGtin) gtin = uGtin[1];
    if (uDate) { ai = uDate[1] || uDate[2]; rawDate = uDate[3]; }
  }

  if (!gtin) {
    const cleaned = s.replace(/\u001d/g, '|');
    const rMatch = cleaned.match(/^\|?01(\d{14})(?:\|?(17|15)(\d{6}))?/);
    if (rMatch) {
      gtin = rMatch[1];
      if (rMatch[2] && rMatch[3]) {
        ai = rMatch[2];
        rawDate = rMatch[3];
      } else {
        const dMatch = cleaned.slice(16).match(/(?:^|\|)(17|15)(\d{6})/);
        if (dMatch) { ai = dMatch[1]; rawDate = dMatch[2]; }
      }
    }
  }

  if (!gtin && !rawDate) return null;

  const expires = rawDate ? gs1DateToISO(rawDate) : '';
  const normalizedGtin = gtin.padStart(14, '0');
  const ean = normalizedGtin.startsWith('0') ? normalizedGtin.slice(1) : normalizedGtin;
  return {
    isGS1: true,
    gtin: normalizedGtin,
    ean,
    expires,
    expType: ai === '17' ? 'use-by' : 'best-before',
    rawDate
  };
}

function parseMeasure(measureStr, ingName) {
  const m = String(measureStr || '').trim();
  const numMatch = m.match(/^([\d./]+)\s*(.*)$/);
  let q = 100;
  let u = 'g';
  if (numMatch) {
    let raw = numMatch[1];
    if (raw.includes('/')) {
      const [a, b] = raw.split('/').map(Number);
      q = b ? (a / b) : 1;
    } else {
      q = Number(raw) || 1;
    }
    const unitRaw = (numMatch[2] || '').toLowerCase();
    if (unitRaw.includes('kg')) u = 'kg';
    else if (unitRaw.includes('g') && !unitRaw.includes('gal')) u = 'g';
    else if (unitRaw.includes('ml')) u = 'ml';
    else if (unitRaw.includes('tbsp') || unitRaw.includes('tablespoon')) u = 'tbsp';
    else if (unitRaw.includes('tsp') || unitRaw.includes('teaspoon')) u = 'tsp';
    else if (unitRaw.includes('cup')) { q = Math.round(q * 150); u = 'g'; }
    else if (unitRaw.includes('can')) u = 'can';
    else u = 'pcs';
  } else {
    const k = matchKey(ingName);
    q = k === 'spice' || k === 'garlic' ? 2 : 100;
    u = k === 'spice' ? 'tsp' : 'g';
  }
  if (q <= 0 || Number.isNaN(q)) q = 1;
  return { q: Math.round(q * 10) / 10, u };
}

export async function searchTheMealDB(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const endpoint = `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(q)}`;
  const res = await fetch(endpoint, { signal: AbortSignal.timeout(6500) });
  if (!res.ok) throw new Error(`TheMealDB HTTP ${res.status}`);
  const data = await res.json();
  const meals = Array.isArray(data.meals) ? data.meals : [];
  const { nutritionMap } = loadDatasets();

  return meals.slice(0, 12).map((meal) => {
    const ing = [];
    for (let i = 1; i <= 20; i += 1) {
      const name = String(meal[`strIngredient${i}`] || '').trim();
      const meas = String(meal[`strMeasure${i}`] || '').trim();
      if (!name) continue;
      const k = matchKey(name);
      const { q: qty, u } = parseMeasure(meas, name);
      ing.push({ k, n: name, q: qty, u, s: k === 'spice' });
    }
    const rawSteps = String(meal.strInstructions || '')
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 4);
    const area = meal.strArea || 'Global';
    const cat = meal.strCategory || 'Dinner';
    const isVeg = cat === 'Vegetarian' || cat === 'Vegan' || (meal.strTags || '').toLowerCase().includes('vegetarian');
    const diet = isVeg ? ['vegetarian'] : [];
    const recipe = {
      id: `ext-mealdb-${meal.idMeal}`,
      chef: 'c7',
      source: 'TheMealDB',
      sourceUrl: meal.strSource || meal.strYoutube || '',
      thumbUrl: meal.strMealThumb || '',
      name: meal.strMeal,
      nameAr: meal.strMeal,
      cuisine: area,
      meal: cat === 'Dessert' ? 'Dessert' : cat === 'Breakfast' ? 'Breakfast' : 'Dinner',
      time: Math.max(15, Math.min(60, rawSteps.length * 6 || 30)),
      serv: 4,
      diet,
      art: 'bowl',
      ing,
      steps: rawSteps.length ? rawSteps : ['Prepare all ingredients according to taste and serve warm.'],
      stepsAr: rawSteps.length ? rawSteps : ['حضّر جميع المكونات وقدّمها ساخنة.']
    };
    recipe.nutr = calcRecipeNutrition(recipe, nutritionMap);
    recipe.co2 = calcRecipeCO2(recipe, nutritionMap);
    return recipe;
  });
}
