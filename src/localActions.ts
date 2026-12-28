import { z } from "zod";
import { defineAction, asc, desc, eq, schema, type Ctx } from "./localDb";

const STARTING_BALANCE = 20;

/** The trading account is the owner's private terminal data: only the Space
 *  owner (or their Muse acting for them) may read or change it. Guests and
 *  shared viewers get live market data only. */
function isOwner(ctx: Ctx): boolean {
  return ctx.viewer?.isOwner === true;
}
const OWNER_ONLY = "Ye trading account sirf terminal owner ke liye hai, Sir — guest view mein sirf live real market data dikhta hai.";
const DEX_API = "https://api.dexscreener.com";

// Standalone build: Yahoo Finance blocks browser CORS, so retry via a public CORS proxy.
const _fetch = window.fetch.bind(window);
async function fetch(input: any, init?: any): Promise<Response> {
  try { return await _fetch(input, init); }
  catch (e) {
    const url = typeof input === "string" ? input : input.url;
    if (url && url.includes("query1.finance.yahoo.com") || url.includes("api.kraken.com"))
      return _fetch("https://corsproxy.io/?url=" + encodeURIComponent(url), init);
    throw e;
  }
}


/* ---------------- Real market data (DexScreener public API) ---------------- */

type DexPair = {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { symbol?: string };
  priceUsd?: string;
  txns?: Record<string, { buys?: number; sells?: number }>;
  volume?: Record<string, number>;
  priceChange?: Record<string, number>;
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  boosts?: { active?: number };
};

const tokenSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  address: z.string(),
  chain: z.string(),
  dex: z.string(),
  pairAddress: z.string(),
  pairUrl: z.string(),
  quoteSymbol: z.string(),
  priceUsd: z.number(),
  changeM5: z.number(),
  changeH1: z.number(),
  changeH6: z.number(),
  changeH24: z.number(),
  liquidityUsd: z.number(),
  volumeH24: z.number(),
  volumeH1: z.number(),
  marketCap: z.number(),
  fdv: z.number(),
  buysH1: z.number(),
  sellsH1: z.number(),
  buysH24: z.number(),
  sellsH24: z.number(),
  pairCreatedAt: z.number(),
  boosts: z.number(),
  // Source market timestamp (ms) when the feed provides one (Yahoo forex /
  // commodity). 0 = feed has no market clock; UI must not call a stale
  // weekend forex/commodity price "live" when this is old.
  marketTime: z.number(),
});
type RealToken = z.infer<typeof tokenSchema>;

function num(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : 0;
}

function safePairUrl(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && (u.hostname === "dexscreener.com" || u.hostname.endsWith(".dexscreener.com"))
      ? u.toString()
      : "";
  } catch {
    return "";
  }
}

function toToken(p: DexPair): RealToken | null {
  const address = p.baseToken?.address ?? "";
  const priceUsd = num(p.priceUsd);
  if (!address || priceUsd <= 0) return null;
  return {
    symbol: (p.baseToken?.symbol ?? "?").slice(0, 16),
    name: (p.baseToken?.name ?? "Unknown").slice(0, 60),
    address,
    chain: p.chainId ?? "unknown",
    dex: p.dexId ?? "dex",
    pairAddress: p.pairAddress ?? "",
    pairUrl: safePairUrl(p.url),
    quoteSymbol: p.quoteToken?.symbol ?? "",
    priceUsd,
    changeM5: num(p.priceChange?.m5),
    changeH1: num(p.priceChange?.h1),
    changeH6: num(p.priceChange?.h6),
    changeH24: num(p.priceChange?.h24),
    liquidityUsd: num(p.liquidity?.usd),
    volumeH24: num(p.volume?.h24),
    volumeH1: num(p.volume?.h1),
    marketCap: num(p.marketCap),
    fdv: num(p.fdv),
    buysH1: num(p.txns?.h1?.buys),
    sellsH1: num(p.txns?.h1?.sells),
    buysH24: num(p.txns?.h24?.buys),
    sellsH24: num(p.txns?.h24?.sells),
    pairCreatedAt: num(p.pairCreatedAt),
    boosts: num(p.boosts?.active),
    marketTime: 0,
  };
}

/** One row per contract address: keep its deepest-liquidity pair. */
function dedupe(pairs: DexPair[]): RealToken[] {
  const byAddress = new Map<string, RealToken>();
  for (const p of pairs) {
    const t = toToken(p);
    if (!t) continue;
    const key = `${t.chain}:${t.address.toLowerCase()}`;
    const prev = byAddress.get(key);
    if (!prev || t.liquidityUsd > prev.liquidityUsd) byAddress.set(key, t);
  }
  return [...byAddress.values()];
}

