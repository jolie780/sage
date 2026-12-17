import { GoogleGenAI } from '@google/genai';
import {
  loadDatasets,
  readJsonBody,
  sendJson,
  getGeminiApiKey,
  matchKey,
  isoFromOffset,
  defaultExpType
} from './_lib/dataset.js';
import { guardApiRequest, sanitizeError } from './_lib/security.js';

const SCHEMAS = {
  receipt: {
    type: 'object',
    properties: {
      store: { type: 'string' },
      currency: { type: 'string' },
      total: { type: 'number' },
      greenReceiptDetected: { type: 'boolean' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            qty: { type: 'number' },
            unit: { type: 'string' },
            price: { type: 'number' },
            shelfDaysEstimate: { type: 'number' }
          },
          required: ['name', 'qty', 'unit']
        }
      }
    },
    required: ['items']
  },
  fridge: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            qty: { type: 'number' },
            unit: { type: 'string' },
            freshness: { type: 'string', enum: ['fresh', 'use-soon', 'ripe'] },
            shelfDaysEstimate: { type: 'number' },
            storageTip: { type: 'string' }
          },
          required: ['name', 'qty', 'unit']
        }
      }
    },
    required: ['items']
  },
  meal: {
    type: 'object',
    properties: {
      dishName: { type: 'string' },
      cuisine: { type: 'string' },
      estimatedServings: { type: 'number' },
      kcalPerServing: { type: 'number' },
      proteinG: { type: 'number' },
      carbsG: { type: 'number' },
      fatG: { type: 'number' },
      co2KgEstimate: { type: 'number' },
      healthNote: { type: 'string' },
      ingredients: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            qty: { type: 'number' },
            unit: { type: 'string' }
          },
          required: ['name']
        }
      }
    },
    required: ['dishName', 'ingredients']
  },
  expiry: {
    type: 'object',
    properties: {
      found: { type: 'boolean' },
      dateISO: { type: 'string' },
      dateType: { type: 'string', enum: ['use-by', 'best-before'] },
      rawText: { type: 'string' },
      itemHint: { type: 'string' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] }
    },
    required: ['found']
  }
};

function getPrompt(mode, lang) {
  const isAr = lang === 'ar';
  if (mode === 'expiry') {
    return isAr
      ? 'اقرأ تاريخ الصلاحية أو الانتهاء المطبوع على عبوة الطعام بالعربية أو الإنجليزية (مثل EXP و BB و تاريخ الانتهاء و صالح لغاية). حوّل التاريخ إلى صيغة YYYY-MM-DD (ولو ظهر الشهر والسنة فقط استخدم آخر يوم في الشهر)، وحدد إن كان use-by (يستهلك قبل) أو best-before (يفضل قبل).'
      : 'Read the printed expiration, use-by, or best-before date on this food package label (handling EXP, BB, BBE, USE BY, BEST BEFORE, DD/MM/YYYY, MM/YY, and Arabic numerals). Return dateISO strictly in YYYY-MM-DD format (if only MM/YY is printed, use the last day of that month), classify dateType as use-by or best-before, include rawText printed on label, short itemHint, and confidence.';
  }
  if (mode === 'fridge') {
    return isAr
      ? 'حلل صورة الثلاجة أو المكونات الغذائية بدقة واستخرج كل عنصر غذائي واضح بالكمية التقريبية والوحدة وحالة النضج والأيام المتبقية.'
      : 'Analyze this fridge, pantry, or grocery photo accurately. Identify each visible food item with estimated qty, standard unit (pcs, g, ml, pack, bunch, can), freshness state (fresh, use-soon, ripe), and estimated remaining shelf days.';
  }
  if (mode === 'meal') {
    return isAr
      ? 'تعرف على الطبق في الصورة وقدّر المكونات والسعرات الحرارية والبروتين والكربوهيدرات والدهون والبصمة الكربونية مع نصيحة صحية قصيرة.'
      : 'Identify this prepared dish, estimate nutrition per serving (kcal, proteinG, carbsG, fatG), estimated CO2e kg, concise health note, and visible ingredients. Do not use arrow characters.';
  }
  return isAr
    ? 'استخرج أسطر الفاتورة الغذائية بدقة (اسم المتجر، العملة، الإجمالي، وهل هي فاتورة إلكترونية، وكل صنف غذائي بالكمية والوحدة والسعر).'
    : 'Extract all grocery line items from this receipt (store name, currency, total, whether it appears to be an e-receipt, and each food item with qty, unit, price, and shelfDaysEstimate). Ignore store headers/tax lines.';
}

