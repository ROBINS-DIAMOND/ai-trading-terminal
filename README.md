# AI Trading Terminal

Live AI trading terminal by **Robins Diamond** — meme coins, crypto, forex and commodities with real live prices, AI research picks (auto-select 4), balance-based trade sizing, a daily 12AM balance refresh with MAIN target ladder (50 → 75 → 100 → 125), right-side charts (1m–1d), new meme-coin post alerts with real/fake verification, 5 original copyright-free music tracks (LOFI LOVE, TRADING PULSE, PIANO DREAM, SYNTHWAVE NIGHT, DESI FUSION) with AUTO MIX, and a YouTube STREAM MODE.

## Live data (no API key needed)
- Meme coins: DexScreener public API + GeckoTerminal candles
- Crypto majors: Kraken public API
- Forex / commodities: Yahoo Finance chart API (browser CORS fallback via corsproxy.io)

## Standalone build notes
This GitHub/Vercel version runs fully in the browser. The trade ledger (balance, positions, decision log, watch coins, daily target cycles) is stored in **this browser's localStorage** — it is not shared between devices/visitors and does not sync with the Muse-hosted terminal. The daily 12AM IST balance refresh / new target unlock runs when the page is opened or while it stays open past midnight (there is no server cron in this static build), so opening the page on a new day unlocks that day's target. Real-money orders are never placed by the page: trade links open Jupiter/Uniswap/DexScreener where you sign in your own wallet.

## Rebuild
`bun install && bun run build` (builds `app.js` + `app.css` from `src/`).

**Not financial advice. Crypto/forex trading can lose all your money — do your own research.**
