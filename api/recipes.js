import {
  loadDatasets,
  getQuery,
  sendJson,
  calcRecipeNutrition,
  calcRecipeCO2,
  searchTheMealDB
} from './_lib/dataset.js';
import { guardApiRequest, sanitizeError } from './_lib/security.js';

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['GET'],
    bucket: 'recipes',
    maxPerMin: 40,
    maxPerHour: 240,
    requirePasscode: false
  })) {
    return;
  }

  const query = getQuery(req);
  const q = String(query.get('q') || '').trim().slice(0, 100);
  const qLow = q.toLowerCase();
  const source = String(query.get('source') || 'all');
  const healthyOnly = query.get('healthy') === '1' || query.get('healthy') === 'true';

  const { recipes, chefs, nutritionMap } = loadDatasets();

  let curated = recipes
    .filter((r) => {
      if (healthyOnly && !(r.diet || []).includes('healthy') && r.cuisine !== 'Healthy') return false;
      if (!qLow) return true;
      const chef = chefs.find((c) => c.id === r.chef);
      const hay = [
        r.name, r.nameAr, r.cuisine, r.meal,
        chef ? `${chef.name} ${chef.aliases}` : '',
        ...(r.ing || []).map((i) => `${i.n} ${i.k}`)
      ].join(' ').toLowerCase();
      return hay.includes(qLow);
    })
    .map((r) => ({
      ...r,
      source: 'Sage Curated',
      nutr: calcRecipeNutrition(r, nutritionMap),
      co2: calcRecipeCO2(r, nutritionMap)
    }));

  let external = [];
  let externalError = '';
  if (q && source !== 'curated') {
    try {
      external = await searchTheMealDB(q);
      if (healthyOnly) {
        external = external.filter((r) => (r.nutr?.kcal || 999) <= 550);
      }
    } catch (err) {
      externalError = sanitizeError(err, 'External recipe search unavailable');
    }
  }

  if (source === 'mealdb') curated = [];

  return sendJson(res, 200, {
    ok: true,
    query: q,
    curatedCount: curated.length,
    externalCount: external.length,
    externalError: externalError || undefined,
    recipes: source === 'mealdb' ? external : [...curated, ...external]
  });
}
