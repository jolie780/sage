import { GoogleGenAI } from '@google/genai';
import {
  loadDatasets,
  readJsonBody,
  sendJson,
  getGeminiApiKey,
  matchKey,
  isoFromOffset,
  calcRecipeNutrition,
  calcRecipeCO2,
  scoreRecipeAgainstPantry,
  calcKitchenImpact,
  searchTheMealDB
} from './_lib/dataset.js';
import { guardApiRequest, sanitizeError } from './_lib/security.js';

const AGENT_TOOLS = [
  {
    type: 'function',
    name: 'inspect_pantry',
    description: 'Inspect the user pantry items, expiring ingredients, storage locations, and kitchen sustainability/health impact metrics.',
    parameters: {
      type: 'object',
      properties: {
        focus: {
          type: 'string',
          description: 'Optional focus: all, expiring, fridge, freezer, or impact'
        }
      }
    }
  },
  {
    type: 'function',
    name: 'find_recipes',
    description: 'Search curated Sage recipes scored against the user pantry with nutrition calories/macros and CO2e per serving.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Dish name, ingredient, or cuisine keyword' },
        chef: { type: 'string', description: 'Chef name or alias e.g. Gordon Ramsay, Nick DiGiovanni, Abu Julia, Burak, Abir, Manal, Jamie, Joshua' },
        healthyOnly: { type: 'boolean', description: 'Filter to healthy / good-for-body dishes' },
        vegetarianOnly: { type: 'boolean', description: 'Filter to vegetarian recipes' },
        maxTime: { type: 'number', description: 'Maximum cooking time in minutes' }
      }
    }
  },
  {
    type: 'function',
    name: 'analyze_nutrition_co2',
    description: 'Calculate USDA nutrition (kcal, protein, carbs, fat), Poore & Nemecek CO2e kg, freshwater L, and lower-carbon swap ideas for a recipe ID or ingredient list.',
    parameters: {
      type: 'object',
      properties: {
        recipeId: { type: 'string', description: 'Sage recipe ID such as r1, r17, h1' },
        ingredientsCsv: { type: 'string', description: 'Comma-separated ingredient names if no recipeId' }
      }
    }
  },
  {
    type: 'function',
    name: 'search_global_recipes',
    description: 'Search thousands of international dishes from the live TheMealDB open recipe API when user asks for global recipes beyond curated dishes.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'English dish or main ingredient search term' }
      },
      required: ['query']
    }
  },
  {
    type: 'function',
    name: 'add_pantry_items',
    description: 'Add one or more groceries directly into the user Sage pantry with automatic category, storage location, emoji, and shelf life.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              qty: { type: 'number' },
              unit: { type: 'string' },
              expiresDays: { type: 'number' }
            },
            required: ['name']
          }
        }
      },
      required: ['items']
    }
  },
  {
    type: 'function',
    name: 'add_shopping_items',
    description: 'Add items to the user Sage shopping list.',
    parameters: {
      type: 'object',
      properties: {
        items: {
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
      required: ['items']
    }
  },
  {
    type: 'function',
    name: 'plan_meal',
    description: 'Schedule a curated Sage recipe into the user weekly meal plan.',
    parameters: {
      type: 'object',
      properties: {
        recipeId: { type: 'string', description: 'Recipe ID e.g. h1, r18, r5' },
        dayOffset: { type: 'number', description: '0 for today, 1 for tomorrow, 2 for two days ahead, up to 6' },
        slot: { type: 'string', description: 'Breakfast, Lunch, or Dinner' }
      },
      required: ['recipeId']
    }
  }
];

function buildToolContext(context = {}) {
  const { recipes, chefs, nutritionMap } = loadDatasets();
  const pantry = Array.isArray(context.pantry) ? context.pantry : [];
  const soonDays = Number(context.soonDays) || 3;
  const external = Array.isArray(context.externalRecipes) ? context.externalRecipes : [];
  const allRecipes = [...recipes, ...external];
  const mutations = [];

  function runTool(name, args = {}) {
    if (name === 'inspect_pantry') {
      const impact = calcKitchenImpact({
        pantry,
        cooked: context.cooked || [],
        receiptsCount: context.receiptsCount || 0,
        savedItems: context.savedItems || 0,
        soonDays
      });
      const expiring = pantry
        .map((p) => {
          const d = p.expires ? Math.round((new Date(`${p.expires}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000) : 999;
          return { name: p.name, key: p.key || matchKey(p.name), qty: p.qty, unit: p.unit, loc: p.loc, daysLeft: d };
        })
        .filter((x) => x.daysLeft <= soonDays)
        .sort((a, b) => a.daysLeft - b.daysLeft);

      const items = pantry.slice(0, 40).map((p) => ({
        name: p.name,
        key: p.key || matchKey(p.name),
        qty: p.qty,
        unit: p.unit,
        loc: p.loc,
        expires: p.expires
      }));
      return { totalItems: pantry.length, expiringSoon: expiring, impact, items };
    }

    if (name === 'find_recipes') {
      const q = String(args.query || '').trim().toLowerCase();
      const chefQ = String(args.chef || '').trim().toLowerCase();
      const matchedChefs = chefQ
        ? chefs.filter((c) => `${c.name} ${c.nameAr} ${c.aliases}`.toLowerCase().includes(chefQ)).map((c) => c.id)
        : [];

      const scored = allRecipes
        .filter((r) => {
          if (args.healthyOnly && !(r.diet || []).includes('healthy') && r.cuisine !== 'Healthy') return false;
          if (args.vegetarianOnly && !(r.diet || []).includes('vegetarian')) return false;
          if (args.maxTime && Number(r.time) > Number(args.maxTime)) return false;
          if (matchedChefs.length && !matchedChefs.includes(r.chef)) return false;
          if (q) {
            const chef = chefs.find((c) => c.id === r.chef);
            const hay = [
              r.name, r.nameAr, r.cuisine, r.meal, r.benefit || '',
              chef ? `${chef.name} ${chef.aliases}` : '',
              ...(r.ing || []).map((i) => `${i.n} ${i.k}`)
            ].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((r) => {
          const s = scoreRecipeAgainstPantry(r, pantry, soonDays);
          const chef = chefs.find((c) => c.id === r.chef);
          return {
            id: r.id,
            name: r.name,
            nameAr: r.nameAr,
            chef: chef ? chef.name : 'Chef',
            cuisine: r.cuisine,
            meal: r.meal,
            time: r.time,
            diet: r.diet,
            benefit: r.benefit || '',
            pctMatch: s.pct,
            expiringHits: s.expiringHits,
            missing: s.missing,
            kcal: s.kcal,
            proteinG: s.nutr.p,
            co2PerServingKg: s.co2PerServingKg
          };
        })
        .sort((a, b) => (b.expiringHits - a.expiringHits) || (b.pctMatch - a.pctMatch) || (a.co2PerServingKg - b.co2PerServingKg));

      return { count: scored.length, recipes: scored.slice(0, 6) };
    }

    if (name === 'analyze_nutrition_co2') {
      if (args.recipeId) {
        const r = allRecipes.find((x) => x.id === args.recipeId);
        if (!r) return { error: `Recipe ${args.recipeId} not found` };
        const nutr = calcRecipeNutrition(r, nutritionMap);
        const co2 = calcRecipeCO2(r, nutritionMap);
        const swaps = (r.ing || [])
          .map((i) => nutritionMap[i.k] && nutritionMap[i.k].sub ? { ingredient: i.n, swap: nutritionMap[i.k].sub, co2PerKg: nutritionMap[i.k].co2PerKg } : null)
          .filter(Boolean);
        return { recipe: r.name, serv: r.serv, nutritionPerServing: nutr, co2, lowCarbonSwaps: swaps };
      }
      const names = String(args.ingredientsCsv || '').split(',').map((s) => s.trim()).filter(Boolean);
      const breakdown = names.map((nm) => {
        const k = matchKey(nm);
        const info = nutritionMap[k] || {};
        return {
          name: nm,
          key: k,
          co2PerKg: info.co2PerKg || 1.5,
          waterLPerKg: info.waterLPerKg || 1000,
          kcalPer100g: info.nu ? info.nu[0] : 100,
          swap: info.sub || ''
        };
      });
      return { ingredients: breakdown };
    }

    if (name === 'add_pantry_items') {
      const added = (args.items || []).slice(0, 12).map((raw) => {
        const k = matchKey(raw.name);
        const info = nutritionMap[k] || { cat: 'Pantry Staples', loc: 'Pantry', emoji: '🛒', shelfDays: 14 };
        const days = Number(raw.expiresDays) > 0 ? Number(raw.expiresDays) : (info.shelfDays || 14);
        const item = {
          name: raw.name,
          key: k,
          emoji: info.emoji || '🛒',
          qty: Number(raw.qty) > 0 ? Number(raw.qty) : 1,
          unit: raw.unit || 'pcs',
          cat: info.cat || 'Pantry Staples',
          loc: info.loc || 'Pantry',
          expires: isoFromOffset(days)
        };
        return item;
      });
      if (added.length) mutations.push({ type: 'add_pantry', items: added });
      return { addedCount: added.length, items: added };
    }

    if (name === 'add_shopping_items') {
      const added = (args.items || []).slice(0, 12).map((raw) => {
        const k = matchKey(raw.name);
        const info = nutritionMap[k] || { emoji: '🛒' };
        return {
          name: raw.name,
          key: k,
          emoji: info.emoji || '🛒',
          qty: Number(raw.qty) > 0 ? Number(raw.qty) : 1,
          unit: raw.unit || 'pcs'
        };
      });
      if (added.length) mutations.push({ type: 'add_list', items: added });
      return { addedCount: added.length, items: added };
    }

    if (name === 'plan_meal') {
      const r = allRecipes.find((x) => x.id === args.recipeId);
      if (!r) return { error: `Unknown recipe ID ${args.recipeId}` };
      const offset = Math.max(0, Math.min(6, Number(args.dayOffset) || 0));
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const dayKey = `d${d.getDay()}`;
      const slot = ['Breakfast', 'Lunch', 'Dinner'].includes(args.slot) ? args.slot : (r.meal === 'Breakfast' || r.meal === 'Lunch' ? r.meal : 'Dinner');
      mutations.push({ type: 'set_plan', dayKey, slot, recipeId: r.id, recipeName: r.name });
      return { planned: true, dayKey, slot, recipeId: r.id, recipeName: r.name };
    }

    return { error: `Unknown tool: ${name}` };
  }

  return { runTool, mutations };
}

async function runFallbackAgent({ message, lang, context }) {
  const isAr = lang === 'ar' || /[\u0600-\u06FF]/.test(message || '');
  const low = String(message || '').toLowerCase();
  const { runTool, mutations } = buildToolContext(context);
  const trace = [];

  const pantryInfo = runTool('inspect_pantry', {});
  trace.push({ tool: 'inspect_pantry', summary: `${pantryInfo.totalItems} pantry items, ${pantryInfo.expiringSoon.length} expiring soon` });

  // Intent: explicit global search
  if (low.includes('global') || low.includes('mealdb') || low.includes('internet') || low.includes('عالمي')) {
    const cleaned = low.replace(/global|mealdb|internet|search|find|recipes|عالمي|ابحث/g, '').trim() || 'pasta';
    try {
      const ext = await searchTheMealDB(cleaned);
      trace.push({ tool: 'search_global_recipes', summary: `${ext.length} global dishes` });
      if (ext.length) {
        const list = ext.slice(0, 3).map((r) => `• ${r.name} (${r.cuisine}, ${r.nutr.kcal} kcal, ${r.co2.perServingKg} kg CO2e)`).join('\n');
        return {
          mode: 'local-dataset-fallback',
          reply: isAr
            ? `نتائج البحث العالمي من TheMealDB لـ "${cleaned}":\n${list}`
            : `Live global dishes from TheMealDB for "${cleaned}":\n${list}`,
          toolTrace: trace,
          mutations
        };
      }
    } catch { /* fall through cleanly */ }
  }

  // Intent: healthy
  if (low.includes('health') || low.includes('صحي') || low.includes('calorie') || low.includes('protein') || low.includes('سعرات') || low.includes('بروتين')) {
    const res = runTool('find_recipes', { healthyOnly: true });
    trace.push({ tool: 'find_recipes', summary: `${res.recipes.length} healthy matches` });
    const lines = res.recipes.slice(0, 3).map((r) =>
      `• ${isAr ? r.nameAr : r.name} (${r.chef}) — ${r.kcal} kcal, ${r.proteinG}g protein, ${r.pctMatch}% pantry match`
    ).join('\n');
    return {
      mode: 'local-dataset-fallback',
      reply: isAr
        ? `أفضل الخيارات الصحية من مخزونك الآن:\n${lines}`
        : `Top healthy dishes scored against your pantry:\n${lines}`,
      toolTrace: trace,
      mutations
    };
  }

  // Intent: sustainability / CO2 / waste / expiring
  if (low.includes('co2') || low.includes('carbon') || low.includes('water') || low.includes('impact') || low.includes('كربون') || low.includes('بيئة') || low.includes('استدامة')) {
    const eco = runTool('find_recipes', { vegetarianOnly: true });
    trace.push({ tool: 'find_recipes', summary: `${eco.recipes.length} low-CO2 dishes` });
    const imp = pantryInfo.impact;
    const top = eco.recipes[0];
    return {
      mode: 'local-dataset-fallback',
      reply: isAr
        ? `أثر مطبخك الحالي: وفّرت ${imp.totalCo2SavedKg} كجم CO2e و${imp.savedWaterL} لتر ماء (درجة الاستدامة ${imp.sustainabilityScore}/100). أقل وجبة انبعاثاً الآن: ${top ? `${top.nameAr} (${top.co2PerServingKg} كجم CO2e للحصة)` : 'شوربة العدس'}.`
        : `Your kitchen impact right now: ${imp.totalCo2SavedKg} kg CO2e and ${imp.savedWaterL} L water saved (Sustainability Score ${imp.sustainabilityScore}/100). Lowest-carbon pantry match: ${top ? `${top.name} at ${top.co2PerServingKg} kg CO2e/serving` : 'Lentil soup'}.`,
      toolTrace: trace,
      mutations
    };
  }

  // Intent: specific chef or plate search
  const res = runTool('find_recipes', { query: low.length > 2 && !/what|cook|tonight|use|waste|expir|أطبخ|ماذا|قريب/.test(low) ? low : '' });
  trace.push({ tool: 'find_recipes', summary: `${res.recipes.length} scored dishes` });

  if (pantryInfo.expiringSoon.length && /what|cook|tonight|use|waste|expir|rescue|أطبخ|ماذا|قريب|انقاذ/.test(low)) {
    const expNames = pantryInfo.expiringSoon.slice(0, 3).map((e) => e.name).join(', ');
    const top = res.recipes.slice(0, 3).map((r) =>
      `• ${isAr ? r.nameAr : r.name} — ${r.pctMatch}% match, ${r.kcal} kcal, ${r.co2PerServingKg} kg CO2e`
    ).join('\n');
    return {
      mode: 'local-dataset-fallback',
      reply: isAr
        ? `مكونات تحتاج استخداماً سريعاً: ${expNames}.\nأفضل وصفات لإنقاذها الآن:\n${top}`
        : `Ingredients expiring soon: ${expNames}.\nTop rescue dishes using your pantry first:\n${top}`,
      toolTrace: trace,
      mutations
    };
  }

  if (res.recipes.length) {
    const top = res.recipes.slice(0, 3).map((r) =>
      `• ${isAr ? r.nameAr : r.name} (${r.chef}) — ${r.pctMatch}% ready, ${r.kcal} kcal, ${r.co2PerServingKg} kg CO2e`
    ).join('\n');
    return {
      mode: 'local-dataset-fallback',
      reply: isAr
        ? `بناءً على مخزونك (${pantryInfo.totalItems} عنصراً):\n${top}`
        : `Based on your ${pantryInfo.totalItems} pantry items:\n${top}`,
      toolTrace: trace,
      mutations
    };
  }

  return {
    mode: 'local-dataset-fallback',
    reply: isAr
      ? `لديك ${pantryInfo.totalItems} عنصراً في المخزون (${pantryInfo.expiringSoon.length} قريب الانتهاء). اسألني عن وصفة صحية أو خطة إنقاذ أو تحليل الكربون.`
      : `You have ${pantryInfo.totalItems} pantry items (${pantryInfo.expiringSoon.length} expiring soon). Ask me to rescue expiring items, build a healthy meal plan, or analyze recipe CO2e.`,
    toolTrace: trace,
    mutations
  };
}

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['POST'],
    bucket: 'agent',
    maxPerMin: 20,
    maxPerHour: 120,
    requirePasscode: true
  })) {
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, 128 * 1024);
  } catch (err) {
    return sendJson(res, 400, { error: sanitizeError(err, 'Invalid JSON body') });
  }

  const message = String(body.message || '').trim();
  if (!message) {
    return sendJson(res, 400, { error: 'Missing message' });
  }
  if (message.length > 1500) {
    return sendJson(res, 400, { error: 'Message exceeds 1500 character limit' });
  }

  const lang = body.lang === 'ar' ? 'ar' : 'en';
  const rawContext = body.context && typeof body.context === 'object' ? body.context : {};
  const context = {
    ...rawContext,
    pantry: Array.isArray(rawContext.pantry) ? rawContext.pantry.slice(0, 80) : []
  };
  const previousInteractionId = body.previousInteractionId || undefined;
  const apiKey = getGeminiApiKey();

  if (!apiKey) {
    const fallback = await runFallbackAgent({ message, lang, context });
    return sendJson(res, 200, { ...fallback, fallbackReason: 'No GEMINI_API_KEY configured' });
  }

  const { runTool, mutations } = buildToolContext(context);
  const toolTrace = [];

  const systemInstruction = [
    'You are Sage, an autonomous zero-waste kitchen, nutrition, and sustainability AI copilot powered by Gemini 4 Hydrogen.',
    'Always inspect the user pantry and real recipe/nutrition/CO2 datasets using your tools before making claims or citing numbers.',
    'If the user asks to add groceries, add shopping items, or plan meals, call the corresponding action tool (add_pantry_items, add_shopping_items, plan_meal) cleanly.',
    'Available curated chefs include Gordon Ramsay, Nick DiGiovanni, Chef Abu Julia, CZN Burak, Abir El Saghir, Manal Al Alem, Jamie Oliver, and Joshua Weissman.',
    'Respond concisely and helpfully in the same language as the user (English or Arabic). Do NOT use arrow characters anywhere in your response.'
  ].join(' ');

  try {
    const ai = new GoogleGenAI({ apiKey });
    let interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      system_instruction: systemInstruction,
      input: message,
      tools: AGENT_TOOLS,
      ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {})
    });

    let turn = 0;
    while (turn < 5) {
      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const calls = steps.filter((s) => s.type === 'function_call');
      if (!calls.length) break;

      const results = [];
      for (const call of calls) {
        let output;
        if (call.name === 'search_global_recipes') {
          try {
            const meals = await searchTheMealDB(call.arguments?.query || '');
            output = {
              count: meals.length,
              recipes: meals.slice(0, 6).map((m) => ({
                id: m.id,
                name: m.name,
                cuisine: m.cuisine,
                time: m.time,
                kcal: m.nutr.kcal,
                co2PerServingKg: m.co2.perServingKg,
                ingredientsCount: m.ing.length
              }))
            };
            toolTrace.push({ tool: call.name, summary: `${meals.length} external recipes` });
          } catch (err) {
            output = { error: sanitizeError(err, 'External recipe lookup unavailable'), recipes: [] };
            toolTrace.push({ tool: call.name, summary: 'lookup unavailable' });
          }
        } else {
          output = runTool(call.name, call.arguments || {});
          toolTrace.push({ tool: call.name, summary: 'executed' });
        }

        results.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: [{ type: 'text', text: JSON.stringify(output) }]
        });
      }

      interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: systemInstruction,
        tools: AGENT_TOOLS,
        previous_interaction_id: interaction.id,
        input: results
      });
      turn += 1;
    }

    const reply = String(interaction.output_text || '').trim()
      || (await runFallbackAgent({ message, lang, context })).reply;

    return sendJson(res, 200, {
      mode: 'gemini-4-hydrogen',
      interactionId: interaction.id,
      reply,
      toolTrace,
      mutations
    });
  } catch (err) {
    const fallback = await runFallbackAgent({ message, lang, context });
    return sendJson(res, 200, {
      ...fallback,
      fallbackReason: sanitizeError(err, 'AI service temporarily unavailable, running offline dataset mode')
    });
  }
}
