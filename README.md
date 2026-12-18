# market-anz — MarketTree Quantum HUD

An interactive, full-stack global stock-market monitoring and equity research application centered around a live-updating **Market Tree** (squarified treemap) across **6 countries and exchanges** (`US NASDAQ/NYSE`, `India NSE`, `UK LSE`, `Japan TSE`, `Germany XETRA`, and `Hong Kong HKEX`), plus an **All Countries (`GLOBAL`)** view.

> **Research Disclaimer:** MarketTree Global Terminal is an independent research and monitoring tool. It does not provide personalized financial advice, claim to predict optimal buy/sell timing, or guarantee returns.

---

## Features

- **6-Country Multi-Exchange Workspace + Global Overview:** Switch between **All Countries (`GLOBAL`)**, **United States (`US`, USD, `America/New_York`)**, **India (`NSE`, INR, `Asia/Kolkata`)**, **United Kingdom (`LSE`, GBP, `Europe/London`)**, **Japan (`TSE`, JPY, `Asia/Tokyo`)**, **Germany (`XETRA`, EUR, `Europe/Berlin`)**, and **Hong Kong (`HKEX`, HKD, `Asia/Hong_Kong`)** with live local exchange clocks and `OPEN` / `EXT` / `CLOSED` session detection.
- **Interactive Market Tree & Table View:**
  - Group shares by **Sector**, **Industry**, or **Index**
  - Size tiles by **Market Capitalization**, **Traded Value**, or **Volume**
  - Color tiles by performance over **Today**, **1D**, **1W**, **1M**, or **1Y**
  - Click sector headers or quick chips to drill down (`Market → Sector → Share`), search (`/`), or switch to a semantic, sortable **Table View** (`T`)
  - Includes a **Colorblind-Safe (Blue/Orange)** palette toggle and directional symbols (`▲`, `▼`, `▬`)
- **Transparent Market Activity Rankings:** Most Active, Volume/Traded Value, Gainers & Losers, Near Day High/Low, Most Watched in App, Analyst Ratings (only when a named rating provider is active), and Buy/Sell Flow (honestly marked unavailable unless a licensed order-flow feed is connected).
- **Share Detail & Research Workspace:**
  - Price, currency, timestamp, and data feed status pill
  - Interactive Price + Volume SVG chart (`1D`, `1W`, `1M`, `1Y`) with optional Moving Average
  - Bid/Ask spread & recent trades (subject to provider permissions)
  - Company fundamentals, transparent **Measured Business & Liquidity Durability** breakdown (inspectable formula, weights, source, and raw figures), and **Momentum Context** (`RSI-14`, `20D SMA`)
  - Persistent **Watchlists**, **Research Notes**, and **Price / % Alerts** stored server-side in `.data/workspace.json`
- **Guided vs. Pro Experience Modes:** Toggle between plain-English guidance for beginners and high-density pro controls.

---

## Data Providers, Live vs. Delayed, & Licensing

API credentials are stored **strictly on the Node.js server** and are never exposed to the browser.

### 1. Demo Mode (Default when no API keys are configured)
- Uses `DemoMarketProvider` (`server/providers/demoProvider.ts`).
- Clearly labeled **`DEMO · SAMPLE DATA`** throughout the UI.
- Provides sample reference data with simulated ticks (pause/resume and fault-simulation controls are available inside the **Provider Status** dialog to inspect `disconnected`, `stale`, `rate_limited`, and `error` UI states).

### 2. Finnhub (`FINNHUB_API_KEY`)
- **Coverage:** Real-time US equities (`NASDAQ` & `NYSE`) via REST (`/quote`, `/stock/recommendation`) and WebSocket (`wss://ws.finnhub.io`).
- **Update Frequency:** Real-time trade ticks over WebSocket + periodic REST quote sync.
- **Rate Limits:** Free tier allows **60 REST API calls/minute**, up to **50 concurrent WebSocket symbols**, and a global cap of **30 calls/second**.
- **Licensing:** Free through Professional plans are licensed for **Personal Use** only. Commercial redistribution requires a Finnhub Enterprise license.
- **Unavailable fields on Free tier:** Level-1 NBBO Bid/Ask spread and buyer/seller aggressor order-flow imbalance are marked unavailable rather than fabricated.

### 3. Twelve Data (`TWELVE_DATA_API_KEY`)
- **Coverage:** Global equities including **US (`NASDAQ`/`NYSE`)** on the free Basic tier, and **India (`NSE`) / UK (`LSE`)** on paid Grow/Pro/Enterprise subscriptions.
- **Update Frequency:** Live for US equities; international exchanges may carry a **15-minute delay** or require paid exchange entitlements.
- **Rate Limits:** Free Basic tier includes **8 API credits/minute** and **800 requests/day** (1 credit per requested symbol).

---

## Setup & Running Locally

### Prerequisites
- Node.js 20+ (tested on Node 24)
- npm 10+

### Installation
```bash
npm install
```

### Configuration (Optional for Licensed Live Feeds)
Copy `.env.example` to `.env` and add your server-side API key:
```bash
cp .env.example .env
```
Edit `.env`:
```env
MARKET_DATA_PROVIDER=finnhub
FINNHUB_API_KEY=your_key_here
PORT=3000
```
If no API key is provided, the app starts cleanly in **Demo Mode (Sample Reference Data)**.

### Development Server
Starts the Express API + SSE server with Vite HMR on `http://localhost:3000`:
```bash
npm run dev
```

### Typecheck, Unit Tests, & Production Build
```bash
npm run typecheck
npm test
npm run build
npm start
```

---

## Deploying to Vercel (Phone & Cross-Device Access)

This repository includes [vercel.json](vercel.json) and a catch-all serverless API handler (`api/[...route].ts`) backed by `server/app.ts` so both the Vite React frontend (`dist/`) and Express `/api/*` routes run seamlessly on Vercel:

1. Import **`nishu90566-eng/market-anz`** on Vercel (or deploy directly via `npx vercel deploy`).
2. *(Optional)* In Vercel **Project Settings → Environment Variables**, add `MARKET_DATA_PROVIDER` plus `ALPACA_API_KEY` / `ALPACA_API_SECRET`, `FINNHUB_API_KEY`, or `TWELVE_DATA_API_KEY` to enable licensed live equity quotes (ECB FX & US SEC EDGAR 10-K filings run live with zero keys).
3. On Vercel serverless, filesystem writes to `process.cwd()` are disabled; workspace storage safely uses `/tmp` and in-memory fallback per instance.