function enrichItem(raw, nutritionMap, mode) {
  const key = matchKey(raw.name);
  const info = nutritionMap[key] || {};
  const shelfDays = Number(raw.shelfDaysEstimate) > 0
    ? Math.round(Number(raw.shelfDaysEstimate))
    : (raw.freshness === 'use-soon' ? 2 : (info.shelfDays || 10));
  const cat = info.cat || 'Pantry Staples';
  return {
    name: String(raw.name || 'Grocery item').trim(),
    key,
    emoji: info.emoji || '🛒',
    qty: Number(raw.qty) > 0 ? Number(raw.qty) : 1,
    unit: raw.unit || 'pcs',
    price: Number(raw.price) > 0 ? Math.round(Number(raw.price) * 100) / 100 : undefined,
    cat,
    loc: info.loc || 'Pantry',
    shelfDays,
    expires: isoFromOffset(shelfDays),
    expType: defaultExpType(key, cat),
    expConf: mode === 'fridge' ? 'visual' : 'estimated',
    co2PerKg: info.co2PerKg || 1.5,
    freshness: raw.freshness || 'fresh',
    storageTip: raw.storageTip || info.tip || ''
  };
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['POST'],
    bucket: 'vision',
    maxPerMin: 12,
    maxPerHour: 60,
    requirePasscode: true
  })) {
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, 4 * 1024 * 1024);
  } catch (err) {
    return sendJson(res, 400, { ok: false, error: sanitizeError(err, 'Invalid request payload') });
  }

  const mode = ['receipt', 'fridge', 'meal', 'expiry'].includes(body.mode) ? body.mode : 'fridge';
  const lang = body.lang === 'ar' ? 'ar' : 'en';
  const rawImage = String(body.imageBase64 || '').trim();
  if (!rawImage) {
    return sendJson(res, 400, { ok: false, error: 'Missing imageBase64' });
  }

  let declaredMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const dataUrlMatch = rawImage.match(/^data:([^;]+);base64,/i);
  if (dataUrlMatch) {
    const urlMime = dataUrlMatch[1].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(urlMime)) {
      return sendJson(res, 400, { ok: false, error: 'Unsupported image format. Only JPEG, PNG, and WebP are allowed.' });
    }
    if (!declaredMime) declaredMime = urlMime;
  }
  if (declaredMime && !ALLOWED_IMAGE_MIMES.has(declaredMime)) {
    return sendJson(res, 400, { ok: false, error: 'Unsupported image format. Only JPEG, PNG, and WebP are allowed.' });
  }

  const strippedBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '');
  if (!strippedBase64 || strippedBase64.length > 4 * 1024 * 1024) {
    return sendJson(res, 400, { ok: false, error: 'Invalid or oversized image data.' });
  }
  const mimeType = declaredMime || 'image/jpeg';

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return sendJson(res, 200, {
      ok: false,
      mode: 'gemini-key-missing',
      scanMode: mode,
      error: lang === 'ar'
        ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. أضفه في متغيرات البيئة في Vercel لتفعيل الرؤية الذكية بالكاميرا.'
        : 'GEMINI_API_KEY is not configured on the server. Set it in Vercel Environment Variables to enable live Gemini camera vision.',
      items: []
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: [
        { type: 'text', text: getPrompt(mode, lang) },
        { type: 'image', data: strippedBase64, mime_type: mimeType }
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCHEMAS[mode]
      }
    });

    const parsed = JSON.parse(interaction.output_text || '{}');
    const { nutritionMap } = loadDatasets();

    if (mode === 'expiry') {
      return sendJson(res, 200, {
        ok: true,
        model: 'gemini-4-hydrogen',
        scanMode: 'expiry',
        found: Boolean(parsed.found && parsed.dateISO),
        dateISO: String(parsed.dateISO || '').trim(),
        dateType: parsed.dateType === 'use-by' ? 'use-by' : 'best-before',
        rawText: String(parsed.rawText || '').trim(),
        itemHint: String(parsed.itemHint || '').trim(),
        confidence: parsed.confidence || 'medium'
      });
    }

    if (mode === 'meal') {
      const ingredients = (parsed.ingredients || []).map((ing) => enrichItem({ ...ing, qty: ing.qty || 1, unit: ing.unit || 'pcs' }, nutritionMap, mode));
      return sendJson(res, 200, {
        ok: true,
        model: 'gemini-4-hydrogen',
        scanMode: 'meal',
        dishName: parsed.dishName || 'Analyzed Dish',
        cuisine: parsed.cuisine || 'International',
        estimatedServings: parsed.estimatedServings || 1,
        kcalPerServing: Math.round(Number(parsed.kcalPerServing) || 0),
        proteinG: Math.round(Number(parsed.proteinG) || 0),
        carbsG: Math.round(Number(parsed.carbsG) || 0),
        fatG: Math.round(Number(parsed.fatG) || 0),
        co2KgEstimate: Math.round((Number(parsed.co2KgEstimate) || 1.2) * 100) / 100,
        healthNote: parsed.healthNote || '',
        items: ingredients
      });
    }

    const items = (parsed.items || []).map((it) => enrichItem(it, nutritionMap, mode));
    return sendJson(res, 200, {
      ok: true,
      model: 'gemini-4-hydrogen',
      scanMode: mode,
      store: parsed.store || (mode === 'receipt' ? 'Scanned Receipt' : 'Camera Scan'),
      currency: parsed.currency || 'AED',
      total: Number(parsed.total) || 0,
      greenReceiptDetected: Boolean(parsed.greenReceiptDetected),
      summary: parsed.summary || '',
      items
    });
  } catch (err) {
    return sendJson(res, 200, {
      ok: false,
      mode: 'vision-error',
      scanMode: mode,
      error: sanitizeError(err, 'Camera vision request failed'),
      items: []
    });
  }
}
