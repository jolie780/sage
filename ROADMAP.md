# Sage 2.0 — Competition Roadmap & Product Architecture

**Sage 2.0** transforms everyday home kitchens into zero-waste, climate-conscious, and health-optimized ecosystems — combining **curated scientific nutrition & lifecycle carbon datasets**, **real-time computer vision & barcode recognition**, and an **autonomous tool-using AI Kitchen Copilot powered by Google Gemini 4 Hydrogen**.

---

## Core Value Proposition & Competition Edge

| Challenge | Traditional Recipe Apps | Sage 2.0 Solution |
| --- | --- | --- |
| Household Food Waste | Static shopping lists with no shelf-life awareness | **USDA FoodKeeper** expiry tracking + rescue-first recipe ranking & at-risk CO2e alerts |
| Carbon & Water Blindness | Zero environmental visibility per meal | Per-serving **kg CO2e** & **freshwater L** calculated from **Poore & Nemecek (2018, Science)** |
| Friction Entering Groceries | Slow manual typing only | **3-Way Capture**: Gemini 4 Hydrogen Camera Vision (Receipt / Fridge / Meal Plate), **Open Food Facts Barcode Lookup**, and Paperless **Go Green E-Receipts** |
| Passive Chatbots | Generic text replies with hallucinated recipes | **Autonomous Agent (`/api/agent`)** executing **7 real function tools** directly against pantry inventory, external APIs, and calendar planning |
| Health & Accessibility | Unbalanced recipes and tiny text while cooking | Dedicated **Healthy (`صحي`)** mode + **Hands-Free Voice Cook Mode** (EN & Arabic) + complete RTL bilingual UX |

---

## 4-Phase Development Roadmap

### Phase 1: Foundation & Scientific Datasets (Completed)
- **USDA FoodData Central Nutrition Dataset (`data/nutrition_co2_dataset.json`):** `72` canonical kitchen ingredients with per-100g kcal, protein, carbs, fat, piece/can conversion weights, and bilingual EN/AR storage/substitution tips.
- **Lifecycle Carbon & Water Dataset:** Poore & Nemecek (2018, *Science*) greenhouse gas (`co2PerKg`) and freshwater withdrawal (`waterLPerKg`) coefficients powering real-time CO2e & water badges across every recipe card and analytics chart.
- **Bilingual Culinary Knowledge Base (`data/recipes_dataset.json`):** `60` curated English & Arabic dishes (`5–7` detailed cooking steps each) across `8` renowned culinary styles (`Gordon Ramsay`, `Nick DiGiovanni`, `Chef Abu Julia`, `CZN Burak`, `Abir El Saghir`, `Manal Al Alem`, `Jamie Oliver`, `Joshua Weissman`), including `24` **Healthy (`صحي`)** dishes with nutritional benefit summaries.

### Phase 2: Multimodal Perception & Live Open APIs (Completed)
- **Camera AI Vision (`api/vision.js`):** Live `getUserMedia` camera capture and photo upload routed to **Gemini 4 Hydrogen** (`response_format` strict JSON schema) in three modes:
  1. **Receipt OCR:** Extracts store, total, currency, Go Green status, and individual grocery lines.
  2. **Fridge / Counter Inventory:** Detects raw produce, dairy, and proteins in open fridge frames with freshness estimates and shelf-life mapping.
  3. **Meal Plate Analyzer:** Identifies prepared dishes, estimates serving macros/calories & carbon footprint, and logs directly to nutrition tracking.
- **Live Barcode Scanner (`api/barcode.js`):** Browser `BarcodeDetector` camera capture plus manual/preset lookup against the live **Open Food Facts API v2**, retrieving product branding, images, **Nutri-Score (A–E)**, **Eco-Score**, macronutrients, and allergens.
- **Global Recipe Search (`api/recipes.js`):** Live search bridge to **TheMealDB Open Recipe API**, automatically translating ingredient strings into Sage macro + CO2e scores with one-tap **Save to My Kitchen**.
- **Paperless Go Green E-Receipts:** Drag-and-drop PDF/HTML/CSV/text parsing and store e-link import reducing thermal paper waste.