async function dexFetch(path: string): Promise<unknown> {
  const res = await fetch(`${DEX_API}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`DexScreener returned ${res.status}`);
  return res.json();
}

async function pairsForAddresses(addresses: string[]): Promise<RealToken[]> {
  const unique = [...new Set(addresses.filter(Boolean))].slice(0, 90);
  if (unique.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 30) chunks.push(unique.slice(i, i + 30));
  const results = await Promise.all(chunks.map(async (chunk) => {
    const data = (await dexFetch(`/latest/dex/tokens/${chunk.join(",")}`)) as { pairs?: DexPair[] | null };
    return data.pairs ?? [];
  }));
  // Sirf wahi pair rakho jisme manga gaya coin BASE token hai. Quote-side
  // pair aaya to uska base koi doosra coin hoga — wahi "galat coin ka data"
  // ban jata hai, isliye requested CA se match lazmi hai.
  const wanted = new Set(unique.map((a) => a.toLowerCase()));
  return dedupe(results.flat().filter(
    (p) => wanted.has((p.baseToken?.address ?? "").toLowerCase()),
  ));
}

/** Server-verified live price for a contract address (never trust a client price). */
async function liveTokenFor(address: string, chain: string): Promise<RealToken | null> {
  if (chain === "crypto" || chain === "forex" || chain === "commodity") {
    const tokens = await fetchAssetMarket(chain);
    return tokens.find((t) => t.address.toLowerCase() === address.toLowerCase()) ?? null;
  }
  const tokens = await pairsForAddresses([address]);
  // Exact CA match lazmi hai — pehle fallback mein koi bhi pehla coin uth
  // jata tha, matlab galat coin ke price par fill ho sakta tha. Chain di
  // gayi hai to chain bhi match honi chahiye (same CA alag chain par alag
  // coin/price hota hai).
  const matches = tokens.filter(
    (t) => t.address.toLowerCase() === address.toLowerCase() && (!chain || t.chain === chain),
  );
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0] ?? null;
}

async function dexListAddresses(path: string): Promise<string[]> {
  const list = (await dexFetch(path)) as Array<{ tokenAddress?: string }>;
  return (Array.isArray(list) ? list : []).map((x) => x.tokenAddress ?? "").filter(Boolean);
}

/* ---- New meme coin post alerts (verified profile research) ----
 * DexScreener token-profiles/latest = newest token profile POSTS: coin ne
 * apna profile + official links (website / X / Telegram / Discord) post
 * kiye hote hain. Notification research inhi links + live pair metrics
 * (liquidity, buys/sells, age) se banti hai. Link post hona account ke
 * asli hone ki guarantee nahi — UI link khol ke verify karne ko kehta hai. */

type DexProfile = {
  chainId?: string;
  tokenAddress?: string;
  description?: string;
  cto?: boolean;
  links?: Array<{ type?: string; label?: string; url?: string }>;
};

const profileLinkSchema = z.object({
  type: z.string(),
  label: z.string(),
  url: z.string(),
});
const memeAlertTokenSchema = tokenSchema.extend({
  profileLinks: z.array(profileLinkSchema),
  description: z.string(),
  cto: z.boolean(),
  boosted: z.boolean(),
});
type MemeAlertToken = z.infer<typeof memeAlertTokenSchema>;

function safeExternalUrl(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const LINK_LABELS: Record<string, string> = {
  website: "Website", twitter: "X / Twitter", "twitter-post": "X Post (account nahi)", telegram: "Telegram",
  discord: "Discord", tiktok: "TikTok", instagram: "Instagram",
  youtube: "YouTube", github: "GitHub", docs: "Docs",
};

let memeAlertCache: { at: number; tokens: MemeAlertToken[] } | null = null;

async function fetchNewMemeAlerts(): Promise<MemeAlertToken[]> {
  if (memeAlertCache && Date.now() - memeAlertCache.at < 10_000) return memeAlertCache.tokens;
  const [profilesRaw, boostsRaw] = await Promise.all([
    dexFetch("/token-profiles/latest/v1"),
    dexFetch("/token-boosts/latest/v1").catch(() => [] as unknown),
  ]);
  const profiles = (Array.isArray(profilesRaw) ? profilesRaw : []) as DexProfile[];
  const boostedAddrs = new Set(
    (Array.isArray(boostsRaw) ? boostsRaw : [])
      .map((x) => ((x as { tokenAddress?: string }).tokenAddress ?? "").toLowerCase())
      .filter(Boolean),
  );
  const fresh = profiles.filter((p) => p.tokenAddress && p.chainId).slice(0, 40);
  const pairs = await pairsForAddresses(fresh.map((p) => p.tokenAddress ?? ""));
  const byKey = new Map(pairs.map((t) => [`${t.chain}:${t.address.toLowerCase()}`, t]));
  const out: MemeAlertToken[] = [];
  const seen = new Set<string>();
  for (const p of fresh) {
    const key = `${p.chainId}:${(p.tokenAddress ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const token = byKey.get(key);
    if (!token) continue; // live pair/price nahi to research adhoora — skip
    const links: z.infer<typeof profileLinkSchema>[] = [];
    const linkSeen = new Set<string>();
    for (const l of p.links ?? []) {
      const url = safeExternalUrl(l.url);
      if (!url || linkSeen.has(url)) continue;
      linkSeen.add(url);
      const rawType = (l.type ?? l.label ?? "website").toLowerCase();
      // X status-post link account nahi hota — aksar kisi third-party ka
      // post hota hai. Account URL se alag pehchano taaki research mein
      // "X account posted" jhootha pass na mile.
      const isXPost = /\/(status|statuses)\//.test(url) || url.includes("/i/communities/");
      const type = (rawType.includes("twitter") || rawType === "x") && isXPost ? "twitter-post"
        : rawType.includes("twitter") || rawType === "x" ? "twitter"
        : rawType.includes("telegram") ? "telegram"
        : rawType.includes("discord") ? "discord"
        : rawType.includes("tiktok") ? "tiktok"
        : rawType.includes("instagram") ? "instagram"
        : rawType.includes("youtube") ? "youtube"
        : rawType.includes("github") ? "github"
        : "website";
      links.push({ type, label: LINK_LABELS[type] ?? "Website", url });
      if (links.length >= 6) break;
    }
    out.push({
      ...token,
      profileLinks: links,
      description: (p.description ?? "").slice(0, 240),
      cto: p.cto === true,
      boosted: boostedAddrs.has(token.address.toLowerCase()),
    });
  }
  memeAlertCache = { at: Date.now(), tokens: out };
  return out;
}

async function fetchMarket(mode: "trending" | "new" | "hot" | "search", query: string): Promise<RealToken[]> {
  if (mode === "search") {
    const q = query.trim();
    if (/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(q)) {
      return pairsForAddresses([q]);
    }
    const data = (await dexFetch(`/latest/dex/search?q=${encodeURIComponent(q)}`)) as { pairs?: DexPair[] | null };
    return dedupe(data.pairs ?? [])
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
      .slice(0, 30);
  }
  // Support more coins: trending merges top boosts + latest boosts + newest
  // profiles (up to ~60 live coins); hot = boosted coins; new = newest pairs.
  const paths = mode === "trending"
    ? ["/token-boosts/top/v1", "/token-boosts/latest/v1", "/token-profiles/latest/v1"]
    : mode === "hot"
      ? ["/token-boosts/top/v1", "/token-boosts/latest/v1"]
      : ["/token-profiles/latest/v1", "/token-boosts/latest/v1"];
  const lists = await Promise.all(paths.map((path) => dexListAddresses(path).catch(() => [] as string[])));
  const addresses = [...new Set(lists.flat())].slice(0, 75);
  const tokens = await pairsForAddresses(addresses);
  if (mode === "new") return tokens.sort((a, b) => b.pairCreatedAt - a.pairCreatedAt).slice(0, 60);
  // Trending/hot: mare hue / rugged coin hatao. Pehle 24h volume sort se
  // -97% gira hua, $1.6K liquidity wala dead coin sabse upar aa raha tha
  // kyunki uska purana 24h volume bada tha. Ab recent (1h) activity sort
  // hai aur dead coin filter hai: liquidity kam se kam $5K (pump.fun
  // bonding-curve coin ki liquidity 0 hoti hai, unke liye 1h volume dekho),
  // 24h mein -95% se zyada gira coin bahar.
  const alive = tokens.filter((t) =>
    t.changeH24 > -95
    && t.volumeH1 > 0
    && (t.liquidityUsd >= 5000 || (t.liquidityUsd === 0 && t.volumeH1 >= 5000)));
  const list = alive.length >= 8 ? alive : tokens;
  return list.sort((a, b) => b.volumeH1 - a.volumeH1).slice(0, 60);
}

/* -------- Crypto coins / Forex pairs / Commodities (real live prices) --------
 * Crypto majors: Kraken public ticker (one call, all pairs, no key).
 * Forex + commodities: Yahoo Finance chart API (price + hourly candles).
 * Both verified live from this machine on 2026-12-28. Tokens reuse the
 * RealToken shape: address = pair key (BTC / EURUSD / XAUUSD), chain =
 * asset class, pairAddress = chart key (Kraken pair / Yahoo symbol). */

type AssetClass = "crypto" | "forex" | "commodity";

const CRYPTO_DEFS: { pair: string; symbol: string; name: string }[] = [
  { pair: "XBTUSD", symbol: "BTC", name: "Bitcoin" },
  { pair: "ETHUSD", symbol: "ETH", name: "Ethereum" },
  { pair: "SOLUSD", symbol: "SOL", name: "Solana" },
  { pair: "XRPUSD", symbol: "XRP", name: "XRP" },
  { pair: "ADAUSD", symbol: "ADA", name: "Cardano" },
  { pair: "XDGUSD", symbol: "DOGE", name: "Dogecoin" },
  { pair: "LINKUSD", symbol: "LINK", name: "Chainlink" },
  { pair: "AVAXUSD", symbol: "AVAX", name: "Avalanche" },
  { pair: "DOTUSD", symbol: "DOT", name: "Polkadot" },
  { pair: "LTCUSD", symbol: "LTC", name: "Litecoin" },
  { pair: "BCHUSD", symbol: "BCH", name: "Bitcoin Cash" },
  { pair: "UNIUSD", symbol: "UNI", name: "Uniswap" },
  { pair: "NEARUSD", symbol: "NEAR", name: "NEAR Protocol" },
  { pair: "ATOMUSD", symbol: "ATOM", name: "Cosmos" },
  { pair: "FILUSD", symbol: "FIL", name: "Filecoin" },
  { pair: "ARBUSD", symbol: "ARB", name: "Arbitrum" },
  { pair: "OPUSD", symbol: "OP", name: "Optimism" },
  { pair: "INJUSD", symbol: "INJ", name: "Injective" },
];

const FOREX_DEFS: { yahoo: string; symbol: string; address: string; name: string }[] = [
  { yahoo: "EURUSD=X", symbol: "EUR/USD", address: "EURUSD", name: "Euro / US Dollar" },
  { yahoo: "GBPUSD=X", symbol: "GBP/USD", address: "GBPUSD", name: "British Pound / US Dollar" },
  { yahoo: "USDJPY=X", symbol: "USD/JPY", address: "USDJPY", name: "US Dollar / Japanese Yen" },
  { yahoo: "USDCHF=X", symbol: "USD/CHF", address: "USDCHF", name: "US Dollar / Swiss Franc" },
  { yahoo: "AUDUSD=X", symbol: "AUD/USD", address: "AUDUSD", name: "Australian Dollar / US Dollar" },
  { yahoo: "USDCAD=X", symbol: "USD/CAD", address: "USDCAD", name: "US Dollar / Canadian Dollar" },
  { yahoo: "NZDUSD=X", symbol: "NZD/USD", address: "NZDUSD", name: "New Zealand Dollar / US Dollar" },
  { yahoo: "EURGBP=X", symbol: "EUR/GBP", address: "EURGBP", name: "Euro / British Pound" },
  { yahoo: "USDINR=X", symbol: "USD/INR", address: "USDINR", name: "US Dollar / Indian Rupee" },
];

const COMMODITY_DEFS: { yahoo: string; symbol: string; address: string; name: string; tv: string; scale?: number }[] = [
  { yahoo: "GC=F", symbol: "GOLD", address: "XAUUSD", name: "Gold (COMEX futures)", tv: "XAUUSD" },
  { yahoo: "SI=F", symbol: "SILVER", address: "XAGUSD", name: "Silver (COMEX futures)", tv: "XAGUSD" },
  { yahoo: "CL=F", symbol: "WTI OIL", address: "USOIL", name: "Crude Oil WTI (NYMEX futures)", tv: "USOIL" },
  { yahoo: "BZ=F", symbol: "BRENT", address: "UKOIL", name: "Brent Crude (ICE futures)", tv: "UKOIL" },
  { yahoo: "NG=F", symbol: "NAT GAS", address: "NATGAS", name: "Natural Gas (NYMEX futures)", tv: "NATGAS" },
  { yahoo: "HG=F", symbol: "COPPER", address: "COPPER", name: "Copper (COMEX futures)", tv: "COPPER" },
  { yahoo: "PL=F", symbol: "PLATINUM", address: "XPTUSD", name: "Platinum (NYMEX futures)", tv: "XPTUSD" },
  { yahoo: "PA=F", symbol: "PALLADIUM", address: "XPDUSD", name: "Palladium (NYMEX futures)", tv: "XPDUSD" },
  { yahoo: "ZC=F", symbol: "CORN", address: "CORN", name: "Corn (CBOT futures, $/bushel)", tv: "CORN", scale: 0.01 },
  { yahoo: "ZW=F", symbol: "WHEAT", address: "WHEAT", name: "Wheat (CBOT futures, $/bushel)", tv: "WHEAT", scale: 0.01 },
];

const assetCache = new Map<string, { at: number; tokens: RealToken[] }>();
// 6s cache: live tick har 3s aata hai, purana 20s cache price ko frozen dikhata tha.
const ASSET_CACHE_MS = 6_000;

function blankToken(partial: Partial<RealToken> & Pick<RealToken, "symbol" | "name" | "address" | "chain" | "priceUsd">): RealToken {
  return {
    dex: "", pairAddress: "", pairUrl: "", quoteSymbol: "USD",
    changeM5: 0, changeH1: 0, changeH6: 0, changeH24: 0,
    liquidityUsd: 0, volumeH24: 0, volumeH1: 0, marketCap: 0, fdv: 0,
    buysH1: 0, sellsH1: 0, buysH24: 0, sellsH24: 0, pairCreatedAt: 0, boosts: 0,
    marketTime: 0,
    ...partial,
  };
}

type KrakenTicker = {
  c?: [string, string]; v?: [string, string]; h?: [string, string];
  l?: [string, string]; o?: string; t?: [number, number];
};

/* Kraken ticker sirf aaj ke din ka open deta hai — 1h/6h change usse nahi
 * banta, isliye pehle crypto par 1H/6H hamesha 0.0% dikh raha tha (galat
 * data) aur 24H asal mein "aaj UTC midnight se" tha. Ab asli rolling
 * 1h/6h/24h change Kraken 15m candles se banta hai, 4 minute cache ke
 * saath (18 pair, 6-6 ke batch mein; verified live 2026-12-28). */
type CryptoChanges = { h1: number; h6: number; h24: number };
let cryptoChangesCache: { at: number; bySymbol: Map<string, CryptoChanges> } | null = null;
const CRYPTO_CHANGES_TTL_MS = 4 * 60_000;

async function fetchCryptoChanges(): Promise<Map<string, CryptoChanges>> {
  if (cryptoChangesCache && Date.now() - cryptoChangesCache.at < CRYPTO_CHANGES_TTL_MS) {
    return cryptoChangesCache.bySymbol;
  }
  const bySymbol = new Map<string, CryptoChanges>();
  const pct = (now: number, ago: number | undefined) =>
    ago && ago > 0 ? ((now - ago) / ago) * 100 : 0;
  for (let i = 0; i < CRYPTO_DEFS.length; i += 6) {
    const batch = CRYPTO_DEFS.slice(i, i + 6);
    await Promise.all(batch.map(async (def) => {
      try {
        const res = await fetch(
          `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(def.pair)}&interval=15`,
          { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          result?: Record<string, Array<[number, string, string, string, string, string, string, number]> | number>;
        };
        const rows = Object.values(data.result ?? {}).find(Array.isArray) ?? [];
        const closes = rows.map((r) => num(r[4])).filter((c) => c > 0);
        const now = closes[closes.length - 1];
        if (!now) return;
        // 15m candles: 4 peeche ≈ 1h, 24 peeche ≈ 6h, 96 peeche ≈ 24h.
        bySymbol.set(def.symbol, {
          h1: pct(now, closes[closes.length - 1 - 4]),
          h6: pct(now, closes[closes.length - 1 - 24]),
          h24: pct(now, closes[closes.length - 1 - 96]),
        });
      } catch { /* purana cache / day-open fallback chalega */ }
    }));
  }
  if (bySymbol.size > 0) cryptoChangesCache = { at: Date.now(), bySymbol };
  return bySymbol.size > 0 ? bySymbol : (cryptoChangesCache?.bySymbol ?? bySymbol);
}

async function fetchCryptoMarket(): Promise<RealToken[]> {
  const pairs = CRYPTO_DEFS.map((d) => d.pair).join(",");
  const res = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${pairs}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Kraken returned ${res.status}`);
  const data = (await res.json()) as { result?: Record<string, KrakenTicker> };
  const bySymbol = new Map<string, KrakenTicker>();
  for (const [key, ticker] of Object.entries(data.result ?? {})) {
    // Kraken canonical keys: XXBTZUSD -> XBT, XETHZUSD -> ETH, SOLUSD -> SOL,
    // XDGUSD -> DOGE (legacy XDG altname).
    if (key.startsWith("XDG") || key.startsWith("XXDG")) {
      bySymbol.set("DOGE", ticker);
      continue;
    }
    const norm = key.replace(/ZUSD$/, "").replace(/USD$/, "").replace(/^X/, "");
    bySymbol.set(norm === "XBT" ? "BTC" : norm, ticker);
  }
  const changes = await fetchCryptoChanges().catch(() => new Map<string, CryptoChanges>());
  const tokens: RealToken[] = [];
  for (const def of CRYPTO_DEFS) {
    const t = bySymbol.get(def.symbol);
    const price = num(t?.c?.[0]);
    if (!t || price <= 0) continue;
    const open = num(t.o);
    const chg = changes.get(def.symbol);
    tokens.push(blankToken({
      symbol: def.symbol, name: def.name, address: def.symbol, chain: "crypto",
      dex: "Kraken", pairAddress: def.pair,
      pairUrl: `https://www.tradingview.com/symbols/${def.symbol}USD/`,
      priceUsd: price,
      // Asli rolling change candles se; candle na mile to hi day-open wala.
      changeH1: chg?.h1 ?? 0,
      changeH6: chg?.h6 ?? 0,
      changeH24: chg?.h24 ?? (open > 0 ? ((price - open) / open) * 100 : 0),
      volumeH24: num(t.v?.[1]) * price,
      buysH24: num(t.t?.[1]),
    }));
  }
  return tokens.sort((a, b) => b.volumeH24 - a.volumeH24);
}

