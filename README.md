# Sage — Smart Kitchen, Pantry & Meal Planner

![Static Web App](https://img.shields.io/badge/App-Single--File%20HTML5-5E8C4A?style=flat-square)
![Languages](https://img.shields.io/badge/Languages-English%20%7C%20%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9%20RTL-33582E?style=flat-square)
![Privacy](https://img.shields.io/badge/Privacy-100%25%20Local%20Storage-453B38?style=flat-square)
![Deploy](https://img.shields.io/badge/Deploy-Vercel-000000?style=flat-square&logo=vercel)

**Cook what you have. Love what you make.**

**Sage** is a zero-dependency, offline-first kitchen companion that tracks pantry freshness, imports **Go Green** electronic receipts, matches your ingredients against curated chef & healthy (`صحي`) recipes with live calorie and macro calculation, plans your 7-day menu, and builds a smart gap-only shopping list — in both **English** and **Arabic (RTL)**.

---

## Key Features

### Smart Pantry & Freshness Tracking
- **Expiry Countdown & Rings:** Highlights items expiring soon (`Use these first`) with customizable warning windows and visual shelf-life rings.
- **Instant Organization:** Filter by category or freshness, search live, bulk-move between **Fridge**, **Pantry**, and **Freezer**, save custom filter views, and drag-and-drop custom order.
- **Built-in Storage Tips:** Practical preservation advice for ~40+ common produce, protein, dairy, and pantry items in both English and Arabic.

### Go Green Electronic Receipts
- **Paperless E-Receipt Import:** Upload digital receipts (`.pdf`, `.html`, `.txt`, `.csv`, `.json`, or receipt screenshots) via drag-and-drop or file picker, or paste a store e-receipt link/code.
- **Duplicate Guard:** Automatically checks incoming items against your pantry so items already at home are left unticked until you confirm.
- **Inline Review Editor:** Add or adjust items before adding them to your pantry and receipt history.

### Chefs, Global Plates & Healthy (`صحي`) Recipes
- **Follow Well-Known Chefs:** Includes **Gordon Ramsay**, **Nick DiGiovanni**, **Chef Abu Julia**, **CZN Burak**, **Abir El Saghir**, **Manal Al Alem**, **Jamie Oliver**, and **Joshua Weissman**.
- **Global, Middle Eastern & Comfort Classics:** Includes *Classic Beef Lasagna*, *Vine Leaves Fatteh (Warak Enab)*, *Grilled Spiced Kebab*, *Homemade Chicken Shawarma*, *Shish Tawook*, *Butter Chicken*, *Chicken Machboos*, *Spiced Chicken Biryani*, *Classic Tiramisu*, *Cheese Kunafa*, and more.
- **Dedicated Healthy (`صحي`) Filter:** Curated nutritious recipes good for the body (*Grilled Salmon Quinoa Bowl*, *Grilled Chicken & Avocado Salad*, *Mediterranean Quinoa & Chickpea Bowl*, *Chia Berry Protein Oats*, *Herb-Crusted Chicken & Broccoli Tray*, *Green Lentil & Spinach Detox Soup*, and wholesome classics) with body-health benefit notes.
- **Live Nutrition & Unit Switching:** Real-time kcal/serving, whole-batch totals, protein/carbs/fat macro bars, and one-tap switching between **grams/ml** and **cups/spoons**.
- **Step-by-Step Cook Mode:** Distraction-free cooking screen with built-in step timers, ingredient checklist, and automatic pantry deduction.
- **Custom Recipe Authoring:** Create, edit, and add photos to your own recipes with live nutrition calculation.

### 7-Day Meal Planner & Smart Gap Shopping List
- **Drag-and-Drop Week Grid:** Plan Breakfast, Lunch, and Dinner across all 7 days with a live daily calorie target bar (`1200–3200 kcal`) and one-click auto-fill options.
- **Gap-Only Shopping List:** Sends only the missing ingredients from recipes or your weekly plan to your trolley, and moves checked purchases straight back into your pantry.

### Ask Sage Assistant, Themes & Portability
- **Ask Sage:** Interactive kitchen assistant aware of your expiring items, followed chefs, calorie goals, healthy options, ingredient substitutions, and weekly plan.
- **Bilingual & Themed:** Instant switching between **English (LTR)** and **Arabic (RTL)**, plus **Garden** (light) and **Espresso** (dark) themes and custom logo upload.
- **100% Local & Portable:** All kitchen data stays in `localStorage` on your device. Download a self-contained `Sage.html` snapshot (with your logo, pantry, recipes, and meal plan baked in) or install to your phone home screen.

---

## Quick Start

### Run Locally
1. Download or clone this repository.
2. Double-click [`index.html`](./index.html) (or [`Sage.html`](./Sage.html)) to open Sage in any modern browser — no build step, server, or `npm install` required.

### Push Updates from PowerShell
```powershell
cd "C:\Users\jojo9\.gemini\antigravity\scratch\sage"
git add -A
git commit -m "Update Sage"
git push
```

### Deploy on Vercel
1. Go to [vercel.com/new](https://vercel.com/new) and sign in with GitHub.
2. Import your **`jolie780/Sage`** repository.
3. Leave **Framework Preset** as **Other** (static site, no build command needed) and click **Deploy**.
4. Vercel automatically deploys [`index.html`](./index.html) to a live `https://*.vercel.app` URL and updates on every `git push`.

---

## Repository Structure

| File | Description |
| :--- | :--- |
| [`index.html`](./index.html) | Web entry point for Vercel (identical standalone Sage app) |
| [`Sage.html`](./Sage.html) | Standalone single-file Sage application |
| [`README.md`](./README.md) | Project documentation and deployment guide |

---

## Tech Stack
- **Frontend:** Vanilla HTML5, CSS3 (custom properties, CSS Grid/Flexbox, RTL logical properties), ES5/ES6 JavaScript
- **Typography:** Google Fonts (*Fraunces*, *Manrope*, *Tajawal*, *Amiri*) with system font fallbacks
- **Audio & Graphics:** Web Audio API feedback tones, inline SVG artwork, Canvas image compression & dynamic app icon generation
- **Persistence:** Browser `localStorage` (`sage.v8` / `sage.assets.v8`) with self-contained HTML snapshot export