### Phase 3: Autonomous AI Copilot, SDG Impact & Hands-Free UX (Completed)
- **Gemini 4 Hydrogen Agent (`api/agent.js`):** Stateful multi-turn Interactions API (`ai.interactions.create`) equipped with **7 executable function-calling tools**:
  - `inspect_pantry` — real-time inventory, expiring items, value (AED), and at-risk CO2e
  - `find_recipes` — multi-factor pantry %, healthy, vegetarian, time, and chef scoring
  - `analyze_nutrition_co2` — USDA nutrition + Poore & Nemecek footprint + lower-carbon ingredient swaps
  - `search_global_recipes` — live TheMealDB discovery
  - `add_pantry_items` — autonomous pantry insertion (`add_pantry` UI mutation)
  - `add_shopping_items` — autonomous shopping gap insertion (`add_list` UI mutation)
  - `plan_meal` — autonomous weekly schedule booking (`set_plan` UI mutation)
  - Includes a deterministic **Dataset Fallback Engine** so live demos remain 100% responsive even without external API keys.
- **UN SDG Impact Dashboard (`Impact` view):** Visualizes Sustainability Score (`0–100`), prevented `CO2e kg` (plus driving-km equivalent), freshwater liters saved, AED savings, healthy meal %, Go Green receipt count, food category carbon comparison bars, and **UN SDG 2, 3, 12, and 13** alignment.
- **Hands-Free Voice Cook Mode:** Step-by-step Speech Synthesis read-aloud and continuous Web Speech API voice commands (*next, back, timer, read, finish*) in English and Arabic.

### Phase 4: Post-Competition Scale & Ecosystem Expansion
- **Cloud Persistence & Family Sync:** Multi-member household synchronization over PostgreSQL/Supabase with real-time shared shopping baskets.
- **Retail Loyalty E-Receipt Webhooks:** Automated EDI ingestion from regional supermarkets (`Carrefour`, `Spinneys`, `Lulu`) eliminating manual scans.
- **Adaptive Health Profiles:** Personalized daily macro, glycemic, sodium, and allergen guardrails synced with health wearables.
- **Progressive Web App (PWA) Push Reminders:** Proactive evening rescue notifications before produce expires.

---

## 5-Minute Competition Live Demo Script

1. **Hook & Today View (`1 min`):** Open the live Vercel deployment in Demo Kitchen mode. Point out the expiring items strip (`Spinach`, `Chicken`, `Cherry Tomatoes`) ranked at the top alongside real-time kcal & `kg CO2` tags. Switch briefly to Arabic (`العربية`) in Settings or Login to demonstrate full RTL localization.
2. **Real-World Capture (`1.5 min`):** Open **Scan Receipt**:
   - Click **Barcode**, run sample Nutella (`3017620422003`) or type any grocery EAN to pull live **Open Food Facts API v2** Nutri-Score, Eco-Score, and macros, then add it to the Pantry in one tap.
   - Switch to **Camera AI**, choose `Fridge / Items` or `Meal / Calories`, capture or upload a kitchen photo, and show structured **Gemini 4 Hydrogen** extraction flowing directly into Pantry Review.
3. **Autonomous AI Agent (`1 min`):** Open **Ask Sage**, ask *"Add 2 avocados and 500g quinoa to my pantry and suggest a low-CO2 healthy dinner tonight"*. Highlight the live tool-execution badges (`add_pantry_items`, `find_recipes`) and show how the pantry count and AI recommendation update immediately.
4. **Impact & Sustainability (`1 min`):** Open **Impact**, highlight the live Sustainability Score, prevented `CO2e kg`, freshwater savings, beef vs. lentil footprint chart, and **UN SDG 2 / 3 / 12 / 13** alignment.
5. **Voice Cook Mode (`30 sec`):** Launch **Start cooking** on *Grilled Salmon Quinoa Bowl* or *Vine Leaves Fatteh*, tap **Read step aloud**, and trigger **Voice commands** hands-free.
