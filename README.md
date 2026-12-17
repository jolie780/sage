# Sage 2.0 — Zero-Waste AI Kitchen, Nutrition & Sustainability Copilot

**Sage 2.0** is a full-stack, bilingual (**English & Arabic RTL**) kitchen management web app built for zero-config free deployment on **Vercel**. It combines **real scientific nutrition and lifecycle carbon datasets**, **live external APIs (Open Food Facts & TheMealDB)**, **Camera AI Vision & Barcode Scanning**, and an **autonomous Google Gemini 4 Hydrogen AI Agent**.

For the multi-phase competition strategy and live 5-minute demo script, see [ROADMAP.md](./ROADMAP.md).

---

## Key Capabilities

- **Autonomous Gemini 4 Hydrogen AI Agent (`/api/agent`):** Stateful multi-turn assistant using `@google/genai` Interactions API with **7 real function tools** (`inspect_pantry`, `find_recipes`, `analyze_nutrition_co2`, `search_global_recipes`, `add_pantry_items`, `add_shopping_items`, `plan_meal`) that directly update your pantry, shopping list, and meal plan. Includes an automatic deterministic dataset fallback when offline or without an API key.
- **3-Way Smart Camera, Vision & Barcode Scanner (`Scan` view):**
  - **Camera AI (`/api/vision`):** Live webcam/mobile camera capture or photo upload analyzed by **Gemini 4 Hydrogen** structured JSON vision across four modes: `Fridge / Items`, `Receipt OCR`, `EXP Label`, and `Meal / Calories`.
  - **Cross-Browser Live Barcode & GS1 2D Lookup (`/api/barcode`):** iPhone & Android live viewfinder + photo fallback powered by `html5-qrcode` and **Open Food Facts API v2**, displaying brand info, Nutri-Score, Eco-Score, macros, allergens, CO2e estimates, and automatic **GS1 2D `(17)`/`(15)`** expiration date extraction.
  - **5-Layer Smart Expiry Engine:** Dynamic storage & opened shelf-life recalculation (`Fridge` vs `Freezer` vs `Opened`), **Use By** vs **Best Before** safety classification (`Exact` / `Visual AI` / `USDA Est.` badges), 1-tap `EXP Label` camera OCR (EN & Arabic dates), **GS1 2D** barcode parsing, and one-tap perishable rescue chips (`Freeze`, `Mark opened`, `Still fresh +3d`).
  - **Go Green E-Receipts:** Upload digital PDF, HTML, TXT, CSV, or receipt screenshots—or paste store e-receipt links—without wasting thermal paper.
- **Scientific Datasets (`/data/*.json`):**
  - **72 Ingredients (`data/nutrition_co2_dataset.json`):** USDA FoodData Central macros, USDA FoodKeeper shelf life, Poore & Nemecek (2018, *Science*) `kg CO2e/kg` & freshwater `L/kg`, bilingual tips, and eco swaps.
  - **60 Curated Bilingual Recipes (`data/recipes_dataset.json`):** Featuring `8` culinary styles (`Gordon Ramsay`, `Nick DiGiovanni`, `Chef Abu Julia`, `CZN Burak`, `Abir El Saghir`, `Manal Al Alem`, `Jamie Oliver`, `Joshua Weissman`), **Healthy (`صحي`)** filters (`24` healthy dishes), and detailed `5–7` step kitchen instructions.
- **Live Global Recipe Search (`/api/recipes`):** Search thousands of additional international recipes via **TheMealDB API**, automatically scored for USDA calories, pantry match `%`, and `kg CO2e/serving` with 1-tap saving to **My Kitchen**.
- **Sustainability & Health Impact Dashboard (`Impact` view):** Real-time Sustainability Score (`0–100`), prevented `CO2e kg` & equivalent driving km avoided, freshwater liters saved, AED money saved, expiring waste alerts, and **UN SDG 2, 3, 12, and 13** mapping.
- **Hands-Free Voice Cook Mode:** Step-by-step Speech Synthesis read-aloud and continuous voice commands (*next, back, timer, read, finish*) in English and Arabic.

---

## Project Architecture

```text
sage/
├── index.html                        # Bilingual EN/AR SPA (Garden & Espresso themes)
├── server.mjs                        # Zero-dependency local Node.js dev & API server
├── package.json                      # ESM config & @google/genai dependency
├── vercel.json                       # Clean URLs & cache headers for Vercel Hobby tier
├── .env.example                      # GEMINI_API_KEY & PORT template
├── ROADMAP.md                        # Competition roadmap & 5-min judge script
├── data/
│   ├── nutrition_co2_dataset.json    # 72 ingredients (USDA macros, FoodKeeper, CO2e, Water)
│   └── recipes_dataset.json          # 60 bilingual EN/AR recipes (5–7 steps) & 8 chef profiles
└── api/
    ├── _lib/dataset.js               # Shared dataset loader, macro/CO2 math & TheMealDB adapter
    ├── agent.js                      # Gemini 4 Hydrogen tool-calling agent + offline fallback
    ├── vision.js                     # Gemini 4 Hydrogen multimodal camera/receipt/meal analyzer
    ├── barcode.js                    # Open Food Facts API v2 live barcode lookup
    └── recipes.js                    # Curated + TheMealDB recipe search API
```

---

## Local Development

1. **Install dependencies:**
   ```powershell
   npm install
   ```
2. **Optional — Enable live Gemini 4 Hydrogen AI & Camera Vision:**
   - Get a free key from Google AI Studio (`aistudio.google.com/apikey`).
   - Copy `.env.example` to `.env` and set `GEMINI_API_KEY=your_key_here` (or paste your key inside **Settings > AI Copilot** in the browser UI).
   - *Note:* Barcode lookup, Global recipe search, Datasets, Impact Dashboard, Go Green E-Receipts, and Agent Dataset Fallback work **even with no API key**.
3. **Run the server:**
   ```powershell
   npm run dev
   ```
   Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser.

---

## Deploy Free to Vercel

1. Push your repository to GitHub (`git push -u origin main`).
2. Import the repository at [vercel.com/new](https://vercel.com/new) (Hobby tier is 100% free; zero build command or framework preset required).
3. In Vercel **Project Settings > Environment Variables**, add `GEMINI_API_KEY` (optional but unlocks live Camera Vision & full Gemini 4 Hydrogen Agent for all visitors).
4. Deploy — Vercel automatically serves `index.html`, `/data/*.json`, PWA assets, and all `/api/*` serverless functions.

---

## Using on Phones (iPhone & Android)

- **Install as a Mobile App (PWA):** Open your deployed HTTPS Vercel URL (`https://your-app.vercel.app`) in **iPhone Safari** (Share > *Add to Home Screen*) or **Android Chrome** (*Install app*). Sage launches full-screen offline-ready with your icons and keeps Cook Mode screens awake (`wakeLock`).
- **Live Camera & Barcode Scanning:** Deploy over **HTTPS** (free on Vercel) to enable live rear-camera video viewfinders on both iPhone and Android via `html5-qrcode`.
- **Same-Wi-Fi Local Testing:** Running `npm run dev` binds `0.0.0.0` and prints a `Sage 2.0 phone LAN: http://<LAN_IP>:3000` URL you can open on your phone. Note that mobile browsers restrict live video streaming on plain HTTP LAN URLs, so use **Take / upload photo** or **Scan barcode photo** when testing over local HTTP, and live camera streaming over Vercel HTTPS.
