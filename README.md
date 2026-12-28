# AI Trading Terminal

Live AI trading terminal by **Robins Diamond** — meme coins, crypto, forex and commodities with real live prices, AI research picks, a $20 challenge ledger, right-side charts (1m–1d), new meme-coin post alerts with real/fake verification, and a YouTube STREAM MODE.

## Live data (no API key needed)
- Meme coins: DexScreener public API + GeckoTerminal candles
- Crypto majors: Kraken public API
- Forex / commodities: Yahoo Finance chart API (browser CORS fallback via corsproxy.io)

## Standalone build notes
This GitHub/Vercel version runs fully in the browser. The trade ledger (balance, positions, decision log, watch coins) is stored in **this browser's localStorage** — it is not shared between devices/visitors and does not sync with the Muse-hosted terminal. Real-money orders are never placed by the page: trade links open Jupiter/Uniswap/DexScreener where you sign in your own wallet.

## Rebuild
`bun install && bun build src/main.tsx --minify --outdir dist && ./node_modules/.bin/tailwindcss -i src/theme.css -o dist/main.css --minify` then copy `dist/main.js`→`app.js`, `dist/main.css`→`app.css`.

**Not financial advice. Crypto/forex trading can lose all your money — do your own research.**