type YahooResult = {
  meta?: {
    regularMarketPrice?: number; regularMarketChangePercent?: number;
    regularMarketTime?: number;
  };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      open?: Array<number | null>; high?: Array<number | null>;
      low?: Array<number | null>; close?: Array<number | null>;
      volume?: Array<number | null>;
    }>;
  };
};

async function yahooChart(symbol: string, interval: string, range: string): Promise<YahooResult | null> {
  const res = await fetch(
    `https://query2.finance.yahoo.com/v8/finance/chart/${symbol}?interval=${interval}&range=${range}`,
    {
      headers: {
        accept: "application/json",
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!res.ok) throw new Error(`Yahoo Finance returned ${res.status}`);
  const data = (await res.json()) as { chart?: { result?: YahooResult[] } };
  return data.chart?.result?.[0] ?? null;
}

function yahooCloses(r: YahooResult): { ts: number[]; close: number[]; volume: number[] } {
  const quote = r.indicators?.quote?.[0];
  const ts: number[] = []; const close: number[] = []; const volume: number[] = [];
  (r.timestamp ?? []).forEach((t, i) => {
    const c = quote?.close?.[i];
    if (typeof c === "number" && c > 0) {
      ts.push(t); close.push(c); volume.push(num(quote?.volume?.[i]));
    }
  });
  return { ts, close, volume };
}

function changeAgoPct(ts: number[], close: number[], hours: number): number {
  const lastTs = ts[ts.length - 1];
  const last = close[close.length - 1];
  if (lastTs === undefined || last === undefined) return 0;
  const target = lastTs - hours * 3600;
  let idx = -1;
  for (let i = ts.length - 1; i >= 0; i--) {
    if ((ts[i] ?? 0) <= target) { idx = i; break; }
  }
  const prev = idx >= 0 ? close[idx] : undefined;
  return prev && prev > 0 ? ((last - prev) / prev) * 100 : 0;
}

async function fetchYahooMarket(cls: "forex" | "commodity"): Promise<RealToken[]> {
  const defs = cls === "forex"
    ? FOREX_DEFS.map((d) => ({ ...d, tv: d.address, scale: 1 }))
    : COMMODITY_DEFS.map((d) => ({ ...d, scale: d.scale ?? 1 }));
  const results = await Promise.all(defs.map(async (def) => {
    try {
      const r = await yahooChart(def.yahoo, "60m", "5d");
      if (!r) return null;
      const { ts, close } = yahooCloses(r);
      // Corn/wheat futures quote in cents/bushel — scale to $/bushel.
      const rawPrice = num(r.meta?.regularMarketPrice) || (close[close.length - 1] ?? 0);
      const price = rawPrice * def.scale;
      if (price <= 0) return null;
      // Live price ko uske asli market time ke saath series ke end par jodo,
      // taaki 1h/6h/24h change abhi ke price se bane, purane candle close se nahi.
      const marketTime = num(r.meta?.regularMarketTime);
      if (marketTime > 0 && rawPrice > 0 && marketTime > (ts[ts.length - 1] ?? 0)) {
        ts.push(marketTime);
        close.push(rawPrice);
      }
      return blankToken({
        symbol: def.symbol, name: def.name, address: def.address, chain: cls,
        dex: "Yahoo Finance", pairAddress: def.yahoo,
        pairUrl: `https://www.tradingview.com/symbols/${def.tv}/`,
        priceUsd: price,
        changeH1: changeAgoPct(ts, close, 1),
        changeH6: changeAgoPct(ts, close, 6),
        // Asli rolling 24h change. Pehle Yahoo ka din-bhar wala
        // regularMarketChangePercent "24H" label par dikh raha tha — galat.
        changeH24: changeAgoPct(ts, close, 24),
        // Yahoo volume contracts ki ginti hai, dollar volume nahi — $ label
        // ke saath dikhana galat data tha, isliye 0 (UI $ volume nahi dikhayegi).
        volumeH24: 0,
        marketTime: marketTime > 0 ? marketTime * 1000 : 0,
      });
    } catch {
      return null;
    }
  }));
  return results.filter((t): t is RealToken => t !== null);
}

async function fetchAssetMarket(cls: AssetClass): Promise<RealToken[]> {
  const cached = assetCache.get(cls);
  if (cached && Date.now() - cached.at < ASSET_CACHE_MS) return cached.tokens;
  const tokens = cls === "crypto" ? await fetchCryptoMarket() : await fetchYahooMarket(cls);
  if (tokens.length > 0) { assetCache.set(cls, { at: Date.now(), tokens }); return tokens; }
  return cached?.tokens ?? tokens;
}

type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
const chartCache = new Map<string, { at: number; candles: Candle[] }>();

async function krakenCandles(pair: string, timeframe: string): Promise<Candle[]> {
  const interval: Record<string, number> = { "1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440 };
  const res = await fetch(
    `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${interval[timeframe] ?? 15}`,
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) },
  );
  if (!res.ok) throw new Error(`Kraken returned ${res.status}`);
  const data = (await res.json()) as {
    result?: Record<string, Array<[number, string, string, string, string, string, string, number]> | number>;
  };
  // result mein pair ke saath "last" timestamp bhi hota hai — array wali
  // value hi candles hai, pehli value par bharosa galat data de sakta hai.
  const rows = Object.values(data.result ?? {}).find(Array.isArray) ?? [];
  return rows
    .map((r) => ({ t: r[0], o: num(r[1]), h: num(r[2]), l: num(r[3]), c: num(r[4]), v: num(r[6]) }))
    .filter((c) => c.c > 0)
    .slice(-96);
}

function aggregateCandles(candles: Candle[], bucketSecs: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const bucket = Math.floor(c.t / bucketSecs) * bucketSecs;
    const last = out[out.length - 1];
    if (last && last.t === bucket) {
      last.h = Math.max(last.h, c.h);
      last.l = Math.min(last.l, c.l);
      last.c = c.c;
      last.v += c.v;
    } else {
      out.push({ t: bucket, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
    }
  }
  return out;
}

async function yahooCandles(symbol: string, timeframe: string): Promise<Candle[]> {
  const spec: Record<string, { interval: string; range: string }> = {
    "1m": { interval: "1m", range: "1d" },
    "5m": { interval: "5m", range: "1d" },
    "15m": { interval: "15m", range: "5d" },
    "1h": { interval: "60m", range: "1mo" },
    "4h": { interval: "60m", range: "3mo" },
    "1d": { interval: "1d", range: "1y" },
  };
  const s = spec[timeframe] ?? { interval: "15m", range: "5d" };
  const r = await yahooChart(symbol, s.interval, s.range);
  if (!r) return [];
  const quote = r.indicators?.quote?.[0];
  const candles: Candle[] = [];
  (r.timestamp ?? []).forEach((t, i) => {
    const o = quote?.open?.[i]; const h = quote?.high?.[i];
    const l = quote?.low?.[i]; const c = quote?.close?.[i];
    if (typeof o === "number" && typeof h === "number" && typeof l === "number" && typeof c === "number"
      && o > 0 && h > 0 && l > 0 && c > 0) {
      candles.push({ t, o, h, l, c, v: num(quote?.volume?.[i]) });
    }
  });
  candles.sort((a, b) => a.t - b.t);
  const shaped = timeframe === "4h" ? aggregateCandles(candles, 4 * 3600) : candles;
  const scale = symbol === "ZC=F" || symbol === "ZW=F" ? 0.01 : 1;
  return shaped.slice(-96).map((c) => scale === 1 ? c : { ...c, o: c.o * scale, h: c.h * scale, l: c.l * scale, c: c.c * scale });
}

async function assetCandles(chain: AssetClass, pairAddress: string, timeframe: string): Promise<Candle[]> {
  const key = `${chain}:${pairAddress}:${timeframe}`;
  const cached = chartCache.get(key);
  if (cached && Date.now() - cached.at < ASSET_CACHE_MS) return cached.candles;
  const candles = chain === "crypto"
    ? await krakenCandles(pairAddress, timeframe)
    : await yahooCandles(pairAddress, timeframe);
  if (candles.length > 0) { chartCache.set(key, { at: Date.now(), candles }); return candles; }
  return cached?.candles ?? candles;
}

/* ---------------- Trading account (real coins, real live prices) ---------------- */

async function ensureAccount(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.account).where(eq(schema.account.id, 1));
  const existing = rows[0];
  if (existing) return existing;
  const [created] = await db.insert(schema.account).values({ id: 1, balance: STARTING_BALANCE }).returning();
  if (!created) throw new Error("Could not create trading account");
  return created;
}

async function loadState(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const acct = await ensureAccount(ctx);
  const tradeRows = await db.select().from(schema.trades).orderBy(asc(schema.trades.id));
  const decisionRows = await db.select().from(schema.decisions).orderBy(desc(schema.decisions.id)).limit(60);

  const posMap = new Map<string, { symbol: string; name: string; address: string; chain: string; quantity: number; costUsd: number }>();
  for (const t of tradeRows) {
    const key = t.address ? `${t.chain}:${t.address.toLowerCase()}` : `sym:${t.symbol}`;
    const cur = posMap.get(key) ?? {
      symbol: t.symbol, name: t.name, address: t.address, chain: t.chain, quantity: 0, costUsd: 0,
    };
    if (t.side === "BUY") {
      cur.quantity += t.quantity;
      cur.costUsd += t.amountUsd;
    } else {
      const avg = cur.quantity > 0 ? cur.costUsd / cur.quantity : 0;
      cur.costUsd = Math.max(0, cur.costUsd - avg * t.quantity);
      cur.quantity = Math.max(0, cur.quantity - t.quantity);
    }
    posMap.set(key, cur);
  }
  const positions = [...posMap.values()]
    .filter((p) => p.quantity > 0.0000001)
    .map((p) => ({
      symbol: p.symbol,
      name: p.name,
      address: p.address,
      chain: p.chain,
      quantity: p.quantity,
      avgPrice: p.quantity > 0 ? p.costUsd / p.quantity : 0,
      costUsd: p.costUsd,
    }));

  return {
    isOwner: true,
    balance: acct.balance,
    startingBalance: STARTING_BALANCE,
    positions,
    trades: tradeRows.slice(-40).reverse().map((t) => ({
      id: t.id, symbol: t.symbol, name: t.name, address: t.address, chain: t.chain, side: t.side,
      amountUsd: t.amountUsd, price: t.price, quantity: t.quantity,
      createdAt: t.createdAt.toISOString(),
    })),
    decisions: decisionRows.map((d) => ({
      id: d.id, symbol: d.symbol, verdict: d.verdict, reason: d.reason,
      riskScore: d.riskScore, createdAt: d.createdAt.toISOString(),
    })),
  };
}

/* ---------------- Roz 12AM balance refresh + naya MAIN target unlock ----------------
 * Har raat 12:00 AM IST par live balance (cash + open positions ki live
 * value) snapshot hota hai aur usi balance ke hisaab se naya target
 * unlock hota hai — lekin target hamesha MAIN number par hota hai:
 * 50, 75, 100, 125, 150... (25 ki ladder). Balance x 2 ko sabse paas
 * wale main number par snap karte hain ($20 → $50, $25.47 → $50,
 * $37 → $75, $50 → $100, $62.50 → $125) — $50.94 jaisa odd target
 * kabhi nahi. Balance badha to target agli main seedhi par, ghata to
 * usi hisaab se — roz fresh challenge. Ek IST din mein ek hi unlock
 * (day_key unique); schedule (12AM cron) page band ho tab bhi unlock
 * kar deta hai, aur page khulne par getDailyCycle bhi naye din ka
 * unlock pakad leta hai. Purana odd target stored ho to wahi din main
 * number par theek ho jata hai. */
function mainTargetFor(balance: number): number {
  if (!(balance > 0)) return 50;
  let target = Math.max(50, Math.round((balance * 2) / 25) * 25);
  while (target <= balance) target += 25;
  return target;
}
function isMainTarget(target: number): boolean {
  return target >= 50 && target % 25 === 0;
}
function istDayKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function msToNextIstMidnight(now = Date.now()): number {
  const DAY = 86400000;
  const ist = now + 5.5 * 3600000; // IST = UTC+5:30, DST nahi hota
  return DAY - (ist % DAY);
}
async function liveEquity(ctx: Ctx): Promise<number> {
  const state = await loadState(ctx);
  const values = await Promise.all(state.positions.map(async (p) => {
    try {
      const tok = p.address ? await liveTokenFor(p.address, p.chain) : null;
      return tok && tok.priceUsd > 0 ? p.quantity * tok.priceUsd : p.costUsd;
    } catch {
      return p.costUsd;
    }
  }));
  return state.balance + values.reduce((s, v) => s + v, 0);
}
async function ensureDailyCycle(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const today = istDayKey();
  const existing = await db.select().from(schema.dailyCycles)
    .where(eq(schema.dailyCycles.dayKey, today));
  if (existing[0]) {
    /* Purana odd target (jaise $51) stored hai to aaj ka target abhi
     * main number (50/75/100/125) par theek kar do — focus main par. */
    if (!isMainTarget(existing[0].targetBalance)) {
      const fixedTarget = mainTargetFor(existing[0].startBalance);
      const [updated] = await db.update(schema.dailyCycles)
        .set({ targetBalance: fixedTarget })
        .where(eq(schema.dailyCycles.dayKey, today))
        .returning();
      if (updated) {
        ctx.invalidateQueries();
        return { cycle: updated, refreshed: true };
      }
    }
    return { cycle: existing[0], refreshed: false };
  }
  const startBalance = Math.round((await liveEquity(ctx)) * 100) / 100;
  const targetBalance = mainTargetFor(startBalance);
  const prevRows = await db.select().from(schema.dailyCycles)
    .orderBy(desc(schema.dailyCycles.id)).limit(1);
  const prev = prevRows[0];
  try {
    const [created] = await db.insert(schema.dailyCycles).values({
      dayKey: today,
      startBalance,
      targetBalance,
      prevDayKey: prev?.dayKey ?? "",
      prevStartBalance: prev?.startBalance ?? 0,
      prevEndBalance: prev ? startBalance : 0,
      prevTargetBalance: prev?.targetBalance ?? 0,
      prevTargetHit: prev && startBalance >= prev.targetBalance ? 1 : 0,
    }).returning();
    if (!created) throw new Error("daily cycle create failed");
    await db.insert(schema.decisions).values({
      symbol: "DAILY",
      verdict: "TARGET UNLOCK",
      reason: `12AM balance refresh: $${startBalance.toFixed(2)} se naya target $${targetBalance} unlock (MAIN target — 50/75/100/125 ladder)${prev ? `; kal ka target $${prev.targetBalance} ${startBalance >= prev.targetBalance ? "POORA" : "poora nahi hua"}` : ""}.`,
      riskScore: 0,
    });
    ctx.invalidateQueries();
    return { cycle: created, refreshed: true };
  } catch {
    const rows = await db.select().from(schema.dailyCycles)
      .where(eq(schema.dailyCycles.dayKey, today));
    if (rows[0]) return { cycle: rows[0], refreshed: false };
    throw new Error("12AM balance refresh nahi ho paya, Sir — dobara try karo.");
  }
}
const dailyResponse = z.object({
  isOwner: z.boolean(),
  dayKey: z.string(),
  startBalance: z.number(),
  targetBalance: z.number(),
  refreshed: z.boolean(),
  nextRefreshAt: z.string(),
  prevDayKey: z.string(),
  prevStartBalance: z.number(),
  prevEndBalance: z.number(),
  prevTargetBalance: z.number(),
  prevTargetHit: z.boolean(),
});
function dailyPayload(cycle: typeof schema.dailyCycles.$inferSelect, refreshed: boolean) {
  return {
    isOwner: true,
    dayKey: cycle.dayKey,
    startBalance: cycle.startBalance,
    targetBalance: cycle.targetBalance,
    refreshed,
    nextRefreshAt: new Date(Date.now() + msToNextIstMidnight()).toISOString(),
    prevDayKey: cycle.prevDayKey,
    prevStartBalance: cycle.prevStartBalance,
    prevEndBalance: cycle.prevEndBalance,
    prevTargetBalance: cycle.prevTargetBalance,
    prevTargetHit: cycle.prevTargetHit === 1,
  };
}

const stateResponse = z.object({
  isOwner: z.boolean(),
  balance: z.number(),
  startingBalance: z.number(),
  positions: z.array(z.object({
    symbol: z.string(), name: z.string(), address: z.string(), chain: z.string(),
    quantity: z.number(), avgPrice: z.number(), costUsd: z.number(),
  })),
  trades: z.array(z.object({
    id: z.number(), symbol: z.string(), name: z.string(), address: z.string(), chain: z.string(),
    side: z.enum(["BUY", "SELL"]), amountUsd: z.number(), price: z.number(),
    quantity: z.number(), createdAt: z.string(),
  })),
  decisions: z.array(z.object({
    id: z.number(), symbol: z.string(), verdict: z.string(), reason: z.string(),
    riskScore: z.number(), createdAt: z.string(),
  })),
});

const marketResponse = z.object({
  tokens: z.array(tokenSchema),
  fetchedAt: z.string(),
  error: z.string(),
});

export const Actions = {
  getMarket: defineAction({
    description: "Fetches live real token market data from DexScreener: trending coins (up to 60), newest pairs, hot boosted coins, or a search by name, symbol or contract address.",
    request: z.object({
      mode: z.enum(["trending", "new", "hot", "search"]),
      query: z.string().trim().max(120).default(""),
    }),
    response: marketResponse,
    async handler(_ctx, args): Promise<z.infer<typeof marketResponse>> {
      try {
        if (args.mode === "search" && !args.query) {
          return { tokens: [], fetchedAt: new Date().toISOString(), error: "Type a token name or paste a contract address." };
        }
        const tokens = await fetchMarket(args.mode, args.query);
        return {
          tokens,
          fetchedAt: new Date().toISOString(),
          error: tokens.length === 0 ? "No live pairs found for that search. Check the contract address and try again." : "",
        };
      } catch {
        return {
          tokens: [],
          fetchedAt: new Date().toISOString(),
          error: "Live market feed (DexScreener) could not be reached. Tap refresh to try again.",
        };
      }
    },
  }),

  getNewMemeAlerts: defineAction({
    description: "Fetches the newest meme coin profile posts from DexScreener (verified profile with official website/X/Telegram links) merged with live pair price, liquidity and buy/sell research data, newest first — for new-coin notifications.",
    request: z.object({}),
    response: z.object({
      tokens: z.array(memeAlertTokenSchema),
      fetchedAt: z.string(),
      error: z.string(),
    }),
    async handler(): Promise<{ tokens: MemeAlertToken[]; fetchedAt: string; error: string }> {
      try {
        const tokens = await fetchNewMemeAlerts();
        return {
          tokens,
          fetchedAt: new Date().toISOString(),
          error: tokens.length === 0 ? "Abhi koi naya meme coin post nahi aaya, Sir — feed live hai, naya aate hi notification aayega." : "",
        };
      } catch {
        return {
          tokens: memeAlertCache?.tokens ?? [],
          fetchedAt: new Date().toISOString(),
          error: "New meme coin feed (DexScreener) nahi aaya, Sir — auto retry chal raha hai.",
        };
      }
    },
  }),

  getAssetMarket: defineAction({
    description: "Fetches live real prices for an asset class: crypto coins from Kraken, forex pairs or commodities (gold, silver, oil, gas, copper) from Yahoo Finance.",
    request: z.object({ assetClass: z.enum(["crypto", "forex", "commodity"]) }),
    response: marketResponse,
    async handler(_ctx, args): Promise<z.infer<typeof marketResponse>> {
      try {
        const tokens = await fetchAssetMarket(args.assetClass);
        const label = args.assetClass === "crypto" ? "Crypto (Kraken)"
          : args.assetClass === "forex" ? "Forex (Yahoo Finance)" : "Commodity (Yahoo Finance)";
        return {
          tokens,
          fetchedAt: new Date().toISOString(),
          error: tokens.length === 0 ? `${label} live data nahi aaya, Sir — refresh karo.` : "",
        };
      } catch {
        return {
          tokens: [],
          fetchedAt: new Date().toISOString(),
          error: "Live market feed nahi aaya, Sir — refresh karke dobara try karo.",
        };
      }
    },
  }),

  getPrices: defineAction({
    description: "Fetches current live prices and full chartable token records for open positions across all asset classes: meme coins from DexScreener, crypto from Kraken, forex and commodities from Yahoo Finance.",
    request: z.object({
      items: z.array(z.object({
        address: z.string().trim().min(1).max(64),
        chain: z.string().trim().max(24).default(""),
      })).max(30),
    }),
    response: z.object({
      prices: z.array(z.object({ address: z.string(), chain: z.string(), priceUsd: z.number() })),
      // Poora token record bhi — traded coin trending list se bahar ho jaye
      // to bhi uska pairAddress/chart auto-rotation mein milta rahe.
      tokens: z.array(tokenSchema),
      fetchedAt: z.string(),
    }),
    async handler(_ctx, args) {
      const prices: { address: string; chain: string; priceUsd: number }[] = [];
      const tokens: RealToken[] = [];
      const dexAddrs = args.items
        .filter((i) => i.chain !== "crypto" && i.chain !== "forex" && i.chain !== "commodity")
        .map((i) => i.address);
      const [dexTokens, crypto, forex, commodity] = await Promise.all([
        dexAddrs.length > 0 ? pairsForAddresses(dexAddrs).catch(() => [] as RealToken[]) : Promise.resolve([] as RealToken[]),
        args.items.some((i) => i.chain === "crypto") ? fetchAssetMarket("crypto").catch(() => [] as RealToken[]) : Promise.resolve([] as RealToken[]),
        args.items.some((i) => i.chain === "forex") ? fetchAssetMarket("forex").catch(() => [] as RealToken[]) : Promise.resolve([] as RealToken[]),
        args.items.some((i) => i.chain === "commodity") ? fetchAssetMarket("commodity").catch(() => [] as RealToken[]) : Promise.resolve([] as RealToken[]),
      ]);
      // Sirf mange gaye asset ka price wapas karo, chain + address dono
      // match karke. Pehle poori class ki list jaati thi aur client sirf
      // address se map karta tha — same address doosri chain/class par
      // hua to galat coin ka price P&L mein ghus jata tha.
      const all = [...dexTokens, ...crypto, ...forex, ...commodity];
      for (const item of args.items) {
        const hit = all.find(
          (t) => t.address.toLowerCase() === item.address.toLowerCase()
            && (!item.chain || t.chain === item.chain),
        );
        if (hit) {
          prices.push({ address: hit.address, chain: hit.chain, priceUsd: hit.priceUsd });
          tokens.push(hit);
        }
      }
      return { prices, tokens, fetchedAt: new Date().toISOString() };
    },
  }),

  getState: defineAction({
    description: "Returns the $20 AI challenge balance, open live positions, recent real-price trades and AI decision log.",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx): Promise<z.infer<typeof stateResponse>> {
      if (!isOwner(ctx)) {
        return { isOwner: false, balance: 0, startingBalance: STARTING_BALANCE, positions: [], trades: [], decisions: [] };
      }
      return loadState(ctx);
    },
  }),

  getDailyCycle: defineAction({
    description: "Returns today's 12AM IST balance-refresh snapshot and the new MAIN target unlocked from that balance (50/75/100/125 ladder, balance x 2 snapped to the nearest main number), unlocking it first if a new IST day has started; includes yesterday's result and the next 12AM refresh time.",
    request: z.object({}),
    response: dailyResponse,
    async handler(ctx): Promise<z.infer<typeof dailyResponse>> {
      if (!isOwner(ctx)) {
        return {
          isOwner: false, dayKey: istDayKey(), startBalance: 0, targetBalance: 0,
          refreshed: false,
          nextRefreshAt: new Date(Date.now() + msToNextIstMidnight()).toISOString(),
          prevDayKey: "", prevStartBalance: 0, prevEndBalance: 0,
          prevTargetBalance: 0, prevTargetHit: false,
        };
      }
      const { cycle, refreshed } = await ensureDailyCycle(ctx);
      return dailyPayload(cycle, refreshed);
    },
  }),

  refreshDailyBalance: defineAction({
    description: "Runs the 12AM IST balance refresh: snapshots the live balance and unlocks the new day's MAIN target (50/75/100/125 ladder). Idempotent per IST day; scheduled daily at midnight IST and safe to call again.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), refreshed: z.boolean(), dayKey: z.string() }),
    async handler(ctx) {
      /* Schedule (cron) bina viewer ke chalta hai, isliye owner gate nahi —
       * ye action sirf din ka snapshot lock karta hai, balance wapas nahi
       * deta, aur ek din mein dobara chalane se kuch badalta nahi. */
      const { cycle, refreshed } = await ensureDailyCycle(ctx);
      return { ok: true, refreshed, dayKey: cycle.dayKey };
    },
  }),

  liveBuy: defineAction({
    description: "Buys a real token in the terminal ledger at its server-verified live DexScreener price and records the decision in the log. No wallet order is placed.",
    request: z.object({
      symbol: z.string().trim().min(1).max(16),
      name: z.string().trim().min(1).max(60),
      address: z.string().trim().min(1).max(64),
      chain: z.string().trim().min(1).max(24),
      amountUsd: z.number().positive().max(100000),
      price: z.number().positive(),
      riskScore: z.number().int().min(0).max(100),
      reason: z.string().trim().min(1).max(400),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      const acct = await ensureAccount(ctx);
      if (args.amountUsd > acct.balance) {
        return { ok: false, message: `Cash kam hai, Sir — available $${acct.balance.toFixed(2)}.` };
      }
      const live = await liveTokenFor(args.address, args.chain).catch(() => null);
      if (!live) {
        return { ok: false, message: "Live price verify nahi hua, Sir — DexScreener se price nahi mila. Refresh karke dobara try karo." };
      }
      const quantity = args.amountUsd / live.priceUsd;
      await db.batch([
        db.update(schema.account).set({ balance: acct.balance - args.amountUsd }).where(eq(schema.account.id, 1)),
        db.insert(schema.trades).values({
          symbol: args.symbol, name: args.name, address: args.address, chain: args.chain, side: "BUY",
          amountUsd: args.amountUsd, price: live.priceUsd, quantity,
        }),
        db.insert(schema.decisions).values({
          symbol: args.symbol, verdict: "LIVE BUY", reason: args.reason, riskScore: args.riskScore,
        }),
      ]);
      ctx.invalidateQueries();
      return { ok: true, message: `REAL PRICE FILL, Sir — $${args.amountUsd.toFixed(2)} ka ${args.symbol} buy hua verified live price $${live.priceUsd} par.` };
    },
  }),

  liveSellAll: defineAction({
    description: "Sells the entire open position in a token in the terminal ledger at its current server-verified live price. No wallet order is placed.",
    request: z.object({
      address: z.string().trim().max(64).default(""),
      symbol: z.string().trim().min(1).max(16),
      price: z.number().positive(),
      riskScore: z.number().int().min(0).max(100),
      reason: z.string().trim().max(400).default(""),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      const state = await loadState(ctx);
      const pos = args.address
        ? state.positions.find((p) => p.address.toLowerCase() === args.address.toLowerCase())
        : state.positions.find((p) => p.symbol === args.symbol && !p.address);
      if (!pos) return { ok: false, message: `No open position in ${args.symbol}, Sir.` };
      let sellPrice = args.price;
      if (pos.address) {
        const live = await liveTokenFor(pos.address, pos.chain).catch(() => null);
        if (!live) {
          return { ok: false, message: "Live price verify nahi hua, Sir — sell roka gaya. Refresh karke dobara try karo." };
        }
        sellPrice = live.priceUsd;
      }
      const proceeds = pos.quantity * sellPrice;
      const pnl = proceeds - pos.costUsd;
      await db.batch([
        db.update(schema.account).set({ balance: state.balance + proceeds }).where(eq(schema.account.id, 1)),
        db.insert(schema.trades).values({
          symbol: pos.symbol, name: pos.name, address: pos.address, chain: pos.chain, side: "SELL",
          amountUsd: proceeds, price: sellPrice, quantity: pos.quantity,
        }),
        db.insert(schema.decisions).values({
          symbol: pos.symbol, verdict: "LIVE SELL",
          reason: args.reason || `Closed position at real live price for $${proceeds.toFixed(2)} (${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} live P&L). CA ${pos.address || "n/a"}`,
          riskScore: args.riskScore,
        }),
      ]);
      ctx.invalidateQueries();
      return { ok: true, message: `REAL PRICE SELL, Sir — ${pos.symbol} $${proceeds.toFixed(2)} par band hua (${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)}).` };
    },
  }),

  logDecision: defineAction({
    description: "Records an AI scanner verdict in the decision log without trading.",
    request: z.object({
      symbol: z.string().trim().min(1).max(16),
      verdict: z.string().trim().min(1).max(40),
      reason: z.string().trim().min(1).max(400),
      riskScore: z.number().int().min(0).max(100),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      await db.insert(schema.decisions).values({
        symbol: args.symbol, verdict: args.verdict, reason: args.reason, riskScore: args.riskScore,
      });
      ctx.invalidateQueries();
      return { ok: true, message: `${args.symbol} verdict saved to decision log.` };
    },
  }),

  startAiLiveTrade: defineAction({
    description: "Starts the $20 AI real challenge (optional fresh reset to $20) and buys the AI-researched real token in the terminal ledger at its server-verified live DexScreener price, logging the research reason.",
    request: z.object({
      symbol: z.string().trim().min(1).max(16),
      name: z.string().trim().min(1).max(60),
      address: z.string().trim().min(1).max(64),
      chain: z.string().trim().min(1).max(24),
      amountUsd: z.number().positive().max(100000),
      riskScore: z.number().int().min(0).max(100),
      reason: z.string().trim().min(1).max(400),
      resetTo20: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      const acct = await ensureAccount(ctx);
      const cash = args.resetTo20 ? STARTING_BALANCE : acct.balance;
      if (args.amountUsd > cash) {
        return { ok: false, message: `Cash kam hai, Sir — available $${cash.toFixed(2)}. Chhota amount chuno ya $20 challenge restart karo.` };
      }
      const live = await liveTokenFor(args.address, args.chain).catch(() => null);
      if (!live) {
        return { ok: false, message: "AI trade roka gaya, Sir — coin ka live price DexScreener se verify nahi hua. Refresh karke dobara research chalao." };
      }
      const quantity = args.amountUsd / live.priceUsd;
      const statements = [
        ...(args.resetTo20 ? [db.delete(schema.trades), db.delete(schema.decisions)] : []),
        db.update(schema.account).set({ balance: cash - args.amountUsd }).where(eq(schema.account.id, 1)),
        db.insert(schema.trades).values({
          symbol: live.symbol, name: live.name, address: live.address, chain: live.chain, side: "BUY" as const,
          amountUsd: args.amountUsd, price: live.priceUsd, quantity,
        }),
        db.insert(schema.decisions).values({
          symbol: live.symbol, verdict: "AI LIVE BUY", reason: args.reason, riskScore: args.riskScore,
        }),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      return {
        ok: true,
        message: `AI LIVE TRADE ON, Sir — $${args.amountUsd.toFixed(2)} se ${live.symbol} real coin buy hua verified live price par. Cash bacha $${(cash - args.amountUsd).toFixed(2)}. P&L live panel mein dikh raha hai.`,
      };
    },
  }),

  startAiMultiTrade: defineAction({
    description: "Automatically buys 2 or more AI-researched real tokens at once in the terminal ledger (budget split across them), each fill verified server-side at its live DexScreener price, logging every research reason. No wallet order is placed.",
    request: z.object({
      picks: z.array(z.object({
        symbol: z.string().trim().min(1).max(16),
        name: z.string().trim().min(1).max(60),
        address: z.string().trim().min(1).max(64),
        chain: z.string().trim().min(1).max(24),
        amountUsd: z.number().positive().max(100000),
        riskScore: z.number().int().min(0).max(100),
        reason: z.string().trim().min(1).max(400),
      })).min(1).max(4),
      resetTo20: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      const acct = await ensureAccount(ctx);
      const cash = args.resetTo20 ? STARTING_BALANCE : acct.balance;
      const seen = new Set<string>();
      const uniquePicks = args.picks.filter((pick) => {
        const key = pick.address.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const total = uniquePicks.reduce((sum, pick) => sum + pick.amountUsd, 0);
      if (total > cash + 0.001) {
        return { ok: false, message: `Cash kam hai, Sir — available $${cash.toFixed(2)}, chahiye $${total.toFixed(2)}. Chhota budget chuno ya $20 challenge restart karo.` };
      }
      // Verify every coin's live price first; only verified coins trade.
      const verified = await Promise.all(uniquePicks.map(async (pick) => ({
        pick,
        live: await liveTokenFor(pick.address, pick.chain).catch(() => null),
      })));
      const good = verified.filter((v) => v.live !== null);
      if (good.length === 0) {
        return { ok: false, message: "AI multi-trade roka gaya, Sir — kisi coin ka live price DexScreener se verify nahi hua. Refresh karke dobara research chalao." };
      }
      const spent = good.reduce((sum, v) => sum + v.pick.amountUsd, 0);
      const statements = [
        ...(args.resetTo20 ? [db.delete(schema.trades), db.delete(schema.decisions)] : []),
        db.update(schema.account).set({ balance: cash - spent }).where(eq(schema.account.id, 1)),
        ...good.flatMap((v) => {
          const live = v.live as NonNullable<typeof v.live>;
          return [
            db.insert(schema.trades).values({
              symbol: live.symbol, name: live.name, address: live.address, chain: live.chain, side: "BUY" as const,
              amountUsd: v.pick.amountUsd, price: live.priceUsd, quantity: v.pick.amountUsd / live.priceUsd,
            }),
            db.insert(schema.decisions).values({
              symbol: live.symbol, verdict: "AI AUTO BUY", reason: v.pick.reason, riskScore: v.pick.riskScore,
            }),
          ];
        }),
      ];
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);
      ctx.invalidateQueries();
      const names = good.map((v) => `${(v.live as NonNullable<typeof v.live>).symbol} $${v.pick.amountUsd.toFixed(2)}`).join(" + ");
      const skipped = verified.length - good.length;
      return {
        ok: true,
        message: `AI AUTO TRADE ON, Sir — ek saath ${good.length} coin buy hue verified live price par: ${names}. Cash bacha $${(cash - spent).toFixed(2)}.${skipped > 0 ? ` ${skipped} coin price verify na hone par skip hua.` : ""} Sabka P&L live panel mein dikh raha hai.`,
      };
    },
  }),


  getCoinChart: defineAction({
    description: "Fetches real OHLCV candles in 1m, 5m, 15m, 1h, 4h or 1d timeframe: meme coins from GeckoTerminal, crypto coins from Kraken, forex pairs and commodities from Yahoo Finance.",
    request: z.object({
      chain: z.string().trim().min(1).max(24),
      pairAddress: z.string().trim().regex(/^[A-Za-z0-9=.\-_]{2,64}$/),
      timeframe: z.enum(["1m", "5m", "15m", "1h", "4h", "1d"]),
      // Coin ka live USD price — GeckoTerminal pool ka base token ulta
      // ho to candles doosre token (jaise USDC ~$1) ke aa jate hain;
      // is price se scale match karke sahi side chuna jata hai.
      livePrice: z.number().positive().optional(),
    }),
    response: z.object({
      candles: z.array(z.object({
        t: z.number(), o: z.number(), h: z.number(), l: z.number(), c: z.number(), v: z.number(),
      })),
      fetchedAt: z.string(),
      error: z.string(),
    }),
    async handler(_ctx, args) {
      if (args.chain === "crypto" || args.chain === "forex" || args.chain === "commodity") {
        const source = args.chain === "crypto" ? "Kraken" : "Yahoo Finance";
        try {
          const candles = await assetCandles(args.chain, args.pairAddress, args.timeframe);
          return {
            candles,
            fetchedAt: new Date().toISOString(),
            error: candles.length === 0 ? `Is pair ka candle chart abhi nahi mila, Sir — TradingView chart link se dekho.` : "",
          };
        } catch {
          return {
            candles: [],
            fetchedAt: new Date().toISOString(),
            error: `Chart data (${source}) nahi aaya, Sir — refresh karo ya TradingView chart link kholo.`,
          };
        }
      }
      const networks: Record<string, string> = {
        solana: "solana", ethereum: "eth", bsc: "bsc", base: "base",
        arbitrum: "arbitrum", polygon: "polygon_pos", avalanche: "avax",
        optimism: "optimism", sui: "sui-network", ton: "ton", tron: "tron",
        pulsechain: "pulsechain", abstract: "abstract", hyperliquid: "hyperevm",
      };
      const tf: Record<string, { unit: string; aggregate: number; limit: number }> = {
        "1m": { unit: "minute", aggregate: 1, limit: 120 },
        "5m": { unit: "minute", aggregate: 5, limit: 96 },
        "15m": { unit: "minute", aggregate: 15, limit: 96 },
        "1h": { unit: "hour", aggregate: 1, limit: 96 },
        "4h": { unit: "hour", aggregate: 4, limit: 84 },
        "1d": { unit: "day", aggregate: 1, limit: 60 },
      };
      const spec = tf[args.timeframe] ?? { unit: "minute", aggregate: 15, limit: 96 };
      const network = networks[args.chain] ?? args.chain;
      try {
        const fetchCandles = async (side: "base" | "quote") => {
          const res = await fetch(
            `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/pools/${encodeURIComponent(args.pairAddress)}/ohlcv/${spec.unit}?aggregate=${spec.aggregate}&limit=${spec.limit}&currency=usd&token=${side}`,
            { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) },
          );
          if (!res.ok) throw new Error(`GeckoTerminal returned ${res.status}`);
          const data = (await res.json()) as {
            data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
          };
          const list = data.data?.attributes?.ohlcv_list ?? [];
          return list
            .filter((row) => Array.isArray(row) && row.length >= 6 && row[1] > 0 && row[2] > 0 && row[3] > 0 && row[4] > 0)
            .map((row) => ({ t: row[0], o: row[1], h: row[2], l: row[3], c: row[4], v: row[5] }))
            .sort((a, b) => a.t - b.t);
        };
        let candles = await fetchCandles("base");
        /* Pool ka base token GeckoTerminal par ulta ho sakta hai (coin
           quote side par) — tab candles USDC/SOL jaise doosre token ke
           price (~$1) dikhate hain, coin ke live price se hazaaron guna
           farak. Scale match na ho to quote side try karo aur jo side
           live price ke paas hai wahi rakho. */
        const lastClose = candles[candles.length - 1]?.c ?? 0;
        if (args.livePrice && lastClose > 0) {
          const ratio = lastClose / args.livePrice;
          if (ratio > 8 || ratio < 1 / 8) {
            const quoteCandles = await fetchCandles("quote").catch(() => []);
            const quoteClose = quoteCandles[quoteCandles.length - 1]?.c ?? 0;
            if (quoteClose > 0) {
              const baseDist = Math.abs(Math.log10(ratio));
              const quoteDist = Math.abs(Math.log10(quoteClose / args.livePrice));
              if (quoteDist < baseDist) candles = quoteCandles;
            }
          }
        }
        return {
          candles,
          fetchedAt: new Date().toISOString(),
          error: candles.length === 0 ? "Is coin ka candle chart abhi nahi mila, Sir — DexScreener chart link se dekho." : "",
        };
      } catch {
        return {
          candles: [],
          fetchedAt: new Date().toISOString(),
          error: "Chart data (GeckoTerminal) nahi aaya, Sir — refresh karo ya DexScreener chart link kholo.",
        };
      }
    },
  }),

  getWatchCoins: defineAction({
    description: "Returns the owner's saved My Coins (added by contract address) with live DexScreener prices.",
    request: z.object({}),
    response: z.object({
      isOwner: z.boolean(),
      tokens: z.array(tokenSchema),
      saved: z.array(z.object({ address: z.string(), chain: z.string(), symbol: z.string(), name: z.string() })),
      fetchedAt: z.string(),
    }),
    async handler(ctx) {
      if (!isOwner(ctx)) return { isOwner: false, tokens: [], saved: [], fetchedAt: new Date().toISOString() };
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.watchCoins).orderBy(desc(schema.watchCoins.id));
      const saved = rows.map((r) => ({ address: r.address, chain: r.chain, symbol: r.symbol, name: r.name }));
      let tokens: RealToken[] = [];
      try {
        tokens = await pairsForAddresses(rows.map((r) => r.address));
      } catch { tokens = []; }
      // Keep saved order; drop live duplicates by address.
      const byAddr = new Map(tokens.map((t) => [t.address.toLowerCase(), t]));
      const ordered = saved
        .map((s) => byAddr.get(s.address.toLowerCase()))
        .filter((t): t is RealToken => !!t);
      return { isOwner: true, tokens: ordered, saved, fetchedAt: new Date().toISOString() };
    },
  }),

  addWatchCoin: defineAction({
    description: "Adds a coin to My Coins by contract address after verifying it live on DexScreener, and returns the live coin so its chart can open.",
    request: z.object({ address: z.string().trim().min(20).max(64) }),
    response: z.object({
      ok: z.boolean(),
      message: z.string(),
      token: tokenSchema.nullable(),
    }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY, token: null };
      const address = args.address.trim();
      if (!/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(address)) {
        return { ok: false, message: "Ye sahi contract address (CA) nahi lag raha, Sir — poora CA paste karo.", token: null };
      }
      const live = await liveTokenFor(address, "").catch(() => null);
      if (!live) {
        return { ok: false, message: "Is CA ka live coin DexScreener par nahi mila, Sir — address dobara check karo.", token: null };
      }
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.watchCoins);
      const already = rows.some((r) => r.address.toLowerCase() === live.address.toLowerCase());
      if (!already) {
        await db.insert(schema.watchCoins).values({
          address: live.address, chain: live.chain, symbol: live.symbol, name: live.name,
        });
        ctx.invalidateQueries();
      }
      return {
        ok: true,
        message: already
          ? `${live.symbol} pehle se My Coins mein hai, Sir — chart khul raha hai.`
          : `${live.symbol} My Coins mein add ho gaya, Sir — chart khul raha hai.`,
        token: live,
      };
    },
  }),

  removeWatchCoin: defineAction({
    description: "Removes a coin from My Coins by contract address.",
    request: z.object({ address: z.string().trim().min(1).max(64) }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.watchCoins);
      const row = rows.find((r) => r.address.toLowerCase() === args.address.toLowerCase());
      if (row) await db.delete(schema.watchCoins).where(eq(schema.watchCoins.id, row.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Coin My Coins se hat gaya, Sir." };
    },
  }),

  resetAccount: defineAction({
    description: "Resets the trading account to $20 and clears trades and the decision log.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx) {
      if (!isOwner(ctx)) return { ok: false, message: OWNER_ONLY };
      const db = ctx.db<typeof schema>();
      await ensureAccount(ctx);
      await db.batch([
        db.update(schema.account).set({ balance: STARTING_BALANCE }).where(eq(schema.account.id, 1)),
        db.delete(schema.trades),
        db.delete(schema.decisions),
        /* Fresh $20 = aaj ka target bhi fresh unlock ($20 se MAIN target $50). */
        db.delete(schema.dailyCycles),
      ]);
      ctx.invalidateQueries();
      return { ok: true, message: "Account reset to $20. AI $20 real challenge fresh start ke liye ready hai, Sir." };
    },
  }),
} satisfies ActionsModule;
