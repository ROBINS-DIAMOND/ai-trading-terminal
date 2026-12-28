import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
const SafeAreaTopScrim = () => null;
import {
  Activity, ArrowDownRight, ArrowUpRight, BadgeCheck, Bell, BellRing, Bot, BrainCircuit, ChartCandlestick,
  Check, Coins, Copy, Crosshair, ExternalLink, EyeOff, Flame, Gauge, Gem, Globe, History, Landmark, Link2, MessageCircle, Music, Play,
  Plus, Power, Radar, Radio, RefreshCw, Rocket, RotateCcw, Search, Send, ShieldAlert, ShieldCheck,
  SkipBack, SkipForward, Sparkles, Star, Target, Trash2, Trophy, Tv, Users, Volume2, VolumeX, Wallet, X, Zap,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

const FIELDS: any = new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) });

type Token = ApiResponse<typeof api, "getMarket">["tokens"][number];
type Mode = "trending" | "new" | "hot" | "search";
type ChartTf = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
const CHART_TFS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
type Filter = "ALL" | "BUY" | "WATCH" | "AVOID" | "STARRED";
type AssetClass = "meme" | "crypto" | "forex" | "commodity";
type Universe = "all" | AssetClass;

function assetClassOf(t: Token): AssetClass {
  return t.chain === "crypto" || t.chain === "forex" || t.chain === "commodity" ? t.chain : "meme";
}
/** Coin ki asli pehchan chain + address hai. Sirf address se map karne par
 *  same CA doosri chain par (EVM mein aam hai) galat coin ka price/chart
 *  dikha deta tha — har jagah yehi key use hogi. */
function keyOf(chain: string, address: string): string {
  return `${chain}:${address.toLowerCase()}`;
}
function tokenKey(t: Token): string {
  return keyOf(t.chain, t.address);
}
function classOfChain(chain: string): AssetClass {
  return chain === "crypto" || chain === "forex" || chain === "commodity" ? chain : "meme";
}
function isMemeChain(chain: string): boolean {
  return chain !== "crypto" && chain !== "forex" && chain !== "commodity";
}
const CLASS_LABEL: Record<AssetClass, string> = {
  meme: "MEME COIN", crypto: "CRYPTO COIN", forex: "FOREX PAIR", commodity: "COMMODITY",
};
/** AI plan per asset class: meme coins swing wild, forex moves slow.
 *  maxHoldMins = trade ki time limit. Trade itna time le le aur TP ke
 *  paas na ho, to AI exit karke research se naya verified trade leta
 *  hai — audience ek hi coin par atki nahi rehti. */
function planFor(chain: string): { stop: number; target: number; maxHoldMins: number } {
  if (chain === "crypto") return { stop: 7, target: 15, maxHoldMins: 90 };
  if (chain === "forex") return { stop: 1.2, target: 2.5, maxHoldMins: 180 };
  if (chain === "commodity") return { stop: 4, target: 8, maxHoldMins: 120 };
  return { stop: 12, target: 30, maxHoldMins: 30 };
}
/** Trade kitni der se live hai / time-exit mein kitna bacha — mm:ss. */
function fmtHoldClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}
/** Chart par dikhne wali trade lines: asli entry price se SL/TP price.
 *  Yehi teen price chart ki dashed lines, legend chips aur right side
 *  live trade box — teeno jagah ek jaise dikhte hain. */
type TradeLines = { entry: number; sl: number; tp: number; stopPct: number; targetPct: number; plan?: boolean };
function tradeLinesFor(chain: string, entry: number): TradeLines {
  const plan = planFor(chain);
  return {
    entry,
    sl: entry * (1 - plan.stop / 100),
    tp: entry * (1 + plan.target / 100),
    stopPct: plan.stop,
    targetPct: plan.target,
  };
}
/** Forex pair price plain number mein (1.0677 / 155.120), baaki $ mein. */
function fmtTokPrice(t: Token, price: number = t.priceUsd): string {
  if (assetClassOf(t) === "forex") {
    if (!Number.isFinite(price) || price <= 0) return "0";
    return price >= 100 ? price.toFixed(3) : price >= 10 ? price.toFixed(4) : price.toFixed(5);
  }
  return fmtPrice(price);
}
function fmtPosPrice(chain: string, price: number): string {
  if (chain === "forex") {
    if (!Number.isFinite(price) || price <= 0) return "0";
    return price >= 100 ? price.toFixed(3) : price >= 10 ? price.toFixed(4) : price.toFixed(5);
  }
  return fmtPrice(price);
}

const PALETTE = ["#5b8def", "#0ecb81", "#f0b90b", "#98a2b3", "#7c8db5", "#2ebd85", "#b8a15a", "#6b7a90", "#4f9cf9", "#c9a45c", "#0ecb81", "#8a94a6"];
function hueOf(t: Token): string {
  let h = 0;
  for (let i = 0; i < t.address.length; i++) h = (h * 31 + t.address.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? "#5b8def";
}
const clamp = (v: number, lo = 2, hi = 98) => Math.max(lo, Math.min(hi, v));

/* Risk + momentum derived only from live DexScreener metrics. */
function ageHours(t: Token): number {
  return t.pairCreatedAt > 0 ? Math.max(0, (Date.now() - t.pairCreatedAt) / 3_600_000) : 9999;
}
function liqRisk(t: Token): number {
  if (t.liquidityUsd <= 0) return 95;
  return Math.round(clamp(108 - Math.log10(t.liquidityUsd) * 15.5, 6, 95));
}
function ageRisk(t: Token): number {
  const h = ageHours(t);
  if (h < 1) return 92;
  if (h < 6) return 78;
  if (h < 24) return 62;
  if (h < 72) return 46;
  if (h < 720) return 30;
  return 16;
}
function flowRisk(t: Token): number {
  const total = t.buysH1 + t.sellsH1;
  if (total < 5) return 70;
  const sellShare = t.sellsH1 / total;
  return Math.round(clamp(18 + sellShare * 95, 8, 96));
}
function volRisk(t: Token): number {
  const swing = Math.min(Math.abs(t.changeH24), 400) / 400;
  const churn = t.liquidityUsd > 0 ? Math.min(t.volumeH24 / t.liquidityUsd, 30) / 30 : 1;
  return Math.round(clamp(14 + swing * 48 + churn * 38, 8, 97));
}
const CLASS_BASE_RISK: Record<Exclude<AssetClass, "meme">, number> = { crypto: 34, forex: 16, commodity: 24 };
const CLASS_VOL_SCALE: Record<Exclude<AssetClass, "meme">, number> = { crypto: 1.1, forex: 22, commodity: 4 };
const CLASS_MOM_SCALE: Record<Exclude<AssetClass, "meme">, number> = { crypto: 2.2, forex: 26, commodity: 7 };

function riskScore(t: Token): number {
  const cls = assetClassOf(t);
  if (cls !== "meme") {
    // Deep, established markets: class base risk + live 24h volatility.
    return Math.round(clamp(CLASS_BASE_RISK[cls] + Math.abs(t.changeH24) * CLASS_VOL_SCALE[cls], 6, 92));
  }
  return Math.round(liqRisk(t) * 0.34 + ageRisk(t) * 0.24 + flowRisk(t) * 0.2 + volRisk(t) * 0.22);
}
function momentum(t: Token): number {
  const cls = assetClassOf(t);
  if (cls !== "meme") {
    const scale = CLASS_MOM_SCALE[cls];
    return Math.round(clamp(50 + t.changeH24 * scale * 0.7 + t.changeH1 * scale * 0.5 + t.changeH6 * scale * 0.25));
  }
  const total = t.buysH1 + t.sellsH1;
  const buyShare = total > 0 ? t.buysH1 / total : 0.5;
  return Math.round(clamp(
    50 + Math.max(-60, Math.min(60, t.changeH1)) * 0.55
      + Math.max(-120, Math.min(120, t.changeH6)) * 0.16
      + Math.max(-30, Math.min(30, t.changeM5)) * 0.5
      + (buyShare - 0.5) * 36,
  ));
}
function aiScore(t: Token): number {
  return Math.round(clamp(momentum(t) * 0.58 + (100 - riskScore(t)) * 0.42));
}
function verdict(t: Token): "BUY" | "WATCH" | "AVOID" {
  const s = aiScore(t);
  if (assetClassOf(t) !== "meme") {
    if (s >= 62 && riskScore(t) < 60) return "BUY";
    if (s >= 44) return "WATCH";
    return "AVOID";
  }
  if (s >= 66 && riskScore(t) < 52 && t.liquidityUsd >= 25000) return "BUY";
  if (s >= 44) return "WATCH";
  return "AVOID";
}
function reasonFor(t: Token): string {
  const v = verdict(t); const r = riskScore(t); const cls = assetClassOf(t);
  if (cls !== "meme") {
    const plan = planFor(t.chain);
    const base = `${t.symbol} ${CLASS_LABEL[cls]} (${t.dex} live) — momentum ${momentum(t)}/100, risk ${r}/100, 24h ${fmtPct(t.changeH24, true)}, 1h ${fmtPct(t.changeH1, true)}. Plan: stop -${plan.stop}%, target +${plan.target}%.`;
    if (v === "BUY") return `${base} Live trend support karta hai, Sir — chhoti entry hard stop ke saath.`;
    if (v === "WATCH") return `${base} Mixed signals hain — trend clear hone ka wait karo, Sir.`;
    return `${base} Abhi setup weak hai — AI isko block karta hai, Sir.`;
  }
  const base = `${t.symbol} on ${chainLabel(t.chain)} (${t.dex}) — momentum ${momentum(t)}/100, risk ${r}/100, liquidity $${fmtK(t.liquidityUsd)}, 1h buys/sells ${t.buysH1}/${t.sellsH1}, pair age ${fmtAge(t)}. CA ${t.address}`;
  if (v === "BUY") return `${base}. Live metrics support a small live entry with a hard stop — verify the CA before wallet se real trade.`;
  if (v === "WATCH") return `${base}. Mixed live signals — wait for stronger buy flow or deeper liquidity before trading.`;
  return `${base}. Risk too high right now — thin liquidity, very new pair, sell pressure or extreme volatility. Engine blocks this setup.`;
}

function fmtK(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(0);
}
function fmtPct(v: number, signed = false): string {
  const abs = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v < 0 ? "-" : signed ? "+" : ""}${abs}%`;
}
const SUB = "₀₁₂₃₄₅₆₇₈₉";
function fmtPrice(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "$0";
  if (p >= 1) return `$${p.toLocaleString(undefined, { maximumFractionDigits: 3 })}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  if (p >= 0.0001) return `$${p.toFixed(6)}`;
  const s = p.toFixed(18).slice(2);
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "0") zeros++;
  const digits = s.slice(zeros, zeros + 4).replace(/0+$/, "") || "0";
  const sub = String(zeros).split("").map((d) => SUB[Number(d)] ?? d).join("");
  return `$0.0${sub}${digits}`;
}
function fmtAge(t: Token): string {
  const h = ageHours(t);
  if (h >= 9999) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)}h`;
  if (h < 24 * 60) return `${Math.round(h / 24)}d`;
  return `${(h / (24 * 30)).toFixed(1)}mo`;
}
/** Forex/commodity market band ho (weekend/holiday) to Yahoo last traded
 *  price deta hai — use LIVE kehna galat data hai. Market time 20 minute
 *  se purana ho to badge mein asli last-price time dikhao. */
function staleMarketLabel(t: Token): string | null {
  if (!t.marketTime || Date.now() - t.marketTime < 20 * 60_000) return null;
  const when = new Date(t.marketTime).toLocaleString([], {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  return `MARKET BAND — LAST PRICE ${when}`;
}
/** Old stored log rows may carry pre-REAL wording; show them in current REAL/LIVE words. */
function realWording(s: string): string {
  return s.replace(/\bPAPER\b/gi, "LIVE").replace(/\bdemo\b/gi, "real");
}
const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
function chainLabel(chain: string): string {
  const map: Record<string, string> = {
    solana: "Solana", ethereum: "Ethereum", bsc: "BNB Chain", base: "Base",
    arbitrum: "Arbitrum", polygon: "Polygon", avalanche: "Avalanche",
    optimism: "Optimism", sui: "Sui", ton: "TON", tron: "Tron", pulsechain: "PulseChain",
    crypto: "Crypto", forex: "Forex", commodity: "Commodity",
  };
  return map[chain] ?? chain.charAt(0).toUpperCase() + chain.slice(1);
}

type TradeLink = { label: string; href: string; primary?: boolean };
type WalletKind = "phantom" | "metamask" | "view";
function tradeLinks(t: Token, opts?: { amountUsd?: number; ethPrice?: number; walletKind?: WalletKind | null }): TradeLink[] {
  const links: TradeLink[] = [];
  const cls = assetClassOf(t);
  if (cls === "crypto") {
    links.push({ label: "TRADE ON KRAKEN", href: `https://pro.kraken.com/app/trade/${t.symbol}-USD`, primary: true });
    links.push({ label: "TRADE ON BINANCE", href: `https://www.binance.com/en/trade/${t.symbol}_USDT` });
    if (t.pairUrl) links.push({ label: "TRADINGVIEW CHART", href: t.pairUrl });
    return links;
  }
  if (cls === "forex") {
    if (t.pairUrl) links.push({ label: "CHART / TRADE · TRADINGVIEW", href: t.pairUrl, primary: true });
    links.push({ label: "FOREX BROKER · OANDA", href: "https://www.oanda.com/forex-trading/" });
    return links;
  }
  if (cls === "commodity") {
    if (t.pairUrl) links.push({ label: "CHART / TRADE · TRADINGVIEW", href: t.pairUrl, primary: true });
    links.push({ label: "COMMODITY BROKER · OANDA", href: "https://www.oanda.com/forex-trading/" });
    return links;
  }
  if (t.chain === "solana") {
    links.push({
      label: opts?.walletKind === "phantom" ? "WALLET SE TRADE · JUPITER" : "TRADE ON JUPITER",
      href: `https://jup.ag/swap/SOL-${t.address}`, primary: true,
    });
  } else if (["ethereum", "base", "arbitrum", "polygon", "optimism", "bsc", "avalanche"].includes(t.chain)) {
    const chainParam: Record<string, string> = {
      ethereum: "mainnet", base: "base", arbitrum: "arbitrum", polygon: "polygon",
      optimism: "optimism", bsc: "bnb", avalanche: "avalanche",
    };
    const ethAmount = opts?.amountUsd && opts.ethPrice && opts.ethPrice > 0
      ? `&exactField=input&exactAmount=${(opts.amountUsd / opts.ethPrice).toFixed(6)}`
      : "";
    links.push({
      label: opts?.walletKind === "metamask" ? "WALLET SE TRADE · UNISWAP" : "TRADE ON UNISWAP",
      href: `https://app.uniswap.org/swap?outputCurrency=${t.address}&chain=${chainParam[t.chain] ?? "mainnet"}${ethAmount}`,
      primary: true,
    });
  }
  if (t.pairUrl) links.push({ label: "DEXSCREENER CHART", href: t.pairUrl, primary: links.length === 0 });
  const explorer: Record<string, string> = {
    solana: `https://solscan.io/token/${t.address}`,
    ethereum: `https://etherscan.io/token/${t.address}`,
    bsc: `https://bscscan.com/token/${t.address}`,
    base: `https://basescan.org/token/${t.address}`,
    arbitrum: `https://arbiscan.io/token/${t.address}`,
    polygon: `https://polygonscan.com/token/${t.address}`,
  };
  const exp = explorer[t.chain];
  if (exp) links.push({ label: "CHECK ON EXPLORER", href: exp });
  if (t.chain === "solana") links.push({ label: "RUGCHECK", href: `https://rugcheck.xyz/tokens/${t.address}` });
  return links;
}

const AI_STOP_PCT = 12;
const RESEARCH_STEPS = [
  "Live market scan — meme, crypto, forex aur commodity check ho rahe hain…",
  "POST VERIFY — real post hai ya fake? Website / X / Telegram / liquidity / buy pressure check…",
  "Safety filter — patli liquidity, fake-risk aur zyada risk wale reject…",
  "Momentum check — 1h / 6h / 24h trend compare ho raha hai…",
  "Top picks lock — sirf VERIFIED coin par live price par trade lag raha hai…",
];

const verdictStyle: Record<string, string> = {
  BUY: "bg-emerald-400/10 text-emerald-300 border-emerald-400/30",
  WATCH: "bg-amber-400/15 text-amber-300 border-amber-400/40",
  AVOID: "bg-rose-400/10 text-rose-300 border-rose-400/30",
};

function ScoreRing({ score, color }: { score: number; color: string }) {
  const r = 15; const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center sm:h-10 sm:w-10" aria-hidden="true"
      style={{ filter: `drop-shadow(0 0 7px ${color}55)` }}>
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(199,210,254,.08)" strokeWidth="2.5" />
        <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          style={{ transition: "stroke-dasharray 1s cubic-bezier(0.22,1,0.36,1)" }} />
      </svg>
      <span className="font-mono2 absolute text-[11px] font-semibold text-[#eaecef]">{score}</span>
    </span>
  );
}

function RiskBar({ label, value }: { label: string; value: number }) {
  const color = value < 30 ? "#0ecb81" : value < 55 ? "#f0b90b" : "#f6465d";
  return (
    <div>
      <div className="flex justify-between gap-2 whitespace-nowrap text-[10px] font-semibold tracking-[0.08em] text-[var(--dim)] sm:text-[11px] sm:tracking-[0.14em]">
        <span>{label}</span><span className="font-mono2 tracking-normal" style={{ color }}>{value}/100</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/5">
        <div className="h-full rounded-full transition-all duration-700"
          style={{ width: `${value}%`, background: `linear-gradient(90deg, ${color}88, ${color})` }} />
      </div>
    </div>
  );
}

function CopyCa({ address, symbol, full = false }: { address: string; symbol: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = address;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  if (full) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#f0b90b]/35 bg-[#0e1219]/40 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-bold tracking-[0.22em] text-[#f0b90b]">CONTRACT ADDRESS (CA) — COPY &amp; VERIFY</p>
          <p className="font-mono2 mt-0.5 break-all text-[11px] leading-snug text-[#fcd535] sm:text-xs">{address}</p>
        </div>
        <button type="button" onClick={copy} aria-label={`Copy contract address of ${symbol}`}
          className={`btn-gold flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold tracking-wide max-[380px]:w-full ${copied ? "!bg-none bg-emerald-400 text-emerald-950" : ""}`}>
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "COPIED" : "COPY CA"}
        </button>
      </div>
    );
  }
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); void copy(); }}
      aria-label={`Copy contract address of ${symbol}`}
      className={`font-mono2 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition ${
        copied ? "border-emerald-400/50 text-emerald-300" : "hairline text-[var(--dim)] hover:border-[#f0b90b]/60 hover:text-[#5b8def]"}`}>
      <span className="truncate">{shortAddr(address)}</span>
      {copied ? <Check size={11} className="shrink-0" /> : <Copy size={11} className="shrink-0" />}
    </button>
  );
}

type Pt = { x: number; y: number };
function smoothPath(pts: Pt[]): string {
  const first = pts[0];
  if (!first) return "";
  if (pts.length < 3) return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  let d = `M${first.x},${first.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)] ?? first;
    const p1 = pts[i] ?? first;
    const p2 = pts[i + 1] ?? p1;
    const p3 = pts[Math.min(i + 2, pts.length - 1)] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6; const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6; const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}
/** Real price path back-derived from the source's live % changes.
 *  Crypto/forex/commodity feed 5m change nahi deta (0 rehta hai) — unke
 *  liye nakli flat 5M point nahi banta, sirf asli 24H/6H/1H points. */
function pricePath(t: Token): { label: string; price: number }[] {
  const back = (chg: number) => (chg <= -99.9 ? t.priceUsd * 20 : t.priceUsd / (1 + chg / 100));
  const pts = [
    { label: "-24H", price: back(t.changeH24) },
    { label: "-6H", price: back(t.changeH6) },
    { label: "-1H", price: back(t.changeH1) },
  ];
  if (assetClassOf(t) === "meme") pts.push({ label: "-5M", price: back(t.changeM5) });
  pts.push({ label: "NOW", price: t.priceUsd });
  return pts;
}

/** Tiny live sparkline from the same back-derived price path. */
function MiniSpark({ t }: { t: Token }) {
  const pts = pricePath(t);
  const prices = pts.map((p) => p.price);
  const min = Math.min(...prices);
  const range = Math.max(...prices) - min || 1;
  const W = 64; const H = 22;
  const coords = pts.map((p, i) => ({
    x: 2 + (i / Math.max(pts.length - 1, 1)) * (W - 4),
    y: H - 3 - ((p.price - min) / range) * (H - 6),
  }));
  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const color = t.changeH24 >= 0 ? "#0ecb81" : "#f6465d";
  const last = coords[coords.length - 1] ?? { x: W - 2, y: H / 2 };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="hidden h-9 w-20 shrink-0 rounded-lg border border-white/[0.07] bg-[#0e1219]/35 px-1 py-0.5 sm:block" aria-hidden="true">
      <polygon points={`2,${H} ${line} ${W - 2},${H}`} fill={color} opacity="0.12" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last.x} cy={last.y} r="2.2" fill={color} />
      <circle cx={last.x} cy={last.y} r="2.2" fill="none" stroke={color} strokeWidth="1">
        <animate attributeName="r" values="2.2;6" dur="1.7s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.8;0" dur="1.7s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}

/* ---- Live animation helpers (real values, smoothly tweened) ---- */

/** Tweens between real fetched values so numbers roll instead of jumping. */
function useAnimatedNumber(value: number, duration = 850): number {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  useEffect(() => {
    const from = fromRef.current;
    if (from === value) { setDisplay(value); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (value - from) * eased;
      fromRef.current = current;
      setDisplay(current);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return display;
}

function TweenMoney({ value, signed = false }: { value: number; signed?: boolean }) {
  const v = useAnimatedNumber(value);
  const sign = signed ? (v >= 0 ? "+" : "−") : v < 0 ? "−" : "";
  return <>{sign}${Math.abs(v).toFixed(2)}</>;
}

function TweenPct({ value }: { value: number }) {
  const v = useAnimatedNumber(value);
  return <>{v >= 0 ? "+" : ""}{v.toFixed(1)}%</>;
}

type Position = ApiResponse<typeof api, "getState">["positions"][number];

/** Live chart built only from real prices observed this session (entry → now).
 *  ENTRY (amber), SL (red) aur TP (green) ki dashed lines bhi chart par —
 *  scale in teeno ko include karta hai taaki lines hamesha dikhen. */
function LiveTradeChart({ entry, sl, tp, history, live, up, fmt = fmtPrice }: {
  entry: number; sl?: number; tp?: number; history: number[]; live: number; up: boolean;
  fmt?: (price: number) => string;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const series = [entry, ...history.filter((p) => p > 0), live].slice(-42);
  const W = 320; const H = 92; const PAD = 6;
  const logOf = (p: number) => Math.log10(Math.max(p, 1e-18));
  const logs = series.map(logOf);
  const levelLogs = [entry, ...(sl && sl > 0 ? [sl] : []), ...(tp && tp > 0 ? [tp] : [])].map(logOf);
  const lo = Math.min(...logs, ...levelLogs); const hi = Math.max(...logs, ...levelLogs);
  const range = hi - lo || 0.01;
  const yOf = (price: number) => H - 10 - ((logOf(price) - lo) / range) * (H - 24);
  const pts: Pt[] = series.map((_, i) => ({
    x: PAD + (i / Math.max(series.length - 1, 1)) * (W - PAD * 2),
    y: H - 10 - (((logs[i] ?? lo) - lo) / range) * (H - 24),
  }));
  const line = smoothPath(pts);
  const area = `${line} L${W - PAD},${H} L${PAD},${H} Z`;
  const last = pts[pts.length - 1] ?? { x: W - PAD, y: H / 2 };
  const entryY = yOf(entry);
  const color = up ? "#0ecb81" : "#f6465d";
  const levels = [
    ...(tp && tp > 0 ? [{ label: "TP", price: tp, y: yOf(tp), stroke: "#0ecb81" }] : []),
    { label: "ENTRY", price: entry, y: entryY, stroke: "#f0b90b" },
    ...(sl && sl > 0 ? [{ label: "SL", price: sl, y: yOf(sl), stroke: "#f6465d" }] : []),
  ];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2.5 w-full" role="img"
      aria-label={`Live price chart from entry ${fmt(entry)} to ${fmt(live)}${sl ? `, stop loss ${fmt(sl)}` : ""}${tp ? `, target ${fmt(tp)}` : ""}`}>
      <defs>
        <linearGradient id={`lt-${rawId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.4" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {tp && tp > 0 && (
        <rect x={PAD} y={Math.min(yOf(tp), entryY)} width={W - PAD * 2}
          height={Math.abs(entryY - yOf(tp))} fill="#0ecb81" opacity="0.07" />
      )}
      {sl && sl > 0 && (
        <rect x={PAD} y={Math.min(entryY, yOf(sl))} width={W - PAD * 2}
          height={Math.abs(yOf(sl) - entryY)} fill="#f6465d" opacity="0.07" />
      )}
      {levels.map((lv) => (
        <g key={lv.label}>
          <line x1={PAD} x2={W - PAD} y1={lv.y} y2={lv.y}
            stroke={lv.stroke} strokeWidth="1.3" strokeDasharray="5 4" opacity="0.95"
            style={{ filter: `drop-shadow(0 0 4px ${lv.stroke}88)` }} />
          <text x={PAD + 1} y={Math.max(9, Math.min(H - 2, lv.y - 3))} fill={lv.stroke} fontSize="8.5"
            fontWeight="700" fontFamily="IBM Plex Mono, monospace">{lv.label} {fmt(lv.price)}</text>
        </g>
      ))}
      <path d={area} fill={`url(#lt-${rawId})`} className="chart-area" />
      <path d={line} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"
        style={{ filter: `drop-shadow(0 4px 10px ${color}66)`, transition: "d 0.6s ease" }} />
      <path d={line} fill="none" stroke="#fff8e6" strokeWidth="2.4" strokeLinecap="round" opacity="0.35" className="dash-march" />
      <circle cx={last.x} cy={last.y} r="3.4" fill="#eaecef" stroke={color} strokeWidth="2" />
      <circle cx={last.x} cy={last.y} r="3.4" fill="none" stroke={color} strokeWidth="1.6">
        <animate attributeName="r" values="3.4;13" dur="1.6s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.85;0" dur="1.6s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}

type TradeEvent = {
  id: number;
  kind: "buy" | "sell" | "target" | "stop";
  title: string;
  detail: string;
  /** Alert re-clickable: coin rakha hai taaki banner par click karne se
   *  usi coin ka chart baar-baar phir khul sake. */
  coin?: Token;
  address?: string;
  chain?: string;
  symbol?: string;
};

const PARTICLES: { x: number; y: number; color: string; delay: number }[] = [
  { x: -150, y: -46, color: "#5b8def", delay: 0 }, { x: -110, y: 34, color: "#0ecb81", delay: 0.05 },
  { x: -70, y: -64, color: "#f0b90b", delay: 0.1 }, { x: -34, y: 52, color: "#f0b90b", delay: 0.02 },
  { x: 0, y: -72, color: "#f0b90b", delay: 0.08 }, { x: 38, y: 54, color: "#f0b90b", delay: 0.04 },
  { x: 74, y: -60, color: "#0ecb81", delay: 0.12 }, { x: 112, y: 36, color: "#f6465d", delay: 0.06 },
  { x: 152, y: -42, color: "#5b8def", delay: 0 }, { x: -180, y: 6, color: "#0ecb81", delay: 0.09 },
  { x: 182, y: 8, color: "#f0b90b", delay: 0.07 }, { x: 0, y: 66, color: "#f6465d", delay: 0.11 },
];

function TradeEventBanner({ event, onClose, onOpen }: {
  event: TradeEvent; onClose: () => void; onOpen?: () => void;
}) {
  const styles: Record<TradeEvent["kind"], string> = {
    buy: "border-emerald-400/60 bg-emerald-400/[0.1] text-emerald-200",
    target: "border-[#5b8def]/70 bg-[#f0b90b]/[0.14] text-[#fcd535]",
    sell: "border-[#f0b90b]/50 bg-[#f0b90b]/[0.08] text-[#fcd535]",
    stop: "border-rose-400/60 bg-rose-400/[0.1] text-rose-200",
  };
  const Icon = event.kind === "target" ? Target : event.kind === "stop" ? ShieldAlert : event.kind === "buy" ? Zap : ArrowDownRight;
  return (
    <div role="status" aria-label={`${event.title}. ${event.detail}`}
      className={`event-in relative mt-4 overflow-visible rounded-2xl border px-4 py-3.5 text-center ${styles[event.kind]}`}>
      {(event.kind === "buy" || event.kind === "target") && PARTICLES.map((p, i) => (
        <span key={i} className="particle" aria-hidden="true"
          style={{ background: p.color, animationDelay: `${p.delay}s`, "--px": `${p.x}px`, "--py": `${p.y}px` } as CSSProperties} />
      ))}
      {onOpen ? (
        <button type="button" onClick={onOpen}
          aria-label={`${event.title} alert phir kholo — ${event.symbol ?? "coin"} ka chart dikhao, baar-baar click kar sakte ho`}
          className="block w-full cursor-pointer px-6">
          <span className="font-display flex items-center justify-center gap-2 text-base font-extrabold tracking-wide sm:text-lg">
            <Icon size={19} className="arrow-bounce" /> {event.title}
          </span>
          <span className="mt-0.5 block text-[13px] font-semibold opacity-90">{event.detail}</span>
          <span className="mt-1 block text-[10px] font-extrabold tracking-[0.18em] opacity-80">
            ↻ ALERT PAR CLICK KARO — CHART PHIR KHULEGA · BAAR-BAAR CLICK KAR SAKTE HO
          </span>
        </button>
      ) : (
        <>
          <p className="font-display flex items-center justify-center gap-2 text-base font-extrabold tracking-wide sm:text-lg">
            <Icon size={19} className="arrow-bounce" /> {event.title}
          </p>
          <p className="mt-0.5 text-[13px] font-semibold opacity-90">{event.detail}</p>
        </>
      )}
      <button type="button" onClick={onClose} aria-label="Dismiss trade alert"
        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full opacity-70 transition hover:opacity-100">
        <X size={15} />
      </button>
    </div>
  );
}

/* ---- New meme coin post notifications + verified account research ----
 * DexScreener par naya token profile POST aate hi notification: coin ne
 * official links (website / X / Telegram) post kiye hain ya nahi, liquidity,
 * buy pressure, pair age — sab live research ek card mein. Link post hona
 * account asli hone ki guarantee nahi, isliye card link khol ke verify
 * karne ko kehta hai. Stream mode mein CA kabhi nahi dikhta. */

type MemeAlert = ApiResponse<typeof api, "getNewMemeAlerts">["tokens"][number];

type ResearchCheck = { label: string; ok: boolean; detail: string };
function alertResearch(t: MemeAlert): { checks: ResearchCheck[]; verifiedCount: number } {
  const has = (type: string) => t.profileLinks.some((l) => l.type === type);
  const total1h = t.buysH1 + t.sellsH1;
  const buyShare = total1h > 0 ? Math.round((t.buysH1 / total1h) * 100) : 0;
  const checks: ResearchCheck[] = [
    { label: "DexScreener profile post", ok: true, detail: "profile + links posted (unverified)" },
    { label: "Website link", ok: has("website"), detail: has("website") ? "official site posted" : "website nahi diya" },
    {
      label: "X / Twitter account",
      ok: has("twitter"),
      detail: has("twitter") ? "account link posted — khol ke verify karo"
        : has("twitter-post") ? "sirf X post link hai, account nahi — third-party ho sakta hai"
        : "X account nahi diya",
    },
    { label: "Telegram group", ok: has("telegram"), detail: has("telegram") ? "group link posted" : "Telegram nahi diya" },
    {
      label: "Liquidity",
      ok: t.liquidityUsd >= 10000,
      detail: t.liquidityUsd >= 50000 ? `$${fmtK(t.liquidityUsd)} strong`
        : t.liquidityUsd >= 10000 ? `$${fmtK(t.liquidityUsd)} theek`
        : t.liquidityUsd > 0 ? `$${fmtK(t.liquidityUsd)} patli — risk` : "bonding curve / 0 — high risk",
    },
    {
      label: "Buy pressure 1h",
      ok: total1h >= 10 && t.buysH1 > t.sellsH1,
      detail: total1h > 0 ? `${t.buysH1} buy / ${t.sellsH1} sell (${buyShare}% buy)` : "abhi trade nahi",
    },
    {
      label: "Pair age",
      ok: ageHours(t) >= 1,
      detail: ageHours(t) >= 9999 ? "age data nahi" : `${fmtAge(t)} purana${ageHours(t) < 1 ? " — bilkul naya, high risk" : ""}`,
    },
  ];
  return { checks, verifiedCount: checks.filter((c) => c.ok).length };
}

/* ---- POST VERIFY: real post hai ya fake? ----
 * AI trade lene se pehle har coin verify hota hai. Meme coin ka post
 * DexScreener profile feed mein mile to poore 7 checks (website, X
 * account, Telegram, liquidity, buy pressure, pair age). Post feed mein
 * na mile to on-chain 5 checks (liquidity, buy pressure, age, volume,
 * risk) aur saaf label ki post nahi mila. Crypto/forex/commodity
 * verified source (Kraken/Yahoo) se aate hain. FAKE RISK wala coin AI
 * kabhi auto-trade nahi karega — card par laal badge dikhega. */
type VerifyResult = {
  verdict: "REAL" | "RISKY" | "FAKE";
  label: string;
  score: number;
  total: number;
  tradeAllowed: boolean;
  detail: string;
};
function verifyToken(t: Token, alert?: MemeAlert | null): VerifyResult {
  const cls = assetClassOf(t);
  if (cls !== "meme") {
    return {
      verdict: "REAL", score: 5, total: 5, tradeAllowed: true,
      label: `✓ VERIFIED SOURCE · ${t.dex.toUpperCase()}`,
      detail: `${CLASS_LABEL[cls]} verified live source se hai — fake post ka risk nahi.`,
    };
  }
  const total1h = t.buysH1 + t.sellsH1;
  const sellDominant = total1h >= 20 && t.sellsH1 > t.buysH1 * 2.2;
  if (alert) {
    const { verifiedCount } = alertResearch(alert);
    const fake = t.liquidityUsd < 10000 || verifiedCount <= 2 || sellDominant;
    const real = !fake && verifiedCount >= 5 && t.liquidityUsd >= 25000 && t.buysH1 >= t.sellsH1;
    const verdict = fake ? "FAKE" : real ? "REAL" : "RISKY";
    return {
      verdict, score: verifiedCount, total: 7,
      tradeAllowed: real,
      label: verdict === "REAL" ? `✓ REAL POST · ${verifiedCount}/7 VERIFY PASS`
        : verdict === "FAKE" ? `✗ FAKE RISK POST · ${verifiedCount}/7 — TRADE BAND`
        : `⚠ RISKY POST · ${verifiedCount}/7 VERIFY`,
      detail: fake
        ? "Post ke checks fail hain (patli liquidity / link nahi / sell pressure) — AI is coin ko trade nahi karega."
        : real
          ? "Official links + liquidity + buy pressure sab pass — AI verified post se trade le sakta hai."
          : "Kuch checks pass, kuch fail — RISKY hai, AI abhi trade nahi lega, verified hone ka wait karega.",
    };
  }
  const checks = [
    t.liquidityUsd >= 25000,
    total1h >= 10 && t.buysH1 > t.sellsH1,
    ageHours(t) >= 1 && ageHours(t) < 9999,
    t.volumeH1 >= 5000,
    riskScore(t) < 60,
  ];
  const score = checks.filter(Boolean).length;
  const fake = t.liquidityUsd < 10000 || sellDominant || riskScore(t) >= 68;
  const verdict = fake ? "FAKE" : score >= 4 ? "REAL" : "RISKY";
  return {
    verdict, score, total: 5,
    tradeAllowed: verdict === "REAL",
    label: verdict === "REAL" ? `✓ VERIFIED ON-CHAIN · ${score}/5 · POST FEED MEIN NAHI`
      : verdict === "FAKE" ? `✗ FAKE RISK · ${score}/5 — TRADE BAND`
      : `⚠ RISKY · ON-CHAIN ${score}/5 · POST NAHI MILA`,
    detail: fake
      ? "On-chain checks fail (patli liquidity / sell pressure / zyada risk) — AI trade nahi karega."
      : "Naye-post feed mein iska profile post nahi mila, isliye liquidity/buy pressure/age/volume/risk se verify kiya.",
  };
}
function VerifyBadge({ v, big = false }: { v: VerifyResult; big?: boolean }) {
  const cls = v.verdict === "REAL"
    ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-300"
    : v.verdict === "FAKE"
      ? "border-rose-400/60 bg-rose-400/10 text-rose-300"
      : "border-amber-400/60 bg-amber-400/10 text-amber-300";
  return (
    <span title={v.detail}
      className={`inline-flex items-center gap-1 rounded-full border font-extrabold tracking-[0.08em] ${cls} ${big ? "px-3 py-1 text-[11px] sm:text-xs" : "px-2 py-0.5 text-[10px]"}`}>
      {v.verdict === "REAL" ? <BadgeCheck size={big ? 14 : 12} /> : v.verdict === "FAKE" ? <ShieldAlert size={big ? 14 : 12} /> : <ShieldCheck size={big ? 14 : 12} />}
      {v.label}
    </span>
  );
}

/** Trade time + time-exit countdown — apna 1s tick, poori screen
 *  re-render nahi hoti. Limit khatam = AI exit + naya verified trade. */
function HoldTimer({ buyAt, limitMins, big = false }: { buyAt: number | null; limitMins: number; big?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!buyAt) {
    return (
      <span className={`font-mono2 font-bold text-[var(--dim)] ${big ? "text-xs sm:text-sm" : "text-[11px]"}`}>
        TIME LIMIT {limitMins} MIN — ZYADA TIME LAGA TO AI EXIT + NAYA TRADE
      </span>
    );
  }
  const heldMs = Math.max(0, now - buyAt);
  const leftMs = limitMins * 60_000 - heldMs;
  return (
    <span className={`font-mono2 font-extrabold tabular-nums ${big ? "text-xs sm:text-sm" : "text-[11px]"} ${leftMs <= 0 ? "text-rose-300" : leftMs < 5 * 60_000 ? "text-amber-300" : "text-[var(--dim)]"}`}
      aria-label={`Trade ${fmtHoldClock(heldMs)} se live hai, time exit mein ${leftMs > 0 ? fmtHoldClock(leftMs) : "samay poora"}`}>
      ⏱ TRADE TIME {fmtHoldClock(heldMs)} · {leftMs > 0 ? `TIME EXIT IN ${fmtHoldClock(leftMs)}` : "TIME POORA — AI EXIT + NAYA TRADE LEGA"}
    </span>
  );
}

function MemeAlertCard({ t, big = false, streamSafe = false, isNew = false, reopened = false, onChart, onClose }: {
  t: MemeAlert; big?: boolean; streamSafe?: boolean; isNew?: boolean; reopened?: boolean;
  onChart: (t: MemeAlert) => void; onClose?: () => void;
}) {
  const { checks, verifiedCount } = alertResearch(t);
  const v = verdict(t);
  const hue = hueOf(t);
  return (
    <article
      role={big ? "alert" : undefined}
      aria-label={`Naya meme coin post ${t.symbol}, AI score ${aiScore(t)}, account research ${verifiedCount} of ${checks.length} checks pass. Card par click karne se chart khulta hai, baar-baar click kar sakte ho.`}
      title={`${t.symbol} — card par kahin bhi click karo, chart khulega (baar-baar click kar sakte ho)`}
      onClick={(e) => {
        /* RE-CLICKABLE alert: poora card clickable hai. Andar ke link/button
         * apna kaam karenge, baaki kahin bhi click = chart. Band karke
         * phir click karne par bhi wahi chart dobara khulta hai. */
        if ((e.target as HTMLElement).closest("a, button")) return;
        onChart(t);
      }}
      className={`relative cursor-pointer overflow-hidden rounded-3xl border border-amber-400/50 bg-[#11161f]/95 shadow-[0_30px_80px_rgba(0,0,0,0.27),0_0_50px_rgba(240,185,11,0.25)] transition hover:border-amber-300/80 ${big ? "alert-in p-4 sm:p-5" : "p-3.5"}`}
      style={{ borderLeft: `5px solid ${hue}` }}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#f0b90b]" aria-hidden="true" />
      {big && PARTICLES.map((p, i) => (
        <span key={i} className="particle" aria-hidden="true"
          style={{ background: p.color, animationDelay: `${p.delay}s`, "--px": `${p.x}px`, "--py": `${p.y}px` } as CSSProperties} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <span className="live-badge inline-flex items-center gap-1.5 rounded-full bg-[#f6465d] px-3 py-1.5 text-[11px] font-extrabold tracking-[0.16em] text-white sm:text-xs">
          <Rocket size={14} className="arrow-bounce" /> {reopened ? "↻ ALERT PHIR SE KHOLA — BAND KARNE TAK RAHEGA" : isNew ? "NEW MEME COIN POST AAYA!" : "NEW MEME COIN POST"}
        </span>
        <VerifyBadge v={verifyToken(t, t)} big />
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.12em] text-emerald-300 sm:text-[11px]">
          <BadgeCheck size={13} /> PROFILE LINKS POSTED · {verifiedCount}/{checks.length} CHECK PASS
        </span>
        {t.boosted && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.12em] text-amber-300">
            <Flame size={12} /> BOOSTED
          </span>
        )}
        {t.cto && (
          <span className="rounded-full border border-blue-400/50 bg-blue-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.12em] text-blue-200">
            CTO — COMMUNITY TAKEOVER
          </span>
        )}
        {onClose && (
          <button type="button" onClick={onClose} aria-label={`${t.symbol} notification band karo`}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-full border hairline text-[var(--dim)] transition hover:text-[#eaecef]">
            <X size={16} />
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-3">
        <ScoreRing score={aiScore(t)} color={hue} />
        <div className="min-w-0 flex-1">
          <p className={`font-display break-words font-extrabold leading-tight ${big ? "text-2xl sm:text-4xl" : "text-2xl"}`} style={{ color: hue }}>
            {t.symbol}
            <span className={`ml-2 align-middle rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold tracking-[0.12em] ${verdictStyle[v]}`}>
              AI {v === "BUY" ? "LIVE BUY" : v}
            </span>
          </p>
          <p className="mt-1 break-words text-sm font-bold leading-snug text-[#c9d1d9]">{t.name}</p>
          <p className="text-[11px] font-extrabold tracking-[0.16em] text-[var(--dim)]">
            {chainLabel(t.chain).toUpperCase()} · {t.dex.toUpperCase()} · PAIR AGE {fmtAge(t)} · RISK {riskScore(t)}/100
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-mono2 font-extrabold leading-none ${big ? "text-2xl sm:text-3xl" : "text-xl"}`}>{fmtPrice(t.priceUsd)}</p>
          <p className={`font-mono2 mt-1 text-sm font-extrabold ${t.changeH1 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
            {t.changeH1 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(t.changeH1))} / 1H
            <span className={`ml-1.5 ${t.changeH24 >= 0 ? "text-emerald-300/80" : "text-rose-300/80"}`}>{fmtPct(t.changeH24, true)} 24H</span>
          </p>
        </div>
      </div>

      <div className="font-mono2 mt-3 grid grid-cols-4 gap-1.5 text-center">
        {[
          ["LIQUIDITY", `$${fmtK(t.liquidityUsd)}`],
          ["MARKET CAP", `$${fmtK(t.marketCap || t.fdv)}`],
          ["VOLUME 1H", `$${fmtK(t.volumeH1)}`],
          ["BUY/SELL 1H", `${t.buysH1}/${t.sellsH1}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border hairline bg-[#0e1219]/50 px-1 py-2">
            <p className="text-[9px] font-extrabold tracking-[0.14em] text-[var(--dim)]">{label}</p>
            <p className={`mt-0.5 truncate font-extrabold ${big ? "text-base sm:text-lg" : "text-sm"}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.04] p-3">
        <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.18em] text-emerald-300">
          <ShieldCheck size={14} /> ACCOUNT VERIFY RESEARCH — AI CHECK
        </p>
        <ul className="mt-2 grid grid-cols-1 gap-1.5 min-[520px]:grid-cols-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-2 text-xs font-semibold sm:text-[13px]">
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${c.ok ? "bg-emerald-400/20 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`} aria-hidden="true">
                {c.ok ? <Check size={12} /> : <X size={12} />}
              </span>
              <span className="min-w-0">
                <span className="font-bold">{c.label}</span>{" "}
                <span className="text-[var(--dim)]">— {c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
        {t.profileLinks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {t.profileLinks.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer"
                aria-label={`${t.symbol} ka ${l.label} account kholo verify karne ke liye (opens in new tab)`}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/45 bg-blue-400/10 px-3 py-1.5 text-[11px] font-extrabold tracking-wide text-blue-200 transition hover:bg-blue-400/20">
                {l.type === "telegram" ? <Send size={12} /> : l.type === "website" ? <Globe size={12} /> : <ExternalLink size={12} />}
                {l.label.toUpperCase()} CHECK
              </a>
            ))}
          </div>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">
          Links coin ne DexScreener profile par post kiye hain, Sir — account asli hai ya nahi, link khol ke
          followers/activity khud verify karo. Naya meme coin = sabse zyada risk, rug bhi ho sakta hai.
        </p>
      </div>

      {t.description && (
        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--dim)] sm:text-[13px]">{t.description}</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onChart(t)}
          aria-label={`${t.symbol} ka live chart dekho`}
          className="btn-gold font-display inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold tracking-wide">
          <ChartCandlestick size={16} /> CHART DEKHO LIVE
        </button>
        {!streamSafe && <CopyCa address={t.address} symbol={t.symbol} />}
        {t.pairUrl && (
          <a href={t.pairUrl} target="_blank" rel="noopener noreferrer"
            aria-label={`${t.symbol} DexScreener par verify karo (opens in new tab)`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-400/10 px-4 py-3 text-xs font-extrabold tracking-wide text-amber-200 transition hover:bg-amber-400/20">
            <ExternalLink size={14} /> DEXSCREENER VERIFY
          </a>
        )}
        {streamSafe && (
          <span className="text-[11px] font-bold tracking-[0.12em] text-[var(--dim)]">
            CA STREAM PAR HIDDEN · COMMENT MEIN COIN KA NAAM LIKHO
          </span>
        )}
        <span className="w-full text-[10px] font-extrabold tracking-[0.16em] text-amber-200/80">
          ↻ YE ALERT RE-CLICKABLE HAI — CARD PAR KAHIN BHI CLICK KARO, CHART KHULEGA · BAND HO JAYE TO BELL HISTORY SE PHIR KHOLO
        </span>
      </div>
    </article>
  );
}

type NotifItem = {
  id: string;
  kind: "newcoin" | "buy" | "sell" | "target" | "stop";
  title: string;
  detail: string;
  at: number;
  /** RE-CLICKABLE: alert ke saath coin ka snapshot rakha hai, taaki bell
   *  history / browser notification par baar-baar click karke wahi alert
   *  card ya chart phir khul sake — feed se coin hat jaye tab bhi. */
  symbol?: string;
  address?: string;
  chain?: string;
  alertCoin?: MemeAlert;
  coin?: Token;
  /** Kitni baar ye alert phir khola gaya (history mein dikhta hai). */
  clicks?: number;
};

/** Ambient particle field drifting behind the whole terminal (pure decoration). */
function AmbientCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let w = 0; let h = 0;
    type P = { x: number; y: number; r: number; vx: number; vy: number; color: string; a: number };
    let parts: P[] = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(90, Math.max(36, Math.round(w / 14)));
      parts = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.7 + Math.random() * 1.9,
        vx: (Math.random() - 0.5) * 0.16,
        vy: -(0.08 + Math.random() * 0.3),
        color: ["152,162,179", "240,185,11", "91,141,239"][Math.floor(Math.random() * 3)] ?? "152,162,179",
        a: 0.05 + Math.random() * 0.16,
      }));
    };
    const draw = () => {
      ctx2d.clearRect(0, 0, w, h);
      for (const p of parts) {
        ctx2d.beginPath();
        ctx2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx2d.fillStyle = `rgba(${p.color},${p.a})`;
        ctx2d.shadowColor = `rgba(${p.color},0.9)`;
        ctx2d.shadowBlur = 0;
        ctx2d.fill();
        p.x += p.vx; p.y += p.vy;
        if (p.y < -6) { p.y = h + 6; p.x = Math.random() * w; }
        if (p.x < -6) p.x = w + 6;
        if (p.x > w + 6) p.x = -6;
      }
      ctx2d.shadowBlur = 0;
      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw);
    };
    resize();
    draw();
    const onResize = () => { resize(); if (reduced) draw(); };
    const onVis = () => { if (!document.hidden && !reduced) { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); } };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 opacity-50" />;
}

/** Real IST clock ticking every second in the command bar. */
function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="font-mono2 hidden shrink-0 items-center gap-1.5 rounded-full border hairline px-2.5 py-1 text-[11px] font-semibold text-[var(--dim)] md:inline-flex"
      aria-label={`India time ${now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}`}>
      <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-[#5b8def]" aria-hidden="true" />
      {now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })} IST
    </span>
  );
}

function Equalizer({ className = "" }: { className?: string }) {
  return (
    <span className={`eq ${className}`} aria-hidden="true">
      <span /><span /><span /><span />
    </span>
  );
}

function TweenInt({ value }: { value: number }) {
  const v = useAnimatedNumber(value, 700);
  return <>{Math.round(v)}</>;
}

type TickChip = { id: string; symbol: string; dir: "up" | "down"; pct: number; price: number; priceLabel: string };

/** One open live trade (real coin, real price), animated: chart, rolling P&L, TP/SL gauge. */
function LivePositionCard({ pos, livePrice, hasLive, history, buyTime, closing, onClose, onChart }: {
  pos: Position;
  livePrice: number;
  hasLive: boolean;
  history: number[];
  buyTime?: string;
  closing: boolean;
  onClose: () => void;
  onChart: () => void;
}) {
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  const prevRef = useRef(livePrice);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = livePrice;
    if (prev > 0 && livePrice !== prev) {
      setFlash(livePrice > prev ? "up" : "down");
      const id = setTimeout(() => setFlash(""), 950);
      return () => clearTimeout(id);
    }
  }, [livePrice]);

  const value = pos.quantity * livePrice;
  const diff = value - pos.costUsd;
  const diffPct = pos.avgPrice > 0 ? ((livePrice - pos.avgPrice) / pos.avgPrice) * 100 : 0;
  const plan = planFor(pos.chain);
  const fmt = (price: number) => fmtPosPrice(pos.chain, price);
  const progress = Math.min(100, Math.max(0, ((diffPct + plan.stop) / (plan.stop + plan.target)) * 100));
  const up = diff >= 0;

  return (
    <li className={`border-beam relative overflow-hidden rounded-2xl border p-3.5 ${up ? "glow-profit border-emerald-400/40" : "glow-loss border-rose-400/35"} ${flash === "up" ? "flash-bg-up" : flash === "down" ? "flash-bg-down" : "bg-emerald-400/[0.04]"}`}>
      <div className="flex items-center gap-2">
        <span className="pulse-dot shrink-0" aria-hidden="true" />
        {hasLive && <Equalizer className={up ? "text-emerald-300" : "text-rose-300"} />}
        <span className="font-display font-extrabold text-[#fcd535]">{pos.symbol}</span>
        <span className="text-[10px] font-semibold tracking-[0.14em] text-[var(--dim)]">{chainLabel(pos.chain).toUpperCase()}</span>
        <span className={`font-mono2 ml-auto flex items-center gap-1 text-base font-extrabold ${up ? "text-emerald-300" : "text-rose-300"}`}>
          <span className={up ? "arrow-bounce" : "arrow-bounce-down"} aria-hidden="true">{up ? "▲" : "▼"}</span>
          <TweenMoney value={diff} signed /> (<TweenPct value={diffPct} />)
        </span>
      </div>

      <LiveTradeChart entry={pos.avgPrice}
        sl={pos.avgPrice * (1 - plan.stop / 100)} tp={pos.avgPrice * (1 + plan.target / 100)}
        history={history} live={livePrice} up={up} fmt={fmt} />

      <dl className="font-mono2 mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Entry</dt><dd className="font-semibold">{fmt(pos.avgPrice)}</dd></div>
        <div className="flex justify-between gap-2">
          <dt className="text-[var(--dim)]">{hasLive ? "Live" : "Price"}</dt>
          <dd className={`price-flash font-semibold ${flash === "up" ? "flash-up" : flash === "down" ? "flash-down" : ""}`}>{fmt(livePrice)}</dd>
        </div>
        <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Lagaya</dt><dd className="font-semibold">${pos.costUsd.toFixed(2)}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Ab value</dt><dd className="font-semibold"><TweenMoney value={value} /></dd></div>
      </dl>

      <div className="mt-3" aria-label={`${pos.symbol} is ${diffPct.toFixed(1)} percent from entry, stop loss minus ${plan.stop} percent, target plus ${plan.target} percent`}>
        <div className="shimmer-sweep relative h-2.5 rounded-full bg-gradient-to-r from-rose-500/70 via-white/10 to-emerald-400/80">
          <span className="knob-pulse absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b0e13] bg-[#eaecef] transition-all duration-1000"
            style={{ left: `${progress}%` }} />
        </div>
        <div className="font-mono2 mt-1.5 flex justify-between text-[10px] text-[var(--dim)]">
          <span className="text-rose-300">SL −{plan.stop}% {fmt(pos.avgPrice * (1 - plan.stop / 100))}</span>
          <span className="text-emerald-300">TP +{plan.target}% {fmt(pos.avgPrice * (1 + plan.target / 100))}</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {pos.address && isMemeChain(pos.chain) && <CopyCa address={pos.address} symbol={pos.symbol} />}
        {pos.address && !isMemeChain(pos.chain) && (
          <span className="rounded-md border border-blue-400/40 bg-blue-400/10 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.1em] text-blue-200">
            {CLASS_LABEL[classOfChain(pos.chain)]}
          </span>
        )}
        {pos.address && <ChartButton symbol={pos.symbol} compact onClick={onChart} />}
        {buyTime && <span className="text-[11px] text-[var(--dim)]">{buyTime} se live</span>}
        <button type="button" disabled={closing} onClick={onClose}
          aria-label={`Close live trade ${pos.symbol} now at real price`}
          className="ml-auto shrink-0 whitespace-nowrap rounded-full border border-rose-400/50 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-rose-200 transition hover:bg-rose-400/10 disabled:opacity-40">
          CLOSE NOW
        </button>
      </div>
    </li>
  );
}


/** CHART option in front of a coin — opens the full real candle chart. */
function ChartButton({ symbol, onClick, compact = false }: {
  symbol: string; onClick: () => void; compact?: boolean;
}) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }}
      aria-label={`See ${symbol} coin chart`}
      className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-[#f0b90b]/60 bg-[#f0b90b]/15 font-extrabold tracking-[0.1em] text-[#fcd535] shadow-[0_0_16px_rgba(240,185,11,0.18)] transition hover:bg-[#f0b90b]/30 ${
        compact ? "px-2 py-1 text-[10px]" : "px-3 py-1.5 text-[11px]"}`}>
      <ChartCandlestick size={compact ? 12 : 14} /> CHART
    </button>
  );
}

type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

/** Real OHLCV candle / line chart with volume (GeckoTerminal data).
 *  Trade hai to ENTRY / SL / TP ki dashed lines + shaded zones chart par
 *  hi dikhte hain — scale teeno levels ko include karta hai. */
function CandleChart({ candles, style, symbol, fmt = fmtPrice, trade = null, height = 300, fill = false }: {
  candles: Candle[]; style: "candle" | "line"; symbol: string;
  fmt?: (price: number) => string; trade?: TradeLines | null;
  height?: number; fill?: boolean;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const W = 720; const H = Math.max(110, Math.round(height)); const PADL = 8; const PADR = 86;
  const PADT = H >= 240 ? 14 : 8;
  const VOLH = H >= 240 ? 42 : 24; const priceH = H - PADT - VOLH - 22;
  const hi = Math.max(...candles.map((c) => c.h), ...(trade ? [trade.tp, trade.entry] : []));
  const lo = Math.min(...candles.map((c) => c.l), ...(trade ? [trade.sl, trade.entry] : []));
  const pad = (hi - lo) * 0.08 || hi * 0.05 || 1;
  const top = hi + pad; const bottom = Math.max(0, lo - pad);
  const y = (price: number) => PADT + (1 - (price - bottom) / (top - bottom || 1)) * priceH;
  const step = (W - PADL - PADR) / Math.max(candles.length, 1);
  const bw = Math.max(2, Math.min(14, step * 0.62));
  const maxV = Math.max(...candles.map((c) => c.v), 1);
  const last = candles[candles.length - 1];
  const first = candles[0];
  const mid = candles[Math.floor(candles.length / 2)];
  const up = (last?.c ?? 0) >= (first?.o ?? 0);
  const linePts: Pt[] = candles.map((c, i) => ({ x: PADL + step * (i + 0.5), y: y(c.c) }));
  const line = smoothPath(linePts);
  const fmtTime = (t: number) => new Date(t * 1000).toLocaleString([], {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  /* ENTRY / SL / TP label pills — lines paas hon (forex) to pills ko
     thoda upar-neeche karke overlap roko, line apni jagah rehti hai. */
  const tradeLevels = trade ? [
    { key: "tp", text: `${trade.plan ? "AI PLAN " : ""}TP +${trade.targetPct}% ${fmt(trade.tp)}`, price: trade.tp, color: "#0ecb81", fill: "#052e1b" },
    { key: "entry", text: `${trade.plan ? "AI PLAN ENTRY" : "ENTRY"} ${fmt(trade.entry)}`, price: trade.entry, color: "#f0b90b", fill: "#33230a" },
    { key: "sl", text: `${trade.plan ? "AI PLAN " : ""}SL −${trade.stopPct}% ${fmt(trade.sl)}`, price: trade.sl, color: "#f6465d", fill: "#2b1116" },
  ].map((lv) => ({ ...lv, lineY: y(lv.price), labelY: y(lv.price) })) : [];
  const sortedLabels = [...tradeLevels].sort((a, b) => a.labelY - b.labelY);
  for (let i = 1; i < sortedLabels.length; i++) {
    const prev = sortedLabels[i - 1];
    const cur = sortedLabels[i];
    if (prev && cur && cur.labelY - prev.labelY < 24) cur.labelY = prev.labelY + 24;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={fill ? "absolute inset-0 h-full w-full" : "w-full"} role="img"
      aria-label={`${symbol} real price chart, ${candles.length} candles, high ${fmt(hi)}, low ${fmt(lo)}, last ${last ? fmt(last.c) : ""}${trade ? `, entry ${fmt(trade.entry)}, stop loss ${fmt(trade.sl)}, target ${fmt(trade.tp)}` : ""}`}>
      <defs>
        <linearGradient id={`cf-${rawId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={up ? "#0ecb81" : "#f6465d"} stopOpacity="0.32" />
          <stop offset="100%" stopColor={up ? "#0ecb81" : "#f6465d"} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const price = bottom + (top - bottom) * f;
        return (
          <g key={f}>
            <line x1={PADL} x2={W - PADR} y1={y(price)} y2={y(price)}
              stroke="rgba(199,210,254,.07)" strokeDasharray="3 5" />
            <text x={W - PADR + 6} y={y(price) + 4} fill="rgba(152,162,179,0.85)"
              fontSize="11" fontFamily="IBM Plex Mono, monospace">{fmt(price)}</text>
          </g>
        );
      })}
      {candles.map((c, i) => {
        const cx = PADL + step * (i + 0.5);
        const candleUp = c.c >= c.o;
        const color = candleUp ? "#0ecb81" : "#f6465d";
        const volH = Math.max(1, (c.v / maxV) * (VOLH - 6));
        return (
          <g key={c.t}>
            <rect x={cx - bw / 2} y={H - 22 - volH} width={bw} height={volH}
              fill={color} opacity="0.35" rx="1" />
            {style === "candle" && (
              <>
                <line x1={cx} x2={cx} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1.4" />
                <rect x={cx - bw / 2} y={y(Math.max(c.o, c.c))} width={bw}
                  height={Math.max(1.6, Math.abs(y(c.o) - y(c.c)))}
                  fill={color} rx="1"
                  style={{ filter: `drop-shadow(0 0 5px ${color}55)` }} />
              </>
            )}
          </g>
        );
      })}
      {style === "line" && (
        <>
          <path d={`${line} L${W - PADR},${H - 22 - VOLH} L${PADL},${H - 22 - VOLH} Z`}
            fill={`url(#cf-${rawId})`} className="chart-area" />
          <path d={line} fill="none" stroke={up ? "#0ecb81" : "#f6465d"} strokeWidth="2.6"
            strokeLinejoin="round" strokeLinecap="round" pathLength={100} className="chart-draw"
            style={{ filter: `drop-shadow(0 6px 14px ${up ? "#0ecb81" : "#f6465d"}55)` }} />
        </>
      )}
      {trade && (
        <g aria-hidden="true">
          <rect x={PADL} y={Math.min(y(trade.tp), y(trade.entry))} width={W - PADL - PADR}
            height={Math.abs(y(trade.entry) - y(trade.tp))} fill="#0ecb81" opacity="0.06" />
          <rect x={PADL} y={Math.min(y(trade.entry), y(trade.sl))} width={W - PADL - PADR}
            height={Math.abs(y(trade.sl) - y(trade.entry))} fill="#f6465d" opacity="0.06" />
          {tradeLevels.map((lv) => {
            const pillW = lv.text.length * 7.4 + 16;
            const pillY = Math.max(PADT + 1, Math.min(PADT + priceH - 21, lv.labelY - 10));
            return (
              <g key={lv.key}>
                <line x1={PADL} x2={W - PADR} y1={lv.lineY} y2={lv.lineY}
                  stroke={lv.color} strokeWidth="1.8" strokeDasharray="8 5" opacity="0.95"
                  style={{ filter: `drop-shadow(0 0 5px ${lv.color}99)` }} />
                <rect x={PADL + 4} y={pillY} width={pillW} height="20" rx="6"
                  fill={lv.fill} stroke={lv.color} strokeWidth="1.1"
                  style={{ filter: `drop-shadow(0 2px 8px rgba(0,0,0,0.21))` }} />
                <text x={PADL + 12} y={pillY + 14} fill={lv.color} fontSize="12"
                  fontWeight="800" fontFamily="IBM Plex Mono, monospace">{lv.text}</text>
              </g>
            );
          })}
        </g>
      )}
      {last && (
        <g>
          <line x1={PADL} x2={W - PADR} y1={y(last.c)} y2={y(last.c)}
            stroke={up ? "#0ecb81" : "#f6465d"} strokeWidth="1" strokeDasharray="5 4" opacity="0.8"
            style={{ transition: "y1 0.6s ease, y2 0.6s ease" }} />
          <rect x={W - PADR + 2} y={y(last.c) - 10} width={PADR - 6} height="20" rx="5"
            style={{ transition: "y 0.6s ease" }}
            fill={up ? "#14532d" : "#5b1f1a"} stroke={up ? "#0ecb81" : "#f6465d"} strokeWidth="0.8" />
          <text x={W - PADR + 8} y={y(last.c) + 4} fill="#eaecef" fontSize="11.5"
            fontWeight="700" fontFamily="IBM Plex Mono, monospace">{fmt(last.c)}</text>
          <circle cx={PADL + step * (candles.length - 0.5)} cy={y(last.c)} r="3.4"
            fill="#eaecef" stroke={up ? "#0ecb81" : "#f6465d"} strokeWidth="2" />
          <circle cx={PADL + step * (candles.length - 0.5)} cy={y(last.c)} r="3.4" fill="none"
            stroke={up ? "#0ecb81" : "#f6465d"} strokeWidth="1.5">
            <animate attributeName="r" values="3.4;12" dur="1.7s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.85;0" dur="1.7s" repeatCount="indefinite" />
          </circle>
        </g>
      )}
      {first && <text x={PADL} y={H - 6} fill="rgba(152,162,179,0.8)" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">{fmtTime(first.t)}</text>}
      {mid && <text x={W / 2 - 40} y={H - 6} fill="rgba(152,162,179,0.8)" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">{fmtTime(mid.t)}</text>}
      {last && <text x={W - PADR - 92} y={H - 6} fill="rgba(152,162,179,0.8)" fontSize="10.5" fontFamily="IBM Plex Mono, monospace">{fmtTime(last.t)}</text>}
    </svg>
  );
}

/** Live price tick for one coin, har 3 second real source se (DexScreener /
 *  Kraken / Yahoo). Chart ka last candle aur price tag isi se move karta hai —
 *  pehle chart 30s par atka rehta tha, isliye price frozen lagta tha. */
function useLivePrice(token: Token | null) {
  const tick = useQuery({
    queryKey: ["live-tick", token?.chain ?? "", token?.address.toLowerCase() ?? ""],
    queryFn: () => api.getPrices({ items: [{ address: token?.address ?? "", chain: token?.chain ?? "" }] }),
    enabled: !!token?.address,
    refetchInterval: 3000,
    staleTime: 2000,
  });
  const price = tick.data?.prices.find(
    (x) => token && x.chain === token.chain
      && x.address.toLowerCase() === token.address.toLowerCase(),
  )?.priceUsd ?? null;
  const prevRef = useRef<{ addr: string; price: number }>({ addr: "", price: 0 });
  const [dir, setDir] = useState<"up" | "down" | "">("");
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    if (!token || price === null || price <= 0) return;
    const key = tokenKey(token);
    const prev = prevRef.current;
    if (prev.addr === key && prev.price > 0 && price !== prev.price) {
      setDir(price > prev.price ? "up" : "down");
      setTicks((n) => n + 1);
      const id = setTimeout(() => setDir(""), 900);
      prevRef.current = { addr: key, price };
      return () => clearTimeout(id);
    }
    prevRef.current = { addr: key, price };
  }, [token, price]);
  return { price, dir, ticks, fetchedAt: tick.data?.fetchedAt ?? null, isFetching: tick.isFetching };
}

/** Last candle ko live tick se update karo: close = live price, high/low
 *  expand — chart price har tick par sach mein move karta hai. */
function mergeLiveCandle(candles: Candle[], livePrice: number | null): Candle[] {
  if (!livePrice || livePrice <= 0 || candles.length === 0) return candles;
  const last = candles[candles.length - 1];
  if (!last || last.c === livePrice) return candles;
  /* Candle scale live price se hazaaron guna alag hai to merge mat karo —
     warna last candle $1 se $0.00005 girta dikhega (−100% jhooth). Server
     sahi side ke candles lata hai; ye guard tab tak chart saaf rakhta hai. */
  const ratio = last.c / livePrice;
  if (ratio > 8 || ratio < 1 / 8) return candles;
  return [...candles.slice(0, -1), {
    ...last, c: livePrice, h: Math.max(last.h, livePrice), l: Math.min(last.l, livePrice),
  }];
}

/** Chart ke poore window ka asli samay label. Pehle 15m timeframe par
 *  96 candle (24 ghante) ka change "15M +x%" likh kar dikh raha tha —
 *  label galat tha, data window ka tha. Ab label window ka hai. */
function chartWindowLabel(candles: Candle[]): string {
  const first = candles[0];
  const last = candles[candles.length - 1];
  if (!first || !last || last.t <= first.t) return "WINDOW";
  const hours = (last.t - first.t) / 3600;
  if (hours < 1.5) return `${Math.max(1, Math.round(hours * 60))}M WINDOW`;
  if (hours < 48) return `${Math.round(hours)}H WINDOW`;
  return `${Math.round(hours / 24)}D WINDOW`;
}

/** Chart ke upar ENTRY / SL / TP ke bade chips — chart lines ke saath
 *  yehi price stream par door se bhi padhe jate hain. */
function TradeLineLegend({ trade, fmt, big = false }: {
  trade: TradeLines; fmt: (price: number) => string; big?: boolean;
}) {
  const chips = [
    { label: trade.plan ? "AI PLAN ENTRY" : "ENTRY", value: fmt(trade.entry), cls: "border-amber-400/60 bg-amber-400/10 text-amber-200" },
    { label: `${trade.plan ? "AI PLAN " : ""}SL −${trade.stopPct}%`, value: fmt(trade.sl), cls: "border-rose-400/60 bg-rose-400/10 text-rose-200" },
    { label: `${trade.plan ? "AI PLAN " : ""}TP +${trade.targetPct}%`, value: fmt(trade.tp), cls: "border-emerald-400/60 bg-emerald-400/10 text-emerald-200" },
  ];
  return (
    <div className="mt-2 flex flex-wrap gap-1.5 px-1" role="status"
      aria-label={`${trade.plan ? "AI plan levels" : "Trade levels"} chart par: entry ${fmt(trade.entry)}, stop loss ${fmt(trade.sl)}, target ${fmt(trade.tp)}`}>
      {chips.map((chip) => (
        <span key={chip.label}
          className={`font-mono2 inline-flex items-center gap-1.5 rounded-full border font-extrabold ${chip.cls} ${big ? "px-4 py-2 text-sm sm:text-base" : "px-2.5 py-1 text-[11px] sm:text-xs"}`}>
          {chip.label} <span className="text-[#eaecef]">{chip.value}</span>
        </span>
      ))}
      <span className={`self-center font-bold tracking-[0.1em] text-[var(--dim)] ${big ? "text-xs sm:text-sm" : "text-[10px]"}`}>
        {trade.plan ? "ABHI TRADE NAHI — YE AI PLAN LINES HAIN, ENTRY LIVE PRICE PAR" : "CHART PAR BHI YEHI 3 LINES LIVE HAIN"}
      </span>
    </div>
  );
}

/** Inline chart on the right side of the coin: timeframe choose karke
 *  real candle chart wahi dikhta hai, popup kholne ki zaroorat nahi.
 *  Coin traded hai to ENTRY / SL / TP lines chart par dikhti hain. */
function InlineCoinChart({ token, defaultTf = "15m", big = false, trade = null, fill = false }: {
  token: Token; defaultTf?: ChartTf; big?: boolean; trade?: TradeLines | null;
  /* fill: chart apne container ki poori height leta hai (stream mode mein
     neeche blank space nahi bachta — chart hi main focus hai). */
  fill?: boolean;
}) {
  const [tf, setTf] = useState<ChartTf>(defaultTf);
  const [style, setStyle] = useState<"candle" | "line">("candle");
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const [chartBox, setChartBox] = useState<{ w: number; h: number }>({ w: 720, h: 300 });
  useEffect(() => {
    if (!fill || !chartBoxRef.current) return;
    const el = chartBoxRef.current;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setChartBox((prev) =>
          Math.abs(prev.w - r.width) > 2 || Math.abs(prev.h - r.height) > 2
            ? { w: r.width, h: r.height } : prev);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill]);
  const fillChartHeight = Math.min(680, Math.max(110, (720 * chartBox.h) / Math.max(chartBox.w, 1)));
  const chart = useQuery({
    queryKey: ["coin-chart", token.chain, token.pairAddress, tf],
    queryFn: () => api.getCoinChart({ chain: token.chain, pairAddress: token.pairAddress, timeframe: tf, livePrice: token.priceUsd > 0 ? token.priceUsd : undefined }),
    enabled: !!token.pairAddress,
    refetchInterval: 10000,
    staleTime: 5000,
  });
  const live = useLivePrice(token);
  const candles = mergeLiveCandle(chart.data?.candles ?? [], live.price);
  const first = candles[0];
  const last = candles[candles.length - 1];
  const periodChange = first && last && first.o > 0 ? ((last.c - first.o) / first.o) * 100 : 0;
  return (
    <div id="coin-chart-right" className={`scroll-mt-24 rounded-2xl border border-blue-400/40 bg-[#0e1219]/80 px-2.5 py-2.5 shadow-[0_0_32px_rgba(91,141,239,0.16)] sm:px-3.5 ${fill ? "flex h-full min-h-0 flex-col overflow-hidden" : ""}`}
      aria-label={`${token.symbol} chart right side, timeframe ${tf}`}>
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        <span className={`mr-1 inline-flex items-center gap-1.5 font-extrabold tracking-[0.16em] text-[#5b8def] ${big ? "text-sm sm:text-base" : "text-[10px] sm:text-[11px]"}`}>
          <ChartCandlestick size={big ? 18 : 14} /> {token.symbol} CHART{fill ? "" : " · TIMEFRAME CHOOSE KARO"}
        </span>
        {CHART_TFS.map((v) => (
          <button key={v} type="button" onClick={() => setTf(v)} aria-pressed={tf === v}
            aria-label={`Coin chart timeframe ${v}`}
            className={`font-mono2 rounded-full font-extrabold transition ${fill ? "px-3.5 py-1.5 text-sm sm:px-4" : big ? "px-4 py-2.5 text-base sm:px-5 sm:text-lg" : "px-2.5 py-1.5 text-[11px] sm:px-3 sm:text-xs"} ${
              tf === v ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_16px_rgba(91,141,239,0.19)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
            {v.toUpperCase()}
          </button>
        ))}
        <span className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" aria-hidden="true" />
        {(["candle", "line"] as const).map((v) => (
          <button key={v} type="button" onClick={() => setStyle(v)} aria-pressed={style === v}
            aria-label={`${v === "candle" ? "Candle" : "Line"} chart style right side`}
            className={`rounded-full px-2.5 py-1.5 text-[11px] font-extrabold tracking-wide transition sm:text-xs ${
              style === v ? "bg-emerald-400 text-emerald-950" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
            {v === "candle" ? "CANDLE" : "LINE"}
          </button>
        ))}
        {chart.isFetching && <RefreshCw size={14} className="animate-spin text-[#f0b90b]" aria-label="Chart update ho raha hai" />}
        {last && (
          <span className={`font-mono2 ml-auto text-[11px] font-bold sm:text-xs ${periodChange >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
            {chartWindowLabel(candles)} {fmtPct(periodChange, true)}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-1" aria-label={`${token.symbol} live price tick`}>
        <span className="pulse-dot" aria-hidden="true" />
        <span className={`price-flash font-mono2 font-extrabold leading-none ${fill ? "text-2xl sm:text-3xl" : big ? "text-3xl sm:text-4xl" : "text-base sm:text-lg"} ${live.dir === "up" ? "flash-up" : live.dir === "down" ? "flash-down" : "text-[#fcd535]"}`}>
          {fmtTokPrice(token, live.price ?? token.priceUsd)}
        </span>
        <span className={`font-bold tracking-[0.12em] text-emerald-300 ${big ? "text-sm" : "text-[10px]"}`}>
          LIVE PRICE · HAR 3 SECOND UPDATE{live.ticks > 0 ? ` · ${live.ticks} TICKS` : ""}
          {live.fetchedAt ? ` · ${new Date(live.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}
        </span>
        {live.dir && <span aria-hidden="true" className={live.dir === "up" ? "arrow-bounce text-emerald-300" : "arrow-bounce-down text-rose-300"}>{live.dir === "up" ? "▲" : "▼"}</span>}
      </div>
      {trade && !fill && <TradeLineLegend trade={trade} fmt={(price) => fmtTokPrice(token, price)} big={big} />}
      <div ref={chartBoxRef} className={fill ? "relative mt-1.5 min-h-[110px] flex-1" : "mt-1.5"}>
        {chart.isPending ? (
          <div className={`flex flex-col items-center justify-center ${fill ? "absolute inset-0" : "h-[240px] sm:h-[300px]"}`} aria-label="Chart load ho raha hai">
            <RefreshCw size={24} className="animate-spin text-[#f0b90b]" />
            <p className="mt-3 text-sm font-semibold">Real chart load ho raha hai, Sir…</p>
            <p className="text-xs text-[var(--dim)]">{token.symbol} · {tf} candles · {assetClassOf(token) === "meme" ? "GeckoTerminal" : token.dex} live data</p>
          </div>
        ) : candles.length >= 1 ? (
          <CandleChart candles={candles} style={style} symbol={token.symbol} trade={trade}
            fmt={(price) => fmtTokPrice(token, price)}
            height={fill ? fillChartHeight : 300} fill={fill} />
        ) : (
          <div className={`flex flex-col items-center justify-center px-4 text-center ${fill ? "absolute inset-0" : "h-[200px]"}`}>
            <ChartCandlestick size={26} className="text-[#f0b90b]" />
            <p className="mt-3 text-sm font-semibold">{chart.data?.error || "Chart data nahi aaya, Sir."}</p>
            <p className="mt-1 text-xs text-[var(--dim)]">Timeframe badlo ya refresh karo — doosra coin choose karne par chart right side mein badal jayega.</p>
            <button type="button" onClick={() => chart.refetch()} aria-label="Refresh coin chart"
              className="btn-gold mt-4 flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold">
              <RefreshCw size={13} /> CHART REFRESH
            </button>
          </div>
        )}
      </div>
      {last && (
        <dl className={`font-mono2 mt-1 grid-cols-4 gap-2 px-1 text-center text-[11px] sm:text-xs ${fill ? "hidden" : "grid"}`}>
          {([
            ["OPEN", fmtTokPrice(token, last.o)], ["HIGH", fmtTokPrice(token, last.h)],
            ["LOW", fmtTokPrice(token, last.l)], ["CLOSE", fmtTokPrice(token, last.c)],
          ] as const).map(([label, value]) => (
            <div key={label} className="rounded-lg border hairline bg-[#0e1219]/25 px-1.5 py-1.5">
              <dt className="text-[9px] font-bold tracking-[0.14em] text-[var(--dim)]">{label}</dt>
              <dd className="mt-0.5 truncate text-[10px] font-semibold tracking-tight sm:text-xs">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}


/** Non-meme asset identity strip (crypto/forex/commodity mein CA nahi hota). */
function PairChip({ token }: { token: Token }) {
  const cls = assetClassOf(token);
  const Icon = cls === "crypto" ? Coins : cls === "forex" ? Globe : Landmark;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-400/35 bg-blue-400/[0.06] px-3 py-2.5">
      <Icon size={16} className="shrink-0 text-[#5b8def]" />
      <div className="min-w-0 flex-1">
        <p className="text-[9px] font-bold tracking-[0.22em] text-[#5b8def]">{CLASS_LABEL[cls]} · LIVE SOURCE {token.dex.toUpperCase()}</p>
        <p className="font-mono2 mt-0.5 truncate text-xs font-semibold text-[#fcd535] sm:text-sm">
          {token.symbol} · {token.name} · {fmtTokPrice(token)}
        </p>
      </div>
      <span className={`font-mono2 shrink-0 text-xs font-bold ${token.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
        {token.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(token.changeH24))} 24H
      </span>
    </div>
  );
}

/** Asset class choose chips: ALL / MEME / CRYPTO / FOREX / COMMODITY. */
function ClassChips({ universe, onChange, labelPrefix }: {
  universe: Universe; onChange: (u: Universe) => void; labelPrefix: string;
}) {
  const options: { value: Universe; label: string; icon: typeof Coins; active: string }[] = [
    { value: "all", label: "ALL ASSETS", icon: Sparkles, active: "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" },
    { value: "meme", label: "MEME", icon: Flame, active: "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" },
    { value: "crypto", label: "CRYPTO", icon: Coins, active: "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" },
    { value: "forex", label: "FOREX", icon: Globe, active: "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(91,141,239,0.17)]" },
    { value: "commodity", label: "COMMODITY", icon: Landmark, active: "bg-[#f0b90b] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.17)]" },
  ];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${labelPrefix} asset class choose karo`}>
      {options.map(({ value, label, icon: Icon, active }) => (
        <button key={value} type="button" onClick={() => onChange(value)} aria-pressed={universe === value}
          aria-label={`${labelPrefix} ${label.toLowerCase()} trade`}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold tracking-[0.08em] transition sm:text-xs ${
            universe === value ? active : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
          <Icon size={13} className="shrink-0" /> {label}
        </button>
      ))}
    </div>
  );
}

/** Full coin chart sheet: choose timeframe + candle/line, see real chart. */
function ChartSheet({ token, saved, pos, closing = false, onClose, onSelect, onAdd, onCloseTrade }: {
  token: Token;
  saved: boolean;
  pos?: Position;
  closing?: boolean;
  onClose: () => void;
  onSelect: (t: Token) => void;
  onAdd: (t: Token) => void;
  onCloseTrade?: () => void;
}) {
  const [tf, setTf] = useState<ChartTf>("15m");
  const [style, setStyle] = useState<"candle" | "line">("candle");
  const chart = useQuery({
    queryKey: ["coin-chart", token.chain, token.pairAddress, tf],
    queryFn: () => api.getCoinChart({ chain: token.chain, pairAddress: token.pairAddress, timeframe: tf, livePrice: token.priceUsd > 0 ? token.priceUsd : undefined }),
    enabled: !!token.pairAddress,
    refetchInterval: 10000,
    staleTime: 5000,
  });
  const live = useLivePrice(token);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const candles = mergeLiveCandle(chart.data?.candles ?? [], live.price);
  const first = candles[0];
  const last = candles[candles.length - 1];
  const periodChange = first && last && first.o > 0 ? ((last.c - first.o) / first.o) * 100 : 0;
  const hue = hueOf(token);
  const planEntry = live.price ?? token.priceUsd;
  const trade: TradeLines | null = pos
    ? tradeLinesFor(pos.chain, pos.avgPrice)
    : planEntry > 0 ? { ...tradeLinesFor(token.chain, planEntry), plan: true } : null;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5"
      role="dialog" aria-modal="true" aria-label={`${token.symbol} coin chart`}>
      <button type="button" aria-label="Close chart" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default" />
      <div className="event-in panel panel-gold panel-violet relative max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-b-none p-4 pb-safe sm:rounded-b-[var(--radius)] sm:p-5">
        <div className="flex items-start gap-3">
          <span className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-[10px] font-extrabold"
            style={{ color: hue, borderColor: `${hue}99`, background: `radial-gradient(circle at 32% 28%, ${hue}40, ${hue}10 65%)`, boxShadow: `0 0 22px ${hue}44` }}>
            {token.symbol.slice(0, 4)}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display truncate text-lg font-extrabold leading-tight">
              {token.symbol} <span className="text-sm font-semibold text-[var(--dim)]">{token.name} · {chainLabel(token.chain)}</span>
            </h3>
            <p className="font-mono2 mt-0.5 flex flex-wrap items-baseline gap-x-2.5 text-sm">
              <span className={`price-flash text-xl font-bold ${live.dir === "up" ? "flash-up" : live.dir === "down" ? "flash-down" : "text-[#fcd535]"}`}>{fmtTokPrice(token, live.price ?? token.priceUsd)}</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-[0.12em] text-emerald-300"><span className="pulse-dot" aria-hidden="true" /> LIVE · 3s</span>
              <span className={token.changeH24 >= 0 ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
                {token.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(token.changeH24))} 24H
              </span>
              <span className="text-xs text-[var(--dim)]">
                {assetClassOf(token) === "meme"
                  ? `Liq $${fmtK(token.liquidityUsd)} · Vol $${fmtK(token.volumeH24)}`
                  : `${CLASS_LABEL[assetClassOf(token)]} · ${token.dex} live`}
              </span>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={`Close ${token.symbol} chart`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border hairline text-[var(--dim)] transition hover:text-[#eaecef]">
            <X size={17} />
          </button>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[10px] font-bold tracking-[0.18em] text-[var(--dim)]">TIMEFRAME CHOOSE KARO</span>
          {CHART_TFS.map((v) => (
            <button key={v} type="button" onClick={() => setTf(v)} aria-pressed={tf === v}
              aria-label={`Chart timeframe ${v}`}
              className={`font-mono2 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                tf === v ? "bg-[#f0b90b] text-[#1a1405]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
              {v.toUpperCase()}
            </button>
          ))}
          <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" aria-hidden="true" />
          {(["candle", "line"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setStyle(v)} aria-pressed={style === v}
              aria-label={`${v === "candle" ? "Candle" : "Line"} chart style`}
              className={`rounded-full px-3 py-1.5 text-xs font-bold tracking-wide transition ${
                style === v ? "bg-emerald-400 text-emerald-950" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
              {v === "candle" ? "CANDLE" : "LINE"}
            </button>
          ))}
          {chart.isFetching && <RefreshCw size={14} className="animate-spin text-[#f0b90b]" aria-label="Chart update ho raha hai" />}
        </div>

        <div className="mt-2 rounded-2xl border border-amber-400/35 bg-[#0e1219]/80 px-2 py-2 shadow-[0_0_28px_rgba(240,185,11,0.14)] sm:px-3">
          {chart.isPending ? (
            <div className="flex h-[300px] flex-col items-center justify-center" aria-label="Chart load ho raha hai">
              <RefreshCw size={24} className="animate-spin text-[#f0b90b]" />
              <p className="mt-3 text-sm font-semibold">Real chart load ho raha hai, Sir…</p>
              <p className="text-xs text-[var(--dim)]">{token.symbol} · {tf} candles · {assetClassOf(token) === "meme" ? "GeckoTerminal" : token.dex} live data</p>
            </div>
          ) : candles.length >= 1 ? (
            <>
              {trade && <TradeLineLegend trade={trade} fmt={(price) => fmtTokPrice(token, price)} />}
              <CandleChart candles={candles} style={style} symbol={token.symbol} trade={trade} fmt={(price) => fmtTokPrice(token, price)} />
            </>
          ) : (
            <div className="flex h-[220px] flex-col items-center justify-center px-4 text-center">
              <ChartCandlestick size={26} className="text-[#f0b90b]" />
              <p className="mt-3 text-sm font-semibold">{chart.data?.error || "Chart data nahi aaya, Sir."}</p>
              <p className="mt-1 text-xs text-[var(--dim)]">Neeche trade/chart link se full chart dekho.</p>
              <button type="button" onClick={() => chart.refetch()}
                className="btn-gold mt-4 flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold">
                <RefreshCw size={13} /> CHART REFRESH
              </button>
            </div>
          )}
        </div>

        {/* Chart ke saath live trade box — entry/SL/TP/P&L poori details */}
        <div className="mt-3">
          <ChartTradeBox
            token={token}
            pos={pos}
            livePrice={live.price ?? token.priceUsd}
            hasLive={live.price !== null}
            closing={closing}
            onCloseTrade={onCloseTrade}
          />
        </div>

        {last && (
          <dl className="font-mono2 mt-3 grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
            {([
              ["OPEN", fmtTokPrice(token, last.o)], ["HIGH", fmtTokPrice(token, last.h)], ["LOW", fmtTokPrice(token, last.l)],
              ["CLOSE", fmtTokPrice(token, last.c)],
              [`${chartWindowLabel(candles)} CHANGE`, fmtPct(periodChange, true)],
              ["VOLUME", assetClassOf(token) === "meme" ? `$${fmtK(candles.reduce((sum, c) => sum + c.v, 0))}` : fmtK(candles.reduce((sum, c) => sum + c.v, 0))],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-xl border hairline bg-[#0e1219]/25 px-2 py-2">
                <dt className="text-[9px] font-bold tracking-[0.14em] text-[var(--dim)]">{label}</dt>
                <dd className={`mt-0.5 truncate font-semibold ${label.includes("CHANGE") ? (periodChange >= 0 ? "text-emerald-300" : "text-rose-300") : ""}`}>{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-3.5">
          {assetClassOf(token) === "meme"
            ? <CopyCa address={token.address} symbol={token.symbol} full />
            : <PairChip token={token} />}
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => { onSelect(token); onClose(); }}
            aria-label={`Select ${token.symbol} in terminal`}
            className="btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide">
            <Crosshair size={14} /> IS COIN KO SELECT KARO
          </button>
          {!saved && assetClassOf(token) === "meme" && (
            <button type="button" onClick={() => onAdd(token)}
              aria-label={`Add ${token.symbol} to My Coins`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-4 py-2.5 text-xs font-extrabold tracking-wide text-emerald-200 transition hover:bg-emerald-400/20">
              <Plus size={14} /> MY COINS MEIN ADD
            </button>
          )}
          {tradeLinks(token).map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer"
              aria-label={`${l.label} for ${token.symbol} (opens in new tab)`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#f0b90b]/40 px-3.5 py-2.5 text-xs font-bold tracking-wide text-[#5b8def] transition hover:bg-[#f0b90b]/10">
              {l.label} <ExternalLink size={13} />
            </a>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
          {assetClassOf(token) === "meme"
            ? "Chart real hai, Sir — candles GeckoTerminal live pool data se, price DexScreener se. Trade se pehle CA match karo; chart dekh ke bhi profit ki guarantee nahi hoti."
            : `Chart real hai, Sir — candles aur price ${token.dex} live data se. Chart dekh ke bhi profit ki guarantee nahi hoti.`}
        </p>
      </div>
    </div>
  );
}



/** Real Jupiter swap quote preview for a Solana meme pick: kitna SOL lagega,
 *  price impact aur route — sign karne se pehle sab saaf dikhta hai. */
function JupiterQuote({ token, amountUsd, solPrice }: {
  token: Token; amountUsd: number; solPrice: number | null;
}) {
  const solAmount = solPrice && solPrice > 0 ? amountUsd / solPrice : 0;
  const lamports = Math.floor(solAmount * 1_000_000_000);
  const quote = useQuery({
    queryKey: ["jupiter-quote", token.address, lamports],
    queryFn: async () => {
      const res = await fetch(
        `https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${token.address}&amount=${lamports}&slippageBps=300`,
        { headers: { accept: "application/json" } },
      );
      if (!res.ok) throw new Error(`Jupiter quote ${res.status}`);
      return (await res.json()) as {
        priceImpactPct?: string;
        routePlan?: Array<{ swapInfo?: { label?: string } }>;
      };
    },
    enabled: lamports > 0,
    staleTime: 20000,
    retry: 1,
  });
  if (lamports <= 0) return null;
  const impact = Number(quote.data?.priceImpactPct ?? NaN);
  const route = quote.data?.routePlan?.map((r) => r.swapInfo?.label).filter(Boolean).join(" → ");
  return (
    <p className="font-mono2 mt-1.5 rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#eaecef]">
      {quote.isPending
        ? `Jupiter live quote aa raha hai — ${solAmount.toFixed(4)} SOL (≈$${amountUsd.toFixed(2)}) se swap…`
        : quote.isError
          ? `Jupiter quote abhi nahi aaya — ${solAmount.toFixed(4)} SOL (≈$${amountUsd.toFixed(2)}) Jupiter par daal ke sign karo, CA match karke.`
          : <>Jupiter quote ready: <strong>{solAmount.toFixed(4)} SOL</strong> (≈${amountUsd.toFixed(2)}) · price impact {Number.isFinite(impact) ? `${(impact * 100).toFixed(2)}%` : "—"} · slippage 3%{route ? ` · route ${route}` : ""}. Button dabao, Phantom mein sign karo.</>}
    </p>
  );
}

/* ---------------- Real wallet connect (Phantom / MetaMask) ----------------
 * Terminal kabhi keys ya seed phrase nahi maangta. Connect = wallet app se
 * address + balance read; trade = wallet mein tum khud sign karte ho. */

type WalletInfo = {
  kind: WalletKind;
  address: string;
  network: string;
  nativeSymbol: string;
  balance: number | null;
  connected: boolean;
};

type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};
type PhantomProvider = {
  isPhantom?: boolean;
  publicKey?: { toString: () => string } | null;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString: () => string } }>;
  disconnect?: () => Promise<void>;
};
declare global {
  interface Window {
    ethereum?: Eip1193Provider;
    solana?: PhantomProvider;
  }
}

const EVM_CHAINS: Record<number, { network: string; symbol: string }> = {
  1: { network: "Ethereum", symbol: "ETH" },
  56: { network: "BNB Chain", symbol: "BNB" },
  137: { network: "Polygon", symbol: "POL" },
  8453: { network: "Base", symbol: "ETH" },
  42161: { network: "Arbitrum", symbol: "ETH" },
  10: { network: "Optimism", symbol: "ETH" },
  43114: { network: "Avalanche", symbol: "AVAX" },
};

async function fetchSolBalance(address: string): Promise<number> {
  const endpoints = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
  let lastError: unknown = null;
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [address] }),
      });
      const data = (await res.json()) as { result?: { value?: number }; error?: { message?: string } };
      if (typeof data.result?.value === "number") return data.result.value / 1_000_000_000;
      lastError = new Error(data.error?.message ?? "Solana balance nahi mila");
    } catch (e) { lastError = e; }
  }
  throw lastError instanceof Error ? lastError : new Error("Solana balance nahi mila");
}

async function fetchEthBalance(address: string): Promise<number> {
  const res = await fetch("https://ethereum-rpc.publicnode.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] }),
  });
  const data = (await res.json()) as { result?: string; error?: { message?: string } };
  if (!data.result) throw new Error(data.error?.message ?? "ETH balance nahi mila");
  return Number(BigInt(data.result)) / 1e18;
}

function WalletPanel({ wallet, walletUsd, walletPct, setWalletPct, msg, busy,
  onConnectPhantom, onConnectMetamask, onViewAddress, onDisconnect, onRefresh, onUseForAi }: {
  wallet: WalletInfo | null;
  walletUsd: number | null;
  walletPct: number;
  setWalletPct: (v: number) => void;
  msg: string;
  busy: boolean;
  onConnectPhantom: () => void;
  onConnectMetamask: () => void;
  onViewAddress: (address: string) => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onUseForAi: () => void;
}) {
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState("");
  const hasPhantom = typeof window !== "undefined" && !!window.solana?.isPhantom;
  const hasMetamask = typeof window !== "undefined" && !!window.ethereum;
  const submitPaste = (e: FormEvent) => {
    e.preventDefault();
    const addr = paste.trim();
    if (!addr) { setPasteError("Pehle wallet address paste karo, Sir."); return; }
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr) && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
      setPasteError("Ye sahi wallet address nahi lag raha — Solana ya Ethereum (0x…) address paste karo.");
      return;
    }
    setPasteError("");
    onViewAddress(addr);
  };
  return (
    <section id="wallet-panel" className="panel panel-gold panel-green rise rise-2 mt-4 scroll-mt-24 p-4 sm:p-5" aria-label="Real wallet connect">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="icon-medal flex h-10 w-10 items-center justify-center rounded-full border border-emerald-400/40 text-emerald-300">
          <Wallet size={19} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-extrabold leading-tight">
            REAL WALLET CONNECT <span className="font-serif-accent gold-text">apna balance, apna trade</span>
          </h2>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-[var(--dim)]">
            PHANTOM / METAMASK · BALANCE LIVE · KEYS KABHI NAHI MAANGTE
          </p>
        </div>
        {wallet ? (
          <span className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold tracking-[0.12em] ${
            wallet.connected
              ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-300"
              : "border-amber-400/50 bg-amber-400/10 text-amber-300"}`}>
            <span className={`heartbeat inline-block h-1.5 w-1.5 rounded-full ${wallet.connected ? "bg-emerald-400" : "bg-amber-400"}`} />
            {wallet.connected ? `CONNECTED · ${wallet.network.toUpperCase()}` : `VIEW ONLY · ${wallet.network.toUpperCase()}`}
          </span>
        ) : (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border hairline px-3 py-1 text-[11px] font-bold tracking-[0.12em] text-[var(--dim)]">
            <Link2 size={12} /> WALLET CONNECT NAHI HAI
          </span>
        )}
      </div>

      {!wallet ? (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={onConnectPhantom} disabled={busy}
              aria-label="Connect Phantom wallet"
              className="font-display flex items-center justify-center gap-2 rounded-2xl bg-[#f0b90b] px-4 py-3.5 text-sm font-extrabold tracking-wide text-[#1a1405] shadow-[0_0_24px_rgba(240,185,11,0.15)] transition hover:brightness-110 disabled:opacity-50">
              <Wallet size={17} /> {busy ? "CONNECT HO RAHA HAI…" : "PHANTOM CONNECT KARO"}
            </button>
            <button type="button" onClick={onConnectMetamask} disabled={busy}
              aria-label="Connect MetaMask wallet"
              className="font-display flex items-center justify-center gap-2 rounded-2xl bg-[#f0b90b] px-4 py-3.5 text-sm font-extrabold tracking-wide text-[#1a1405] shadow-[0_0_24px_rgba(240,185,11,0.15)] transition hover:brightness-110 disabled:opacity-50">
              <Wallet size={17} /> {busy ? "CONNECT HO RAHA HAI…" : "METAMASK CONNECT KARO"}
            </button>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-[var(--dim)]">
            {hasPhantom || hasMetamask
              ? "Wallet is browser mein detected hai, Sir — connect dabao, wallet app mein approve karo, balance yahi live dikhega."
              : "Is browser/app ke andar wallet detected nahi hua, Sir. Phone par Phantom ya MetaMask app ke andar ke browser mein ye terminal kholo, ya computer par wallet extension wala browser use karo — phir connect hoga. Tab tak neeche address paste karke real balance dekh sakte ho."}
          </p>
          <form onSubmit={submitPaste} className="mt-3 rounded-2xl border hairline bg-[#0e1219]/30 p-3">
            <label htmlFor="wallet-paste" className="text-[11px] font-extrabold tracking-[0.16em] text-[#5b8def]">
              YA WALLET ADDRESS PASTE KARO — REAL BALANCE DEKHO (VIEW ONLY)
            </label>
            <div className="mt-2 flex gap-1.5">
              <input id="wallet-paste" value={paste} onChange={(e) => setPaste(e.target.value)}
                placeholder="Solana ya Ethereum (0x…) wallet address…"
                autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={64}
                aria-label="Wallet address paste karo balance dekhne ke liye"
                className="font-mono2 min-w-0 flex-1 rounded-xl border hairline bg-[#0e1219]/40 px-3 py-2.5 text-xs outline-none placeholder:font-sans placeholder:text-[var(--dim)] focus:border-emerald-400/70" />
              <button type="submit" disabled={busy} aria-label="Show real wallet balance"
                className="btn-gold font-display flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide disabled:opacity-50">
                BALANCE DEKHO
              </button>
            </div>
            {pasteError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-300">{pasteError}</p>}
          </form>
        </>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          <div className="lg:col-span-5">
            <p className="text-[11px] font-bold tracking-[0.22em] text-[var(--dim)]">
              WALLET BALANCE · {wallet.network.toUpperCase()} LIVE
            </p>
            <p className="font-display gold-text mt-1 text-[36px] font-extrabold leading-none tabular-nums">
              {wallet.balance === null ? "…" : `${wallet.balance.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${wallet.nativeSymbol}`}
            </p>
            <p className="font-mono2 mt-2 text-sm font-semibold text-emerald-300">
              {walletUsd !== null
                ? `≈ $${walletUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })} USD live price par`
                : wallet.balance !== null
                  ? "USD value is coin ke liye abhi nahi — native balance upar hai"
                  : "Balance load ho raha hai…"}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <CopyCa address={wallet.address} symbol="wallet" />
              <button type="button" onClick={onRefresh} disabled={busy} aria-label="Refresh wallet balance"
                className="inline-flex items-center gap-1.5 rounded-full border hairline px-3 py-1.5 text-[11px] font-bold tracking-[0.12em] text-[var(--dim)] transition hover:text-[#5b8def] disabled:opacity-50">
                <RefreshCw size={12} className={busy ? "animate-spin" : ""} /> BALANCE REFRESH
              </button>
              <button type="button" onClick={onDisconnect} aria-label="Disconnect wallet"
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/50 px-3 py-1.5 text-[11px] font-bold tracking-[0.12em] text-rose-200 transition hover:bg-rose-400/10">
                <X size={12} /> DISCONNECT
              </button>
            </div>
            {!wallet.connected && (
              <p className="mt-2.5 text-xs leading-relaxed text-amber-200">
                Ye view-only hai, Sir — balance real hai par trade ke liye wallet connect karna hoga
                (Phantom/MetaMask app ke browser mein terminal kholo).
              </p>
            )}
          </div>
          <div className="lg:col-span-7">
            <p className="text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">
              BALANCE KA KITNA % TRADE KARNA HAI? AI ISI SE SIZE LEGA
            </p>
            <div className="mt-2 grid grid-cols-5 gap-1.5" role="group" aria-label="Wallet balance ka kitna percent trade karna hai">
              {[5, 10, 25, 50, 100].map((v) => (
                <button key={v} type="button" onClick={() => setWalletPct(v)} aria-pressed={walletPct === v}
                  aria-label={`Trade ${v} percent of wallet balance`}
                  className={`font-mono2 rounded-lg px-1 py-2.5 text-xs font-bold transition sm:text-sm ${
                    walletPct === v
                      ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.17)]"
                      : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                  {v}%
                  {walletUsd !== null && (
                    <span className="block text-[10px] font-semibold opacity-80">
                      ${((walletUsd * v) / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <button type="button" onClick={onUseForAi} disabled={!wallet.connected || walletUsd === null}
              aria-label="Use wallet balance percent for AI trade"
              className="btn-gold btn-pulse font-display mt-3 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-extrabold tracking-wide disabled:opacity-40">
              <Bot size={17} />
              {walletUsd !== null
                ? `AI PICKS WALLET BALANCE SE · ${walletPct}% = $${((walletUsd * walletPct) / 100).toFixed(2)}`
                : "AI PICKS WALLET BALANCE SE"}
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">
              AI research karke meme / crypto / forex / commodity mein best picks dega aur har pick ka
              amount tumhare wallet balance ke {walletPct}% se banega. Final trade tum wallet mein khud
              sign karoge — bina tumhare sign ke paisa kabhi nahi hilega, Sir. Seed phrase kabhi kisi ko mat do.
            </p>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className="mt-3 rounded-xl border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3.5 py-2.5 text-sm font-semibold text-[#fcd535]">
          {msg}
        </p>
      )}
    </section>
  );
}

/** YouTube live-stream audience banner: har 7 second naya hook message —
 *  comment, subscribe, target poll — taaki viewers rukein aur engage karein. */
const STREAM_MESSAGES: { icon: "comment" | "users" | "trophy" | "zap" | "shield"; text: string; cls: string }[] = [
  { icon: "comment", text: "COMMENT MEIN BATAO — NEXT KAUNSA COIN AI TRADE KARE?", cls: "from-[#1c212c] to-[#141922]" },
  { icon: "trophy", text: "$20 SE MAIN TARGET $50 — PHIR 75, 100, 125! COMMENT MEIN YES / NO LIKHO", cls: "from-[#1c212c] to-[#141922]" },
  { icon: "users", text: "SUBSCRIBE KARO — ROZ AI LIVE TRADE + $20 CHALLENGE UPDATE", cls: "from-[#1c212c] to-[#141922]" },
  { icon: "zap", text: "AI HAR 5 SECOND LIVE P&L CHECK KARTA HAI — TARGET / STOP-LOSS AUTO", cls: "from-[#1c212c] to-[#141922]" },
  { icon: "comment", text: "APNA COIN COMMENT KARO — AI USKA SCORE LIVE BATAYEGA", cls: "from-[#1c212c] to-[#141922]" },
  { icon: "shield", text: "YE FINANCIAL ADVICE NAHI HAI — CRYPTO MEIN RISK HAI, APNA RESEARCH KARO", cls: "from-[#1c212c] to-[#141922]" },
];
function StreamAudienceBanner({ dailyStart = 20, dailyTarget = 50 }: { dailyStart?: number; dailyTarget?: number }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx((v) => (v + 1) % STREAM_MESSAGES.length), 7000);
    return () => clearInterval(id);
  }, []);
  const base = STREAM_MESSAGES[idx] ?? STREAM_MESSAGES[0];
  const msg = base && base.icon === "trophy"
    ? { ...base, text: `AAJ KA MAIN TARGET $${dailyTarget} — 12AM BALANCE $${dailyStart.toFixed(2)} SE UNLOCK · 50 → 75 → 100 → 125, HOGA? YES / NO COMMENT KARO` }
    : base && base.icon === "users"
      ? { ...base, text: "SUBSCRIBE KARO — ROZ RAAT 12AM BALANCE REFRESH + NAYA TARGET UNLOCK LIVE" }
      : base;
  if (!msg) return null;
  const Icon = msg.icon === "comment" ? MessageCircle
    : msg.icon === "users" ? Users
    : msg.icon === "trophy" ? Trophy
    : msg.icon === "shield" ? ShieldAlert : Zap;
  return (
    <div key={idx} role="status" aria-label={msg.text}
      className={`stream-banner-in flex items-center justify-center gap-3 rounded-2xl bg-gradient-to-r px-4 py-2.5 text-center shadow-[0_18px_44px_rgba(0,0,0,0.21)] sm:py-3 ${msg.cls}`}>
      <Icon size={26} className="shrink-0 text-[#f0b90b]" aria-hidden="true" />
      <p className="font-display text-base font-extrabold tracking-wide text-white sm:text-xl">{msg.text}</p>
    </div>
  );
}

/** Stream session timer: LIVE badge ke paas chalta hua time — audience ko
 *  lagta hai stream abhi-abhi shuru hua / kitni der se chal raha hai. */
function StreamSessionTimer() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSecs(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const sec = secs % 60;
  const label = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return (
    <span className="font-mono2 inline-flex items-center gap-2 rounded-full border border-rose-400/50 bg-rose-400/10 px-3.5 py-2 text-sm font-extrabold tabular-nums text-rose-200 sm:text-base"
      role="timer" aria-label={`Stream live time ${label}`}>
      <span className="heartbeat inline-block h-2 w-2 rounded-full bg-rose-400" aria-hidden="true" />
      LIVE {label}
    </span>
  );
}

/** Hamesha dikhne wala audience poll — comment engagement ke liye.
 *  Koi fake vote count nahi: sirf YES/NO comment karne ka hook hai. */
function StreamPollStrip({ dailyStart = 20, dailyTarget = 50 }: { dailyStart?: number; dailyTarget?: number }) {
  return (
    <div className="stream-poll flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-2xl border border-amber-400/50 bg-amber-400/[0.07] px-4 py-3 text-center"
      role="status" aria-label={`Audience poll, aaj ka target ${dailyTarget} dollar hoga, 12AM balance ${dailyStart.toFixed(2)} dollar se unlock, comment mein yes ya no likho, apna coin bhi comment karo`}>
      <span className="font-display text-base font-extrabold tracking-wide text-[#fcd535] sm:text-xl">
        AUDIENCE POLL: ${dailyStart.toFixed(2)} → ${dailyTarget} HOGA?
      </span>
      <span className="rounded-full bg-emerald-400 px-4 py-1.5 text-base font-extrabold text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.21)] sm:text-lg">YES</span>
      <span className="rounded-full bg-rose-500 px-4 py-1.5 text-base font-extrabold text-white shadow-[0_0_18px_rgba(246,70,93,0.21)] sm:text-lg">NO</span>
      <span className="text-sm font-extrabold tracking-[0.08em] text-[#c9d1d9] sm:text-base">
        COMMENT KARO · NEXT COIN KA NAAM BHI LIKHO
      </span>
    </div>
  );
}

/** Auto chart wait options: minimum 10, maximum 30 second. */
const AUTO_WAIT_OPTIONS = [10, 15, 20, 25, 30] as const;
function clampAutoWait(secs: number): number {
  if (!Number.isFinite(secs)) return 10;
  return Math.min(30, Math.max(10, Math.round(secs)));
}

/** AUTO CHART ka EK fixed control — page scroll ho ya na ho, ye hamesha
 *  upar sticky bar mein rehta hai (stream screen par uski top bar mein).
 *  ON/OFF toggle + 10-30 second wait chips ek hi jagah, taaki OFF karne
 *  ke liye page scroll na karna pade. */
function AutoChartControl({ on, waitSecs, secsLeft, total, nextSymbol, onToggle, onWaitChange }: {
  on: boolean; waitSecs: number; secsLeft: number; total: number; nextSymbol: string;
  onToggle: () => void; onWaitChange: (secs: number) => void;
}) {
  return (
    <div className={`inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-3xl border py-1 pl-1 pr-1.5 transition sm:rounded-full ${
      on ? "border-emerald-400/60 bg-emerald-400/10 shadow-[0_0_20px_rgba(14,203,129,0.3)]" : "border-rose-400/50 bg-rose-400/[0.07]"}`}
      role="group" aria-label="Auto trade chart control, on off aur wait time, hamesha upar fixed bar mein">
      <button type="button" onClick={onToggle} aria-pressed={on}
        aria-label={on
          ? `Auto trade chart band karo, abhi har ${waitSecs} second mein traded coin badal raha hai`
          : `Auto trade chart chalu karo, traded coin har ${waitSecs} second mein badlega`}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold tracking-[0.1em] sm:px-3.5 transition sm:text-xs ${
          on ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.21)] hover:brightness-110"
             : "bg-[#f6465d] text-white shadow-[0_0_18px_rgba(246,70,93,0.19)] hover:brightness-110"}`}>
        <Power size={14} aria-hidden="true" />
        AUTO <span className="hidden min-[460px]:inline">CHART&nbsp;</span>{on ? "ON" : "OFF"}
        {on && total > 0 && <span className="font-mono2" aria-hidden="true">· {secsLeft}s</span>}
      </button>
      <span className="hidden text-[10px] font-extrabold tracking-[0.16em] text-[var(--dim)] min-[560px]:inline" aria-hidden="true">WAIT</span>
      <span className="inline-flex items-center gap-1" role="group" aria-label="Auto chart wait time, 10 se 30 second">
        {AUTO_WAIT_OPTIONS.map((s) => (
          <button key={s} type="button" onClick={() => onWaitChange(s)} aria-pressed={waitSecs === s}
            aria-label={`Auto chart wait ${s} second set karo`}
            className={`font-mono2 rounded-full px-1.5 py-1.5 text-[11px] sm:px-2 font-extrabold transition ${
              waitSecs === s
                ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_14px_rgba(91,141,239,0.19)]"
                : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
            {s}s
          </button>
        ))}
      </span>
      {on && total > 1 && (
        <span className="font-mono2 hidden text-[11px] font-bold text-emerald-300 min-[900px]:inline" aria-hidden="true">
          → {nextSymbol}
        </span>
      )}
    </div>
  );
}

/** AUTO TRADE CHART status strip: countdown bar + next coin ka naam —
 *  stream par audience ko pehle se pata chalta hai agla chart kis coin
 *  ka aayega. ON/OFF aur wait yahan nahi hai — woh sirf upar fixed bar
 *  mein hai, taaki scroll kiye bina kabhi bhi band ho sake. */
function AutoChartStatus({ on, waitSecs, secsLeft, total, index, currentSymbol, nextSymbol, big = false }: {
  on: boolean; waitSecs: number; secsLeft: number; total: number; index: number;
  currentSymbol: string; nextSymbol: string; big?: boolean;
}) {
  const pct = total > 0 && on ? Math.max(0, Math.min(100, (secsLeft / waitSecs) * 100)) : 0;
  return (
    <div className={`rounded-2xl border px-3.5 py-3 ${on && total > 0
      ? "border-emerald-400/50 bg-emerald-400/[0.07] shadow-[0_0_28px_rgba(14,203,129,0.16)]"
      : "border-blue-400/35 bg-blue-400/[0.05]"}`}
      role="status"
      aria-label={total === 0
        ? "Auto trade chart on hai, abhi koi traded coin nahi hai"
        : on
          ? `Auto trade chart live, coin ${index + 1} of ${total} ${currentSymbol}, agla coin ${nextSymbol} ${secsLeft} second mein`
          : "Auto trade chart band hai, coin manual choose ho raha hai"}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`inline-flex items-center gap-2 font-extrabold tracking-[0.14em] ${big ? "text-sm sm:text-base" : "text-[11px] sm:text-xs"} ${on && total > 0 ? "text-emerald-300" : "text-[#5b8def]"}`}>
          {on && total > 0 ? <span className="pulse-dot" aria-hidden="true" /> : <Tv size={15} aria-hidden="true" />}
          AUTO TRADE CHART {on ? `LIVE · HAR ${waitSecs} SECOND` : "OFF"}
        </span>
        <span className={`font-mono2 font-bold text-[#c9d1d9] ${big ? "text-sm sm:text-lg" : "text-xs sm:text-sm"}`}>
          {total === 0
            ? "ABHI TRADE NAHI — TRADE HOTE HI CHART AUTO CHALEGA"
            : on
              ? total === 1
                ? `${currentSymbol} · 1 HI TRADED COIN · LIVE CHART HAR ${waitSecs}s REFRESH`
                : `COIN ${index + 1}/${total} · ${currentSymbol} → NEXT ${nextSymbol} · ${secsLeft}s`
              : `${currentSymbol} MANUAL · AUTO CHALANE PAR TRADED COIN HAR ${waitSecs}s GHUMEGA`}
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-blue-400/40 bg-blue-400/10 px-3 py-1.5 text-[10px] font-extrabold tracking-[0.12em] text-blue-200 sm:text-[11px]">
          <Power size={12} aria-hidden="true" /> ON/OFF + WAIT UPAR FIXED BAR MEIN
        </span>
      </div>
      {on && total > 0 && (
        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
          <div className="auto-chart-bar h-full rounded-full bg-[#0ecb81]"
            style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/** SIDE TRENDING COINS: chart ke side mein hamesha live trending list.
 *  Click = usi coin ka chart (auto rotation ruk jata hai, taaki coin
 *  dekhte waqt chart khud na badal jaye). */
function TrendingSideList({ coins, selectedKey, heldKeys, onPick, big = false, verifyFor }: {
  coins: Token[]; selectedKey: string; heldKeys: Set<string>;
  onPick: (t: Token) => void; big?: boolean;
  verifyFor?: (t: Token) => VerifyResult;
}) {
  if (coins.length === 0) {
    return (
      <p className="mt-3 flex items-center gap-2.5 text-sm font-semibold text-[var(--dim)]" role="status">
        <RefreshCw size={16} className="animate-spin text-amber-300" />
        Trending coins live load ho rahe hain, Sir…
      </p>
    );
  }
  return (
    <ol className="mt-3 space-y-2">
      {coins.map((t, i) => {
        const active = tokenKey(t) === selectedKey;
        const held = heldKeys.has(tokenKey(t));
        return (
          <li key={`side-trend-${tokenKey(t)}`} className="row-in" style={{ animationDelay: `${Math.min(i, 7) * 0.05}s` }}>
            <button type="button" onClick={() => onPick(t)} aria-pressed={active}
              aria-label={`Side trending coin ${t.name} ${t.symbol} ka chart dikhao, rank ${i + 1}, 1 hour ${fmtPct(t.changeH1, true)}`}
              className={`w-full rounded-2xl border p-3 text-left transition ${active
                ? "border-amber-400/70 bg-amber-400/[0.08] shadow-[0_0_26px_rgba(240,185,11,0.28)]"
                : "hairline bg-[#11161f]/60 hover:border-amber-400/45 hover:bg-amber-400/[0.06]"}`}
              style={{ borderLeft: `4px solid ${hueOf(t)}` }}>
              <span className="flex items-center gap-2">
                <span className={`font-mono2 shrink-0 font-extrabold text-amber-300 ${big ? "text-base" : "text-sm"}`}>#{i + 1}</span>
                <span className={`font-display min-w-[130px] flex-1 break-words font-extrabold leading-tight ${big ? "text-lg sm:text-xl" : "text-base"}`} style={{ color: hueOf(t) }}>
                  {t.name}
                  <span className="ml-2 text-[11px] font-bold tracking-wide text-[var(--dim)]">
                    ({t.symbol}) · {chainLabel(t.chain).toUpperCase()}{t.boosts > 0 ? ` · ⚡${t.boosts}` : ""}
                  </span>
                </span>
                {held && (
                  <span className="shrink-0 rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-extrabold tracking-[0.08em] text-emerald-950">
                    TRADED ✓
                  </span>
                )}
                <span className={`font-mono2 shrink-0 font-extrabold ${big ? "text-base sm:text-lg" : "text-sm"} ${t.changeH1 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  {t.changeH1 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(t.changeH1))} 1H
                </span>
              </span>
              <span className="mt-1.5 block"><VerifyBadge v={verifyFor ? verifyFor(t) : verifyToken(t)} /></span>
              <span className="font-mono2 mt-1 flex flex-wrap gap-x-3 text-[11px] font-semibold text-[var(--dim)] sm:text-xs">
                <span className="text-[#c9d1d9]">{fmtTokPrice(t)}</span>
                <span className={t.changeH24 >= 0 ? "text-emerald-300/90" : "text-rose-300/90"}>{fmtPct(t.changeH24, true)} 24H</span>
                <span>VOL 1H ${fmtK(t.volumeH1)}</span>
                <span>LIQ ${fmtK(t.liquidityUsd)}</span>
                <span className="text-[#fcd535]">AI {aiScore(t)}/100</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** CHART SIDE RIGHT — LIVE TRADE BOX with full details.
 *  Chart par jo coin hai, usi ka trade yahan live dikhta hai: BUY badge,
 *  bada P&L, ENTRY / LIVE / SL / TP price, lagaya paisa, ab ki value,
 *  quantity, TP/SL tak kitna bacha, aur SL→TP gauge. Coin traded nahi
 *  hai to box AI plan dikhata hai (agar abhi entry ho to SL/TP kahan
 *  hoga) — fake trade kabhi nahi dikhata. */
function ChartTradeBox({ token, pos, livePrice, hasLive = false, buyTime, big = false, streamSafe = false, closing = false, onCloseTrade }: {
  token: Token;
  pos?: Position;
  livePrice: number;
  hasLive?: boolean;
  buyTime?: string;
  big?: boolean;
  streamSafe?: boolean;
  closing?: boolean;
  onCloseTrade?: () => void;
}) {
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  const prevRef = useRef(livePrice);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = livePrice;
    if (prev > 0 && livePrice !== prev) {
      setFlash(livePrice > prev ? "up" : "down");
      const id = setTimeout(() => setFlash(""), 950);
      return () => clearTimeout(id);
    }
  }, [livePrice]);

  const plan = planFor(token.chain);
  const fmt = (price: number) => fmtPosPrice(token.chain, price);
  const hue = hueOf(token);

  if (!pos) {
    const preview = tradeLinesFor(token.chain, livePrice);
    return (
      <section className="trade-in relative overflow-hidden rounded-2xl border border-blue-400/40 bg-blue-400/[0.05] p-3.5 shadow-[0_0_32px_rgba(91,141,239,0.14)] sm:p-4"
        aria-label={`${token.symbol} live trade box, abhi trade nahi hai, AI plan`}>
        <p className={`flex flex-wrap items-center gap-2 font-extrabold tracking-[0.18em] text-[#5b8def] ${big ? "text-sm sm:text-base" : "text-[11px] sm:text-xs"}`}>
          <Crosshair size={big ? 18 : 15} /> CHART SIDE · LIVE TRADE BOX
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.12em] text-[var(--dim)]">
            <Equalizer className="text-blue-300" /> LIVE
          </span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className={`font-display font-extrabold ${big ? "text-3xl sm:text-4xl" : "text-2xl"}`} style={{ color: hue }}>{token.symbol}</span>
          <span className="rounded-full border border-amber-400/50 bg-amber-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.1em] text-amber-200 sm:text-[11px]">
            YE COIN ABHI TRADE NAHI HAI
          </span>
          <span className={`price-flash font-mono2 ml-auto font-extrabold ${big ? "text-2xl sm:text-3xl" : "text-xl"} ${flash === "up" ? "flash-up" : flash === "down" ? "flash-down" : "text-[#fcd535]"}`}>
            {fmt(livePrice)}
          </span>
        </div>
        <p className={`mt-1.5 font-semibold leading-relaxed text-[var(--dim)] ${big ? "text-sm sm:text-base" : "text-xs"}`}>
          Chart par AI PLAN ENTRY / SL / TP lines live price par dikh rahi hain.
          AI trade karega to yehi lines asli entry par fix hongi aur poora
          live P&amp;L isi box mein aayega. Abhi ke live price par AI plan:
        </p>
        <dl className={`font-mono2 mt-3 grid grid-cols-3 gap-2 text-center ${big ? "text-sm sm:text-base" : "text-xs"}`}>
          <div className="rounded-xl border border-amber-400/40 bg-amber-400/[0.07] px-1.5 py-2">
            <dt className="text-[9px] font-extrabold tracking-[0.14em] text-amber-300 sm:text-[10px]">AGAR ENTRY ABHI</dt>
            <dd className="mt-0.5 truncate font-extrabold text-[#eaecef]">{fmt(preview.entry)}</dd>
          </div>
          <div className="rounded-xl border border-rose-400/40 bg-rose-400/[0.07] px-1.5 py-2">
            <dt className="text-[9px] font-extrabold tracking-[0.14em] text-rose-300 sm:text-[10px]">SL −{plan.stop}%</dt>
            <dd className="mt-0.5 truncate font-extrabold text-rose-200">{fmt(preview.sl)}</dd>
          </div>
          <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/[0.07] px-1.5 py-2">
            <dt className="text-[9px] font-extrabold tracking-[0.14em] text-emerald-300 sm:text-[10px]">TP +{plan.target}%</dt>
            <dd className="mt-0.5 truncate font-extrabold text-emerald-200">{fmt(preview.tp)}</dd>
          </div>
        </dl>
        <p className={`font-mono2 mt-2.5 flex flex-wrap gap-x-3 gap-y-1 font-bold text-[var(--dim)] ${big ? "text-sm" : "text-[11px]"}`}>
          <span className="text-[#fcd535]">AI SCORE {aiScore(token)}/100 · {verdict(token)}</span>
          <span className={token.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}>{fmtPct(token.changeH24, true)} / 24H</span>
          <span>{CLASS_LABEL[assetClassOf(token)]} · {chainLabel(token.chain).toUpperCase()}</span>
        </p>
      </section>
    );
  }

  const lines = tradeLinesFor(pos.chain, pos.avgPrice);
  const value = pos.quantity * livePrice;
  const diff = value - pos.costUsd;
  const diffPct = pos.avgPrice > 0 ? ((livePrice - pos.avgPrice) / pos.avgPrice) * 100 : 0;
  const up = diff >= 0;
  const progress = Math.min(100, Math.max(0, ((diffPct + plan.stop) / (plan.stop + plan.target)) * 100));
  const toTpPct = livePrice > 0 ? ((lines.tp - livePrice) / livePrice) * 100 : 0;
  const toSlPct = livePrice > 0 ? ((livePrice - lines.sl) / livePrice) * 100 : 0;
  const qtyLabel = pos.quantity >= 1000
    ? fmtK(pos.quantity)
    : pos.quantity.toLocaleString(undefined, { maximumFractionDigits: 4 });

  return (
    <section className={`border-beam trade-in relative overflow-hidden rounded-2xl border p-3.5 sm:p-4 ${up ? "glow-profit border-emerald-400/50" : "glow-loss border-rose-400/45"} ${flash === "up" ? "flash-bg-up" : flash === "down" ? "flash-bg-down" : "bg-emerald-400/[0.04]"}`}
      aria-label={`${pos.symbol} chart side live trade box, profit loss ${diffPct.toFixed(1)} percent, entry ${fmt(pos.avgPrice)}, stop loss ${fmt(lines.sl)}, target ${fmt(lines.tp)}`}>
      <p className={`flex flex-wrap items-center gap-2 font-extrabold tracking-[0.18em] ${up ? "text-emerald-300" : "text-rose-300"} ${big ? "text-sm sm:text-base" : "text-[11px] sm:text-xs"}`}>
        <span className="pulse-dot shrink-0" aria-hidden="true" />
        CHART SIDE · LIVE TRADE BOX
        <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.12em] text-[var(--dim)]">
          <Equalizer className={up ? "text-emerald-300" : "text-rose-300"} /> {hasLive ? "LIVE TICK" : "LIVE"}
        </span>
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-emerald-400 px-2 py-0.5 text-[11px] font-extrabold tracking-[0.12em] text-emerald-950">BUY</span>
        <span className={`font-display font-extrabold ${big ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl"}`} style={{ color: hue }}>{pos.symbol}</span>
        <span className="text-[10px] font-extrabold tracking-[0.14em] text-[var(--dim)] sm:text-[11px]">
          {CLASS_LABEL[classOfChain(pos.chain)]} · {chainLabel(pos.chain).toUpperCase()}
          {buyTime ? ` · ${buyTime} SE LIVE` : ""}
        </span>
      </div>

      <p className={`font-mono2 mt-1 flex flex-wrap items-baseline gap-x-2 font-extrabold leading-none ${up ? "text-emerald-300" : "text-rose-300"} ${big ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl"}`}>
        <span className={up ? "arrow-bounce" : "arrow-bounce-down"} aria-hidden="true">{up ? "▲" : "▼"}</span>
        <TweenMoney value={diff} signed />
        <span className={big ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}>(<TweenPct value={diffPct} />)</span>
        <span className="text-[11px] font-extrabold tracking-[0.16em] text-[var(--dim)] sm:text-xs">LIVE P&amp;L</span>
      </p>

      <dl className={`font-mono2 mt-3 grid grid-cols-2 gap-2 ${big ? "text-sm sm:text-base" : "text-xs sm:text-sm"}`}>
        <div className="rounded-xl border border-amber-400/45 bg-amber-400/[0.07] px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-amber-300 sm:text-[10px]">ENTRY PRICE</dt>
          <dd className="mt-0.5 truncate font-extrabold text-[#eaecef]">{fmt(pos.avgPrice)}</dd>
        </div>
        <div className="rounded-xl border border-blue-400/45 bg-blue-400/[0.07] px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-blue-300 sm:text-[10px]">{hasLive ? "LIVE PRICE" : "PRICE"}</dt>
          <dd className={`price-flash mt-0.5 truncate font-extrabold ${flash === "up" ? "flash-up" : flash === "down" ? "flash-down" : "text-[#fcd535]"}`}>{fmt(livePrice)}</dd>
        </div>
        <div className="rounded-xl border border-rose-400/45 bg-rose-400/[0.07] px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-rose-300 sm:text-[10px]">SL −{plan.stop}% · STOP LOSS</dt>
          <dd className="mt-0.5 truncate font-extrabold text-rose-200">{fmt(lines.sl)}</dd>
          <dd className="text-[10px] font-bold text-rose-300/80">SL tak aur −{Math.max(0, toSlPct).toFixed(1)}% girna bacha</dd>
        </div>
        <div className="rounded-xl border border-emerald-400/45 bg-emerald-400/[0.07] px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-emerald-300 sm:text-[10px]">TP +{plan.target}% · TARGET</dt>
          <dd className="mt-0.5 truncate font-extrabold text-emerald-200">{fmt(lines.tp)}</dd>
          <dd className="text-[10px] font-bold text-emerald-300/80">TP tak aur +{Math.max(0, toTpPct).toFixed(1)}% badhna bacha</dd>
        </div>
        <div className="rounded-xl border hairline bg-[#0e1219]/40 px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-[var(--dim)] sm:text-[10px]">LAGAYA PAISA</dt>
          <dd className="mt-0.5 truncate font-extrabold text-[#c9d1d9]">${pos.costUsd.toFixed(2)}</dd>
        </div>
        <div className="rounded-xl border hairline bg-[#0e1219]/40 px-2.5 py-2">
          <dt className="text-[9px] font-extrabold tracking-[0.16em] text-[var(--dim)] sm:text-[10px]">AB VALUE LIVE</dt>
          <dd className={`mt-0.5 truncate font-extrabold ${up ? "text-emerald-300" : "text-rose-300"}`}><TweenMoney value={value} /></dd>
        </div>
      </dl>
      <p className={`font-mono2 mt-2 font-bold text-[var(--dim)] ${big ? "text-sm" : "text-[11px]"}`}>
        QUANTITY <span className="text-[#eaecef]">{qtyLabel} {pos.symbol}</span>
        {pos.costUsd > 0 && <> · TP HIT = <span className="text-emerald-300">+${(pos.costUsd * plan.target / 100).toFixed(2)}</span> · SL HIT = <span className="text-rose-300">−${(pos.costUsd * plan.stop / 100).toFixed(2)}</span></>}
      </p>

      <div className="mt-3" aria-label={`${pos.symbol} SL se TP ke beech ${progress.toFixed(0)} percent par hai`}>
        <div className="shimmer-sweep relative h-3 rounded-full bg-gradient-to-r from-rose-500/70 via-amber-300/40 to-emerald-400/80">
          <span className="knob-pulse absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b0e13] bg-[#eaecef] transition-all duration-1000"
            style={{ left: `${progress}%`, height: 18, width: 18 }} />
        </div>
        <div className={`font-mono2 mt-1.5 flex justify-between font-extrabold ${big ? "text-xs sm:text-sm" : "text-[10px] sm:text-[11px]"}`}>
          <span className="text-rose-300">SL −{plan.stop}%</span>
          <span className="text-amber-200">ENTRY</span>
          <span className={up ? "text-emerald-300" : "text-rose-300"}>{fmtPct(diffPct, true)} LIVE</span>
          <span className="text-emerald-300">TP +{plan.target}%</span>
        </div>
      </div>

      {(!streamSafe || onCloseTrade) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!streamSafe && pos.address && isMemeChain(pos.chain) && <CopyCa address={pos.address} symbol={pos.symbol} />}
          {onCloseTrade && (
            <button type="button" disabled={closing} onClick={onCloseTrade}
              aria-label={`Close live trade ${pos.symbol} now at real price from trade box`}
              className="ml-auto shrink-0 whitespace-nowrap rounded-full border border-rose-400/50 px-3.5 py-1.5 text-[11px] font-extrabold tracking-[0.14em] text-rose-200 transition hover:bg-rose-400/10 disabled:opacity-40">
              CLOSE NOW
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/* ---- 1 BOX: BALANCE + LIVE TRADED COIN EK HI JAGAH ----
 * Audience ko upar-neeche nahi dekhna padta: bada live balance, har
 * traded coin ka poora naam + entry/live/P&L/SL/TP/trade-time/verify
 * badge, aur neeche NEXT WAITING pick — sab ek box mein, fixed steps
 * mein. Stream par bada (STEP 1), normal page par bhi wahi box. */
type OneBoxItem = {
  pos: Position;
  livePrice: number;
  buyAt: number | null;
  verify: VerifyResult;
  tok: Token | null;
};
/* Agle 12:00 AM IST tak ka live countdown — IST = UTC+5:30, DST nahi. */
function useMidnightCountdown(): string {
  const [label, setLabel] = useState("");
  useEffect(() => {
    const tick = () => {
      const DAY = 86400000;
      const left = DAY - ((Date.now() + 5.5 * 3600000) % DAY);
      const h = Math.floor(left / 3600000);
      const m = Math.floor((left % 3600000) / 60000);
      const sec = Math.floor((left % 60000) / 1000);
      setLabel(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return label;
}
type DailyTarget = { start: number; target: number; prevLabel: string };
function OneBox({ stream = false, ownerView, equity, pnl, balance, invested, positionsValue, targetPct, daily,
  walletLabel, recordLabel, sizingLabel, items, nextPicks, status, chartKey, closing, onPickCoin, onExitRotate }: {
  stream?: boolean;
  ownerView: boolean;
  equity: number;
  pnl: number;
  balance: number;
  invested: number;
  positionsValue: number;
  targetPct: number;
  daily: DailyTarget;
  walletLabel: string;
  recordLabel?: string;
  sizingLabel?: string;
  items: OneBoxItem[];
  nextPicks: { t: Token; verify: VerifyResult }[];
  status: string;
  chartKey: string;
  closing: boolean;
  onPickCoin: (t: Token) => void;
  onExitRotate: (pos: Position) => void;
}) {
  const livePnl = positionsValue - invested;
  const midnightIn = useMidnightCountdown();
  return (
    <section className={`panel panel-green relative overflow-hidden ${stream ? "mt-2.5 shrink-0 p-3.5 sm:p-4" : "mt-4 p-4 sm:p-5"}`}
      aria-label="Ek box mein live balance aur live traded coin ki poori details">
      <span className="float-orb pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-emerald-400/20 blur-3xl" aria-hidden="true" />
      <span className="float-orb-2 pointer-events-none absolute -bottom-16 left-1/3 h-44 w-44 rounded-full bg-amber-500/20 blur-3xl" aria-hidden="true" />
      <div className="relative">
        <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-extrabold tracking-[0.18em] text-emerald-300 ${stream ? "text-sm sm:text-base" : "text-xs sm:text-sm"}`}>
          <span className="pulse-dot" aria-hidden="true" />
          {stream ? "STEP 1 · " : ""}1 BOX — LIVE BALANCE + LIVE TRADED COIN · AUDIENCE WAIT &amp; WATCH
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.14em] text-[var(--dim)] sm:text-xs">
            <Equalizer className="text-emerald-300" /> HAR 5s LIVE TICK
          </span>
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12 [&>*]:min-w-0">
          {/* Balance hissa */}
          <div className="rounded-2xl border border-amber-400/40 bg-amber-400/[0.06] p-3.5 sm:p-4 lg:col-span-4">
            <p className="text-[11px] font-extrabold tracking-[0.2em] text-amber-300 sm:text-xs">
              LIVE BALANCE · AAJ ${daily.start.toFixed(2)} → TARGET ${daily.target}
            </p>
            <p className={`font-display gold-text mt-1 whitespace-nowrap font-extrabold leading-none tabular-nums ${stream ? "text-5xl min-[460px]:text-6xl sm:text-7xl lg:text-6xl" : "text-5xl sm:text-6xl"}`}>
              {ownerView ? <TweenMoney value={equity} /> : "Owner only"}
            </p>
            {ownerView && (
              <>
                <p className={`font-mono2 mt-2 font-extrabold ${stream ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"} ${pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  <span className={pnl >= 0 ? "arrow-bounce" : "arrow-bounce-down"} aria-hidden="true">{pnl >= 0 ? "▲" : "▼"}</span>{" "}
                  <TweenMoney value={pnl} signed /> (<TweenPct value={daily.start > 0 ? (pnl / daily.start) * 100 : 0} />) <span className="text-[0.55em] tracking-[0.14em] text-[var(--dim)]">AAJ KA P&amp;L</span>
                </p>
                <div className="font-mono2 mt-3 grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-xl border border-blue-400/40 bg-blue-400/[0.07] px-1.5 py-2">
                    <p className="text-[9px] font-extrabold tracking-[0.14em] text-blue-300 sm:text-[10px]">CASH</p>
                    <p className="mt-0.5 truncate text-base font-extrabold tabular-nums sm:text-lg">${balance.toFixed(2)}</p>
                  </div>
                  <div className="rounded-xl border border-amber-400/40 bg-amber-400/[0.07] px-1.5 py-2">
                    <p className="text-[9px] font-extrabold tracking-[0.14em] text-amber-300 sm:text-[10px]">TRADE MEIN</p>
                    <p className="mt-0.5 truncate text-base font-extrabold tabular-nums sm:text-lg">${invested.toFixed(2)}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/[0.07] px-1.5 py-2">
                    <p className="text-[9px] font-extrabold tracking-[0.14em] text-emerald-300 sm:text-[10px]">LIVE VALUE</p>
                    <p className={`mt-0.5 truncate text-base font-extrabold tabular-nums sm:text-lg ${livePnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      ${positionsValue.toFixed(2)}
                    </p>
                  </div>
                </div>
                <div className="mt-3" aria-label={`Aaj ke target ${daily.target} dollar tak progress ${targetPct.toFixed(0)} percent`}>
                  <div className="flex justify-between text-[10px] font-extrabold tracking-[0.16em] text-[var(--dim)] sm:text-[11px]">
                    <span>12AM ${daily.start.toFixed(2)}</span>
                    <span className="text-emerald-300">
                      {equity >= daily.target ? `TARGET $${daily.target} POORA! 🏆` : `TARGET TAK $${Math.max(0, daily.target - equity).toFixed(2)} BAAKI`}
                    </span>
                    <span>TARGET ${daily.target}</span>
                  </div>
                  <div className="mt-1.5 h-3.5 overflow-hidden rounded-full bg-white/5">
                    <div className="shimmer-sweep h-full rounded-full bg-[#0ecb81] transition-all duration-1000" style={{ width: `${targetPct}%` }} />
                  </div>
                </div>
                {/* MAIN TARGET LADDER: focus sirf main numbers par —
                    50 → 75 → 100 → 125 → 150... Aaj ka target chamakta
                    hai, paar ho gaya number ✓ ke saath. */}
                <div className="mt-2.5" role="status"
                  aria-label={`Main target ladder 50, 75, 100, 125; aaj ka target ${daily.target} dollar hai`}>
                  <p className="text-[9px] font-extrabold tracking-[0.18em] text-[var(--dim)] sm:text-[10px]">
                    🎯 MAIN TARGET: 50 → 75 → 100 → 125 → 150
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {Array.from({ length: 5 }, (_, i) => Math.max(50, daily.target - 50) + i * 25).map((step) => {
                      const isToday = step === daily.target;
                      const crossed = equity >= step;
                      return (
                        <span key={step}
                          className={`font-mono2 rounded-lg px-2.5 py-1 text-sm font-extrabold tabular-nums sm:text-base ${
                            isToday
                              ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.45)]"
                              : crossed
                                ? "border border-emerald-400/60 bg-emerald-400/15 text-emerald-300"
                                : "border hairline text-[var(--dim)]"}`}>
                          ${step}{crossed ? " ✓" : ""}{isToday ? " AAJ" : ""}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <p className="font-mono2 mt-2.5 break-words text-[11px] font-bold text-[var(--dim)] sm:text-xs">{walletLabel}</p>
                {recordLabel && (
                  <p className="font-mono2 mt-1 break-words text-[11px] font-extrabold text-[#c9d1d9] sm:text-xs">{recordLabel}</p>
                )}
                {sizingLabel && (
                  <p className={`font-mono2 mt-2 rounded-xl border border-emerald-400/50 bg-emerald-400/[0.1] px-2.5 py-2 font-extrabold leading-snug text-emerald-200 ${stream ? "text-xs sm:text-sm" : "text-[11px] sm:text-xs"}`}>
                    📈 {sizingLabel}
                  </p>
                )}
                <p className={`font-mono2 mt-2 rounded-xl border border-violet-400/50 bg-violet-400/[0.1] px-2.5 py-2 font-extrabold leading-snug text-violet-200 ${stream ? "text-xs sm:text-sm" : "text-[11px] sm:text-xs"}`}
                  role="status" aria-label={`Roz raat 12 baje balance refresh hota hai, aaj ka target ${daily.target} dollar 12AM balance ${daily.start.toFixed(2)} dollar se unlock hua, agla refresh ${midnightIn} mein`}>
                  🌙 12AM BALANCE REFRESH: ${daily.start.toFixed(2)} → NAYA TARGET ${daily.target} UNLOCK 🔓
                  {daily.prevLabel ? ` · ${daily.prevLabel}` : ""}
                  <span className="mt-0.5 block text-violet-300">AGLA REFRESH + NAYA TARGET: RAAT 12:00 AM IST · {midnightIn} BAAKI</span>
                </p>
              </>
            )}
          </div>

          {/* Traded coin hissa — poora naam, saari details */}
          <div className="lg:col-span-8">
            {items.length > 0 ? (
              <ul className={`grid grid-cols-1 gap-2.5 ${items.length > 1 ? "sm:grid-cols-2" : ""}`}
                aria-label="Live traded coin poori details ke saath">
                {items.map(({ pos, livePrice, buyAt, verify, tok }) => {
                  const diff = pos.quantity * livePrice - pos.costUsd;
                  const diffPct = pos.avgPrice > 0 ? ((livePrice - pos.avgPrice) / pos.avgPrice) * 100 : 0;
                  const plan = planFor(pos.chain);
                  const progress = Math.min(100, Math.max(0, ((diffPct + plan.stop) / (plan.stop + plan.target)) * 100));
                  const isChart = keyOf(pos.chain, pos.address) === chartKey;
                  return (
                    <li key={`onebox-${pos.chain}-${pos.address}`}
                      className={`rounded-2xl border p-3.5 ${isChart
                        ? "border-emerald-300 bg-emerald-400/[0.12] shadow-[0_0_24px_rgba(14,203,129,0.25)]"
                        : diff >= 0 ? "border-emerald-400/40 bg-emerald-400/[0.05]" : "border-rose-400/35 bg-rose-400/[0.04]"}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-emerald-400 px-2 py-0.5 text-[11px] font-extrabold tracking-[0.1em] text-emerald-950">BUY LIVE</span>
                        {isChart && <span className="rounded-full bg-[#0ecb81] px-2 py-0.5 text-[10px] font-extrabold text-emerald-950">CHART PAR</span>}
                        <span className="text-[10px] font-extrabold tracking-[0.14em] text-[var(--dim)] sm:text-[11px]">
                          {CLASS_LABEL[classOfChain(pos.chain)]} · {chainLabel(pos.chain).toUpperCase()}
                        </span>
                        <span className={`font-mono2 ml-auto font-extrabold leading-none ${stream ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"} ${diff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                          <TweenMoney value={diff} signed /> <span className="text-base sm:text-lg">(<TweenPct value={diffPct} />)</span>
                        </span>
                      </div>
                      <p className={`font-display mt-1.5 break-words font-extrabold leading-tight text-[#fcd535] ${stream ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}`}>
                        {pos.name || pos.symbol}
                        <span className="ml-2 align-middle text-sm font-bold text-[var(--dim)] sm:text-base">({pos.symbol})</span>
                      </p>
                      <div className="mt-1.5"><VerifyBadge v={verify} /></div>
                      <p className="font-mono2 mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-bold text-[var(--dim)] sm:text-sm">
                        <span>${pos.costUsd.toFixed(2)} LAGAYA → <span className={diff >= 0 ? "text-emerald-300" : "text-rose-300"}>${(pos.quantity * livePrice).toFixed(2)} LIVE</span></span>
                        <span>ENTRY {fmtPosPrice(pos.chain, pos.avgPrice)}</span>
                        <span>LIVE {fmtPosPrice(pos.chain, livePrice)}</span>
                      </p>
                      <div className="relative mt-2.5 h-2.5 rounded-full bg-gradient-to-r from-rose-500/70 via-white/10 to-emerald-400/80" aria-hidden="true">
                        <span className="knob-pulse absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b0e13] bg-[#eaecef] transition-all duration-1000"
                          style={{ left: `${progress}%` }} />
                      </div>
                      <p className="font-mono2 mt-1.5 flex justify-between text-[11px] font-bold sm:text-xs">
                        <span className="text-rose-300">SL −{plan.stop}% · {fmtPosPrice(pos.chain, pos.avgPrice * (1 - plan.stop / 100))}</span>
                        <span className="text-emerald-300">TP +{plan.target}% · {fmtPosPrice(pos.chain, pos.avgPrice * (1 + plan.target / 100))}</span>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <HoldTimer buyAt={buyAt} limitMins={plan.maxHoldMins} big={stream} />
                        <span className="ml-auto flex gap-1.5">
                          {tok && (
                            <button type="button" onClick={() => onPickCoin(tok)}
                              aria-label={`${pos.name} ${pos.symbol} ka chart dikhao`}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-extrabold tracking-wide text-amber-200 transition hover:bg-amber-400/20">
                              <ChartCandlestick size={13} /> CHART
                            </button>
                          )}
                          {ownerView && (
                            <button type="button" disabled={closing} onClick={() => onExitRotate(pos)}
                              aria-label={`${pos.symbol} trade exit karke AI research se naya verified trade lo`}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-400/10 px-2.5 py-1.5 text-[11px] font-extrabold tracking-wide text-rose-200 transition hover:bg-rose-400/20 disabled:opacity-40">
                              <RotateCcw size={13} /> EXIT + NAYA TRADE
                            </button>
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : nextPicks.length > 0 ? (
              <div>
                <p className={`font-extrabold text-amber-300 ${stream ? "text-base sm:text-lg" : "text-sm sm:text-base"}`}>
                  ⏳ AUDIENCE WAIT KARO — AI RESEARCH SE NEXT VERIFIED TRADE READY HAI:
                </p>
                <ul className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3" aria-label="AI next waiting picks verified">
                  {nextPicks.slice(0, 3).map(({ t, verify }, i) => (
                    <li key={`onebox-next-${tokenKey(t)}`}>
                      <button type="button" onClick={() => onPickCoin(t)}
                        aria-label={`Next waiting pick ${t.name} ${t.symbol} ka chart dikhao`}
                        className="h-full w-full rounded-2xl border border-amber-400/40 bg-amber-400/[0.05] p-3 text-left transition hover:bg-amber-400/[0.1]"
                        style={{ borderLeft: `4px solid ${hueOf(t)}` }}>
                        <span className="flex items-center gap-2">
                          <span className="font-mono2 text-sm font-extrabold text-[#5b8def]">#{i + 1}</span>
                          <span className="rounded-full bg-[#f0b90b] px-2 py-0.5 text-[10px] font-extrabold text-[#1a1405]">AI NEXT</span>
                          <span className={`font-mono2 ml-auto text-base font-extrabold ${t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {fmtPct(t.changeH24, true)}
                          </span>
                        </span>
                        <span className="font-display mt-1 block break-words text-lg font-extrabold leading-tight" style={{ color: hueOf(t) }}>
                          {t.name} <span className="text-xs font-bold text-[var(--dim)]">({t.symbol})</span>
                        </span>
                        <span className="mt-1.5 block"><VerifyBadge v={verify} /></span>
                        <span className="font-mono2 mt-1.5 block text-xs font-bold text-[var(--dim)]">
                          AI SCORE {aiScore(t)}/100 · {verdict(t)} · {fmtTokPrice(t)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="flex h-full min-h-[140px] items-center rounded-2xl border hairline px-4 py-3 text-base font-bold text-[var(--dim)]">
                AI market scan + post verify kar raha hai — pehla verified trade hote hi yahan balance ke saath live P&amp;L dikhega. Comment mein apna coin batao!
              </p>
            )}
          </div>
        </div>

        <p role="status" className={`mt-3 rounded-xl border border-blue-400/40 bg-blue-400/[0.08] px-3 py-2 font-extrabold leading-snug text-[#c9d1d9] ${stream ? "text-sm sm:text-base" : "text-[13px] sm:text-sm"}`}>
          <span className="pulse-dot mr-2 align-middle" aria-hidden="true" />
          ABHI: {status}
        </p>
      </div>
    </section>
  );
}

/* ---- INTERESTING COPYRIGHT-FREE MUSIC + NEW TRADE TONE ----
 * Owner: "CAN SOME INTERESTING MUSIC CAN ADD LOVE TO LISTEN
 * COPYRIGHT FREE". Pehle sirf ek soft pad loop tha — boring. Ab
 * terminal ke andar WebAudio se 5 poori original tracks live banti
 * hain (beat + bass + chords + melody), koi file/sample/song nahi,
 * isliye YouTube par copyright claim nahi aayega:
 *   LOFI LOVE (chill jazzy) · TRADING PULSE (energy EDM) ·
 *   PIANO DREAM (emotional piano) · SYNTHWAVE NIGHT (retro) ·
 *   DESI FUSION (bansuri + tabla + harmonium feel)
 * AUTO MIX mode har 16 bars (~40-50 second) mein khud agla track
 * laga deta hai, taaki stream par music kabhi boring na ho.
 * Volume slider owner ki low-music range 10-20% (default 15%);
 * naya trade tone bhi usi volume par bajta hai. */
type MusicTrackId = "lofi" | "pulse" | "piano" | "synthwave" | "desi";
type MusicMode = MusicTrackId | "auto";
type MusicTrack = {
  id: MusicTrackId;
  name: string;
  short: string;
  mood: string;
  bpm: number;
  cutoff: number;
  chords: number[][];
  bass: number[];
  /* [step 0-63 (4 bars), midi note, length in steps] */
  melody: [number, number, number][];
  cardClass: string;
  badgeClass: string;
};
const MUSIC_TRACKS: MusicTrack[] = [
  {
    id: "lofi", name: "LOFI LOVE", short: "LOFI", mood: "Chill jazzy · dil ko sukoon", bpm: 74, cutoff: 1900,
    chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
    bass: [41, 40, 38, 43],
    melody: [[0, 69, 3], [6, 65, 2], [10, 64, 3], [14, 67, 1], [16, 67, 3], [22, 64, 2], [26, 62, 3], [30, 65, 1],
      [32, 65, 3], [38, 62, 2], [42, 60, 3], [46, 62, 1], [48, 64, 3], [54, 67, 2], [58, 69, 4], [62, 65, 1]],
    cardClass: "border-rose-400/50 bg-rose-400/[0.07] hover:border-rose-300/80",
    badgeClass: "bg-rose-500 text-white",
  },
  {
    id: "pulse", name: "TRADING PULSE", short: "PULSE", mood: "Full energy · chart ke saath dhadkan", bpm: 124, cutoff: 6800,
    chords: [[57, 60, 64], [53, 57, 60], [52, 55, 60], [55, 59, 62]],
    bass: [45, 41, 48, 43],
    melody: [[0, 76, 2], [4, 72, 2], [8, 69, 3], [14, 72, 1], [16, 72, 2], [20, 77, 2], [24, 76, 3], [30, 74, 1],
      [32, 79, 2], [36, 76, 2], [40, 72, 3], [46, 74, 1], [48, 74, 2], [52, 71, 2], [56, 69, 4], [62, 72, 1]],
    cardClass: "border-emerald-400/50 bg-emerald-400/[0.07] hover:border-emerald-300/80",
    badgeClass: "bg-emerald-500 text-white",
  },
  {
    id: "piano", name: "PIANO DREAM", short: "PIANO", mood: "Emotional piano · raat wali feeling", bpm: 82, cutoff: 4400,
    chords: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 64, 67], [55, 59, 62, 64]],
    bass: [45, 41, 48, 43],
    melody: [[0, 76, 4], [8, 72, 3], [14, 69, 2], [16, 77, 4], [24, 76, 3], [30, 72, 2],
      [32, 79, 4], [40, 76, 3], [46, 74, 2], [48, 74, 3], [54, 71, 3], [58, 72, 5]],
    cardClass: "border-sky-400/50 bg-sky-400/[0.07] hover:border-sky-300/80",
    badgeClass: "bg-sky-500 text-white",
  },
  {
    id: "synthwave", name: "SYNTHWAVE NIGHT", short: "SYNTH", mood: "Retro neon · night drive vibe", bpm: 102, cutoff: 3400,
    chords: [[50, 53, 57, 62], [58, 62, 65], [53, 57, 60, 65], [52, 55, 60, 64]],
    bass: [38, 46, 41, 48],
    melody: [[0, 74, 3], [6, 72, 2], [10, 69, 3], [16, 70, 3], [22, 74, 2], [26, 77, 3], [30, 74, 1],
      [32, 77, 3], [38, 76, 2], [42, 72, 3], [48, 74, 3], [54, 72, 2], [58, 69, 4], [62, 72, 1]],
    cardClass: "border-fuchsia-400/50 bg-fuchsia-400/[0.07] hover:border-fuchsia-300/80",
    badgeClass: "bg-fuchsia-500 text-white",
  },
  {
    id: "desi", name: "DESI FUSION", short: "DESI", mood: "Bansuri + tabla · apni mitti ki dhun", bpm: 96, cutoff: 4000,
    chords: [[50, 54, 57], [59, 62, 66], [55, 59, 62], [57, 61, 64]],
    bass: [38, 47, 43, 45],
    melody: [[0, 74, 3], [6, 78, 2], [10, 81, 3], [14, 78, 1], [16, 83, 3], [22, 81, 2], [26, 78, 3], [30, 76, 1],
      [32, 79, 3], [38, 78, 2], [42, 74, 3], [46, 76, 1], [48, 78, 3], [54, 76, 2], [58, 74, 5]],
    cardClass: "border-amber-400/50 bg-amber-400/[0.07] hover:border-amber-300/80",
    badgeClass: "bg-amber-500 text-white",
  },
];
const MUSIC_MODE_ORDER: MusicMode[] = ["auto", "lofi", "pulse", "piano", "synthwave", "desi"];
function isMusicMode(v: string | null): v is MusicMode {
  return v === "auto" || MUSIC_TRACKS.some((t) => t.id === v);
}
function musicTrackById(id: MusicTrackId): MusicTrack {
  return MUSIC_TRACKS.find((t) => t.id === id) ?? MUSIC_TRACKS[0] as MusicTrack;
}
function clampMusicVolume(pct: number): number {
  return Math.min(20, Math.max(10, Math.round(Number.isFinite(pct) ? pct : 15)));
}
function midiFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

type MusicEngine = {
  ctx: AudioContext;
  musicGain: GainNode;
  filter: BiquadFilterNode;
  delaySend: GainNode;
  noise: AudioBuffer;
  timer: number | null;
  step: number;
  loopsTotal: number;
  loopsInTrack: number;
  nextStepTime: number;
  mode: MusicMode;
  trackIndex: number;
  volume: number;
  listener: ((id: MusicTrackId) => void) | null;
};
let musicEngine: MusicEngine | null = null;
let musicTrackListener: ((id: MusicTrackId) => void) | null = null;

function ensureMusicEngine(): MusicEngine | null {
  if (musicEngine) return musicEngine;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    /* Master chain: filter -> musicGain -> compressor -> speaker.
     * Compressor se tez beat par bhi awaaz phatti nahi. */
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.24;
    compressor.connect(ctx.destination);
    const musicGain = ctx.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(compressor);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2400;
    filter.Q.value = 0.4;
    filter.connect(musicGain);
    /* Halki echo (feedback delay) — melody ko pyaari goonj milti hai. */
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.27;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = "lowpass";
    delayFilter.frequency.value = 2200;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.5;
    delay.connect(delayFilter).connect(feedback).connect(delay);
    delay.connect(delayWet).connect(musicGain);
    const delaySend = ctx.createGain();
    delaySend.gain.value = 1;
    delaySend.connect(delay);
    /* Drums ke liye ek noise buffer (koi sample file nahi). */
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    musicEngine = {
      ctx, musicGain, filter, delaySend, noise,
      timer: null, step: 0, loopsTotal: 0, loopsInTrack: 0,
      nextStepTime: 0, mode: "auto", trackIndex: 0, volume: 15, listener: musicTrackListener,
    };
    return musicEngine;
  } catch {
    return null;
  }
}
function setMusicTrackListener(fn: ((id: MusicTrackId) => void) | null) {
  musicTrackListener = fn;
  if (musicEngine) musicEngine.listener = fn;
}
function currentMusicTrack(eng: MusicEngine): MusicTrack {
  return MUSIC_TRACKS[eng.trackIndex % MUSIC_TRACKS.length] ?? MUSIC_TRACKS[0] as MusicTrack;
}
function notifyMusicTrack(eng: MusicEngine) {
  try { eng.listener?.(currentMusicTrack(eng).id); } catch { /* UI band ho to bhi music chale */ }
}

/* ---- Chhote original instruments (sab WebAudio se bante hain) ---- */
function envGain(eng: MusicEngine, at: number, peak: number, attack: number, decayEnd: number): GainNode {
  const g = eng.ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0008, Math.max(at + attack + 0.01, decayEnd));
  g.connect(eng.filter);
  return g;
}
function playKick(eng: MusicEngine, at: number, vol = 0.85, pitch = 150) {
  const { ctx } = eng;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(pitch, at);
  osc.frequency.exponentialRampToValueAtTime(44, at + 0.11);
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + 0.24);
  osc.connect(g).connect(eng.filter);
  osc.start(at); osc.stop(at + 0.26);
}
function playNoiseHit(eng: MusicEngine, at: number, opts: {
  vol: number; dur: number; type: BiquadFilterType; freq: number; q?: number; echo?: boolean;
}) {
  const { ctx } = eng;
  const src = ctx.createBufferSource();
  src.buffer = eng.noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = opts.type;
  f.frequency.value = opts.freq;
  f.Q.value = opts.q ?? 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(opts.vol, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + opts.dur);
  src.connect(f).connect(g).connect(eng.filter);
  if (opts.echo) g.connect(eng.delaySend);
  src.start(at); src.stop(at + opts.dur + 0.02);
}
function playSnare(eng: MusicEngine, at: number, vol = 0.32, big = false) {
  playNoiseHit(eng, at, { vol, dur: big ? 0.32 : 0.16, type: "bandpass", freq: 1900, q: 0.7, echo: big });
  const osc = eng.ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = 196;
  const g = envGain(eng, at, vol * 0.5, 0.002, at + 0.09);
  osc.connect(g);
  osc.start(at); osc.stop(at + 0.1);
}
function playHat(eng: MusicEngine, at: number, vol = 0.1, open = false) {
  playNoiseHit(eng, at, { vol, dur: open ? 0.3 : 0.05, type: "highpass", freq: 7200 });
}
function playTablaLow(eng: MusicEngine, at: number, vol = 0.5) {
  const { ctx } = eng;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(196, at);
  osc.frequency.exponentialRampToValueAtTime(98, at + 0.09);
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + 0.28);
  osc.connect(g).connect(eng.filter);
  osc.start(at); osc.stop(at + 0.3);
}
function playTablaHigh(eng: MusicEngine, at: number, vol = 0.16) {
  playNoiseHit(eng, at, { vol: vol * 0.7, dur: 0.07, type: "bandpass", freq: 2600, q: 2.2 });
  const osc = eng.ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = 880;
  const g = envGain(eng, at, vol, 0.002, at + 0.12);
  osc.connect(g);
  osc.start(at); osc.stop(at + 0.14);
}
function playBass(eng: MusicEngine, at: number, midi: number, dur: number, vol: number, saw = false) {
  const { ctx } = eng;
  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.value = midiFreq(midi);
  const gSub = envGain(eng, at, vol, 0.008, at + dur);
  sub.connect(gSub);
  sub.start(at); sub.stop(at + dur + 0.05);
  /* Upar wala harmonic taaki phone speaker par bhi bass sune. */
  const harm = ctx.createOscillator();
  harm.type = saw ? "sawtooth" : "triangle";
  harm.frequency.value = midiFreq(midi + 12);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = saw ? 900 : 700;
  const gHarm = envGain(eng, at, vol * (saw ? 0.4 : 0.32), 0.008, at + dur);
  harm.connect(lp).connect(gHarm);
  harm.start(at); harm.stop(at + dur + 0.05);
}
function playChord(eng: MusicEngine, at: number, chord: number[], dur: number,
  style: "rhodes" | "pad" | "stab" | "harmonium" | "strings") {
  const { ctx } = eng;
  for (const midi of chord) {
    const voices = style === "pad" || style === "strings" ? [-6, 6] : [0];
    for (const detune of voices) {
      const osc = ctx.createOscillator();
      osc.type = style === "pad" || style === "strings" || style === "harmonium" ? "sawtooth"
        : style === "stab" ? "square" : "triangle";
      osc.frequency.value = midiFreq(midi);
      osc.detune.value = detune;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = style === "pad" ? 1500 : style === "strings" ? 2100
        : style === "harmonium" ? 1600 : style === "stab" ? 2600 : 1900;
      const peak = style === "pad" ? 0.045 : style === "strings" ? 0.032
        : style === "harmonium" ? 0.05 : style === "stab" ? 0.05 : 0.075;
      const attack = style === "pad" || style === "strings" ? Math.min(0.9, dur * 0.35)
        : style === "harmonium" ? 0.12 : 0.01;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak, at + attack);
      if (style === "rhodes" || style === "stab") {
        g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
      } else {
        g.gain.setValueAtTime(peak, Math.max(at + attack, at + dur - 0.35));
        g.gain.linearRampToValueAtTime(0, at + dur);
      }
      osc.connect(lp).connect(g).connect(eng.filter);
      if (style === "rhodes") g.connect(eng.delaySend);
      osc.start(at); osc.stop(at + dur + 0.05);
    }
  }
}
function playLeadNote(eng: MusicEngine, at: number, midi: number, dur: number,
  style: "bell" | "piano" | "pluck" | "lead" | "flute", vol: number) {
  const { ctx } = eng;
  const osc = ctx.createOscillator();
  osc.type = style === "lead" ? "sawtooth" : style === "pluck" ? "square" : "sine";
  osc.frequency.value = midiFreq(midi);
  if (style === "flute" || style === "lead") {
    /* Bansuri / lead wali halki kaanp (vibrato) — note jeevant lagta hai. */
    const lfo = ctx.createOscillator();
    lfo.frequency.value = style === "flute" ? 5.2 : 5.6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0, at);
    lfoGain.gain.linearRampToValueAtTime(style === "flute" ? 7 : 5, at + Math.min(0.35, dur * 0.6));
    lfo.connect(lfoGain).connect(osc.detune);
    lfo.start(at); lfo.stop(at + dur + 0.1);
  }
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = style === "lead" ? 2800 : style === "pluck" ? 3200 : 5200;
  const decay = style === "piano" ? Math.max(dur, 1.15) : style === "bell" ? Math.max(dur, 0.9) : dur + 0.12;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + (style === "flute" ? 0.07 : 0.008));
  if (style === "flute" || style === "lead") {
    g.gain.setValueAtTime(vol, Math.max(at + 0.08, at + dur - 0.09));
    g.gain.linearRampToValueAtTime(0, at + dur + 0.05);
  } else {
    g.gain.exponentialRampToValueAtTime(0.0008, at + decay);
  }
  osc.connect(lp).connect(g).connect(eng.filter);
  g.connect(eng.delaySend);
  osc.start(at); osc.stop(at + decay + 0.1);
  if (style === "piano" || style === "bell") {
    /* Piano/bell ki upar wali chamak (octave harmonic). */
    const harm = ctx.createOscillator();
    harm.type = "triangle";
    harm.frequency.value = midiFreq(midi + 12);
    const gHarm = envGain(eng, at, vol * 0.35, 0.005, at + decay * 0.7);
    harm.connect(gHarm);
    gHarm.connect(eng.delaySend);
    harm.start(at); harm.stop(at + decay);
  }
}

/* ---- Har track ka beat / bass / arp pattern (16th-note steps) ---- */
function scheduleMusicStep(eng: MusicEngine, track: MusicTrack, stepInLoop: number, at: number, stepDur: number) {
  const bar = Math.floor(stepInLoop / 16);
  const s = stepInLoop % 16;
  const chord = track.chords[bar] ?? track.chords[0] ?? [57, 60, 64];
  const bassRoot = track.bass[bar] ?? 45;
  const barDur = stepDur * 16;
  const secondLoop = eng.loopsTotal % 2 === 1;
  /* Melody — har track ki apni composed dhun. */
  for (const [mStep, midi, len] of track.melody) {
    if (mStep !== stepInLoop) continue;
    const style = track.id === "lofi" ? "bell" : track.id === "piano" ? "piano"
      : track.id === "desi" ? "flute" : track.id === "synthwave" ? "lead" : "pluck";
    const vol = track.id === "desi" ? 0.2 : track.id === "synthwave" ? 0.11
      : track.id === "pulse" ? 0.13 : 0.17;
    playLeadNote(eng, at, midi, len * stepDur, style, vol);
  }
  if (track.id === "lofi") {
    if (s === 0 || s === 7) playChord(eng, at, chord, stepDur * 7, "rhodes");
    if (s === 0) playBass(eng, at, bassRoot, stepDur * 9, 0.34);
    if (s === 10) playBass(eng, at, bassRoot + 7, stepDur * 5, 0.24);
    if (s === 0 || s === 10 || (secondLoop && s === 7)) playKick(eng, at, 0.62, 132);
    if (s === 4 || s === 12) playSnare(eng, at, 0.2);
    if (s % 2 === 0) playHat(eng, at, s % 4 === 2 ? 0.075 : 0.05, s === 14);
    if (secondLoop && s % 2 === 1) playHat(eng, at, 0.028);
  } else if (track.id === "pulse") {
    if (s === 0) playChord(eng, at, chord, barDur, "pad");
    if (s % 4 === 2) playChord(eng, at, chord.map((n) => n + 12), stepDur * 1.6, "stab");
    if (s % 2 === 0) playBass(eng, at, bassRoot + (s % 8 === 6 ? 12 : 0), stepDur * 1.8, 0.3, true);
    if (s % 4 === 0) playKick(eng, at, 0.9, 158);
    if (s === 4 || s === 12) playSnare(eng, at, 0.3, true);
    if (s % 4 === 2) playHat(eng, at, 0.13, true);
    if (secondLoop && s % 2 === 1) playHat(eng, at, 0.045);
    /* Tez arp — chord ke notes upar-neeche, energy bani rehti hai. */
    const arpIdx = [0, 1, 2, 1][s % 4] ?? 0;
    const arpNote = (chord[arpIdx % chord.length] ?? 57) + 12 + (secondLoop && s >= 8 ? 12 : 0);
    playLeadNote(eng, at, arpNote, stepDur * 0.95, "pluck", 0.055);
    if (bar === 3 && secondLoop && s >= 12) playSnare(eng, at, 0.12 + (s - 12) * 0.05);
  } else if (track.id === "piano") {
    if (s === 0) playChord(eng, at, chord, barDur + stepDur * 2, "strings");
    if (s === 0) playBass(eng, at, bassRoot, stepDur * 10, 0.26);
    if (s === 8) playBass(eng, at, bassRoot + 7, stepDur * 7, 0.18);
    /* Piano arpeggio — upar jaati hui lehar jaisi. */
    if (s % 2 === 0) {
      const arpIdx = [0, 1, 2, 3, 2, 1, 2, 3][Math.floor(s / 2)] ?? 0;
      const note = (chord[arpIdx % chord.length] ?? 57) + (secondLoop && s >= 12 ? 12 : 0);
      playLeadNote(eng, at, note, stepDur * 2, "piano", s === 0 ? 0.15 : 0.105);
    }
    if (s === 4 || s === 12) playNoiseHit(eng, at, { vol: 0.028, dur: 0.14, type: "highpass", freq: 6000 });
  } else if (track.id === "synthwave") {
    if (s === 0) playChord(eng, at, chord, barDur + stepDur * 2, "pad");
    if (s % 2 === 0) playBass(eng, at, bassRoot + (Math.floor(s / 2) % 2 === 1 ? 12 : 0), stepDur * 1.7, 0.3, true);
    if (s % 4 === 0) playKick(eng, at, 0.82, 146);
    if (s === 4 || s === 12) playSnare(eng, at, 0.34, true);
    if (s % 2 === 0) playHat(eng, at, s % 4 === 2 ? 0.1 : 0.06, s === 14);
    const arpIdx = [0, 2, 1, 2][s % 4] ?? 0;
    const arpNote = (chord[arpIdx % chord.length] ?? 50) + 12;
    if (s % 2 === 0 || secondLoop) playLeadNote(eng, at, arpNote, stepDur * 0.9, "pluck", 0.042);
  } else {
    /* DESI FUSION — harmonium, tanpura, tabla, bansuri. */
    if (s === 0 || s === 8) playChord(eng, at, chord, stepDur * 8, "harmonium");
    if (s === 0) playBass(eng, at, bassRoot, stepDur * 9, 0.28);
    if (s === 8) playBass(eng, at, bassRoot + 7, stepDur * 7, 0.2);
    /* Tanpura ki goonj: root - fifth - octave - fifth. */
    if (s % 4 === 0) {
      const tanpura = [0, 7, 12, 7][Math.floor(s / 4)] ?? 0;
      playLeadNote(eng, at, bassRoot + 12 + tanpura, stepDur * 3.4, "bell", 0.07);
    }
    if (s === 0 || s === 6 || s === 8 || s === 14) playTablaLow(eng, at, s === 0 ? 0.52 : 0.4);
    if (s === 2 || s === 4 || s === 10 || s === 12 || (secondLoop && (s === 7 || s === 15))) {
      playTablaHigh(eng, at, 0.15);
    }
    if (s % 2 === 0) playNoiseHit(eng, at, { vol: 0.03, dur: 0.06, type: "highpass", freq: 8000 });
  }
}

function musicGainTarget(volumePct: number): number {
  return (clampMusicVolume(volumePct) / 100) * 0.85;
}
function startMusic(volumePct: number, mode: MusicMode) {
  const eng = ensureMusicEngine();
  if (!eng) return;
  void eng.ctx.resume().catch(() => { /* gesture par phir chalega */ });
  const modeChanged = eng.mode !== mode;
  eng.mode = mode;
  eng.volume = clampMusicVolume(volumePct);
  if (mode !== "auto") {
    const idx = MUSIC_TRACKS.findIndex((t) => t.id === mode);
    if (idx >= 0) eng.trackIndex = idx;
  }
  const now = eng.ctx.currentTime;
  eng.musicGain.gain.cancelScheduledValues(now);
  eng.musicGain.gain.setValueAtTime(Math.max(eng.musicGain.gain.value, 0.0001), now);
  eng.musicGain.gain.linearRampToValueAtTime(musicGainTarget(eng.volume), now + (modeChanged && eng.timer !== null ? 0.35 : 1));
  eng.filter.frequency.cancelScheduledValues(now);
  eng.filter.frequency.linearRampToValueAtTime(currentMusicTrack(eng).cutoff, now + 0.6);
  notifyMusicTrack(eng);
  if (eng.timer !== null) {
    if (modeChanged) {
      /* Naya track turant shuru — purane scheduled notes 0.14s mein khatam. */
      eng.step = 0;
      eng.loopsInTrack = 0;
      eng.nextStepTime = now + 0.05;
    }
    return;
  }
  eng.step = 0;
  eng.loopsInTrack = 0;
  eng.nextStepTime = now + 0.06;
  const tick = () => {
    if (!musicEngine || musicEngine.timer === null) return;
    const e = musicEngine;
    /* Lookahead scheduler: notes audio clock par exact time par lagte
     * hain, isliye beat kabhi ladkhadati nahi. */
    while (e.nextStepTime < e.ctx.currentTime + 0.14) {
      const track = currentMusicTrack(e);
      const stepDur = 60 / track.bpm / 4;
      const stepInLoop = e.step % 64;
      const swing = track.id === "lofi" && stepInLoop % 2 === 1 ? stepDur * 0.16 : 0;
      scheduleMusicStep(e, track, stepInLoop, e.nextStepTime + swing, stepDur);
      e.step += 1;
      e.nextStepTime += stepDur;
      if (stepInLoop === 63) {
        e.loopsTotal += 1;
        e.loopsInTrack += 1;
        /* AUTO MIX: 16 bars ke baad khud agla track — boring kabhi nahi. */
        if (e.mode === "auto" && e.loopsInTrack >= 4) {
          e.loopsInTrack = 0;
          e.trackIndex = (e.trackIndex + 1) % MUSIC_TRACKS.length;
          const next = currentMusicTrack(e);
          e.filter.frequency.cancelScheduledValues(e.nextStepTime);
          e.filter.frequency.linearRampToValueAtTime(next.cutoff, e.nextStepTime + 0.8);
          notifyMusicTrack(e);
        }
      }
    }
  };
  tick();
  eng.timer = window.setInterval(tick, 25);
}
function stopMusic() {
  const eng = musicEngine;
  if (!eng) return;
  if (eng.timer !== null) { window.clearInterval(eng.timer); eng.timer = null; }
  const now = eng.ctx.currentTime;
  eng.musicGain.gain.cancelScheduledValues(now);
  eng.musicGain.gain.setValueAtTime(Math.max(eng.musicGain.gain.value, 0.0001), now);
  eng.musicGain.gain.linearRampToValueAtTime(0, now + 0.5);
}
function setMusicVolume(volumePct: number) {
  const eng = musicEngine;
  if (!eng) return;
  eng.volume = clampMusicVolume(volumePct);
  if (eng.timer === null) return;
  const now = eng.ctx.currentTime;
  eng.musicGain.gain.cancelScheduledValues(now);
  eng.musicGain.gain.linearRampToValueAtTime(musicGainTarget(eng.volume), now + 0.25);
}
/** Naya trade lage to 1 tone: chhoti si khushi wali chime (E5–G5–B5–E6)
 *  set volume (10-20%) par. Background music band ho tab bhi bajti hai. */
function playTradeTone(volumePct: number) {
  const eng = ensureMusicEngine();
  if (!eng) return;
  try {
    void eng.ctx.resume().catch(() => { /* autoplay block — banner dikhega hi */ });
    const { ctx } = eng;
    const vol = clampMusicVolume(volumePct) / 100;
    [659.25, 783.99, 987.77, 1318.51].forEach((freq, i) => {
      const at = ctx.currentTime + i * 0.13;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, at + 0.85);
      osc.connect(g).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.9);
    });
  } catch { /* sound blocked — trade banner + notification hai hi */ }
}

/** MUSIC control — upar fixed bar (main) aur stream top bar, dono jagah
 *  wahi: ON/OFF, abhi kaun sa track baj raha hai, pichla/agla track,
 *  volume 10-20%, aur TONE TEST. */
function MusicControl({ on, volume, mode, nowPlaying, onToggle, onVolume, onModeChange, onTestTone }: {
  on: boolean; volume: number; mode: MusicMode; nowPlaying: MusicTrack;
  onToggle: () => void; onVolume: (pct: number) => void;
  onModeChange: (mode: MusicMode) => void; onTestTone: () => void;
}) {
  const stepMode = (dir: 1 | -1) => {
    const idx = MUSIC_MODE_ORDER.indexOf(mode);
    const next = MUSIC_MODE_ORDER[(idx + dir + MUSIC_MODE_ORDER.length) % MUSIC_MODE_ORDER.length] ?? "auto";
    onModeChange(next);
  };
  const modeLabel = mode === "auto" ? `AUTO MIX · ${nowPlaying.short}` : nowPlaying.name;
  return (
    <div className={`inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-3xl border py-1 pl-1 pr-1.5 transition sm:rounded-full ${
      on ? "border-fuchsia-400/60 bg-fuchsia-400/10 shadow-[0_0_20px_rgba(217,70,239,0.25)]" : "border hairline"}`}
      role="group" aria-label="Interesting copyright-free music control — track badlo, volume 10 se 20 percent, naya trade tone test">
      <button type="button" onClick={onToggle} aria-pressed={on}
        aria-label={on
          ? `Copyright-free music band karo, abhi ${nowPlaying.name} ${volume} percent volume par baj raha hai`
          : `Copyright-free interesting music chalu karo, ${nowPlaying.name} ${volume} percent volume par — original music, terminal ke andar banta hai`}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold tracking-[0.1em] transition sm:text-xs ${
          on ? "bg-fuchsia-500 text-white shadow-[0_0_18px_rgba(217,70,239,0.35)] hover:brightness-110"
             : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
        <Music size={14} aria-hidden="true" />
        MUSIC {on ? "ON" : "OFF"}
        {on && <Equalizer className="text-white" />}
      </button>
      <span className="inline-flex items-center gap-0.5">
        <button type="button" onClick={() => stepMode(-1)}
          aria-label="Pichla music track lagao"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-200 transition hover:bg-fuchsia-400/25">
          <SkipBack size={13} aria-hidden="true" />
        </button>
        <span className="max-w-[104px] truncate px-1 text-[10px] font-extrabold tracking-[0.08em] text-fuchsia-200 min-[460px]:max-w-[150px] sm:text-[11px]"
          aria-label={`Abhi baj raha hai ${nowPlaying.name}${mode === "auto" ? ", auto mix mode mein" : ""}`}>
          {on ? "♪ " : ""}{modeLabel}
        </span>
        <button type="button" onClick={() => stepMode(1)}
          aria-label="Agla music track lagao"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-200 transition hover:bg-fuchsia-400/25">
          <SkipForward size={13} aria-hidden="true" />
        </button>
      </span>
      <span className="hidden text-[9px] font-extrabold tracking-[0.14em] text-fuchsia-300 min-[1250px]:inline" aria-hidden="true">
        COPYRIGHT-FREE
      </span>
      <input type="range" min={10} max={20} step={1} value={volume}
        onChange={(e) => onVolume(clampMusicVolume(Number(e.target.value)))}
        aria-label={`Music volume, 10 se 20 percent, abhi ${volume} percent`}
        className="w-14 cursor-pointer accent-fuchsia-400 sm:w-20" />
      <span className="font-mono2 text-[11px] font-extrabold text-fuchsia-200" aria-hidden="true">{volume}%</span>
      <button type="button" onClick={onTestTone}
        aria-label={`Naya trade tone test suno ${volume} percent volume par`}
        className="rounded-full border border-fuchsia-400/50 bg-fuchsia-400/10 px-2.5 py-1.5 text-[10px] font-extrabold tracking-[0.1em] text-fuchsia-200 transition hover:bg-fuchsia-400/25 sm:text-[11px]">
        ♪ TONE TEST
      </button>
    </div>
  );
}

/** MUSIC BOX — main page par saare tracks ek jagah: jo pasand aaye,
 *  usi par tap karo, wahi bajega. AUTO MIX khud track badalta rehta hai. */
function MusicBox({ on, mode, nowPlayingId, onSelectMode }: {
  on: boolean; mode: MusicMode; nowPlayingId: MusicTrackId;
  onSelectMode: (mode: MusicMode) => void;
}) {
  const nowPlaying = musicTrackById(nowPlayingId);
  return (
    <section className="panel panel-magenta mt-4 p-4 sm:p-5" aria-label="Interesting copyright-free music — track choose karo">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-fuchsia-400/50 bg-fuchsia-400/10 text-fuchsia-300">
          <Music size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base font-extrabold leading-tight sm:text-lg">
            INTERESTING MUSIC <span className="gold-text">— LOVE TO LISTEN</span>
          </h2>
          <p className="text-[11px] font-semibold tracking-[0.14em] text-[var(--dim)]">
            ORIGINAL MUSIC · KOI GAANA YA SAMPLE NAHI
          </p>
        </div>
        <span className={`ml-auto inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-extrabold tracking-[0.1em] ${
          on ? "border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-100" : "hairline text-[var(--dim)]"}`}
          aria-label={on ? `Abhi baj raha hai ${nowPlaying.name}` : "Music abhi band hai"}>
          {on && <Equalizer className="text-fuchsia-300" />}
          {on ? `♪ ABHI BAJ RAHA: ${nowPlaying.name}` : "MUSIC BAND HAI — TRACK PAR TAP KARO"}
        </span>
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <button type="button" onClick={() => onSelectMode("auto")} aria-pressed={mode === "auto"}
          aria-label="Auto mix lagao — har 40 se 50 second mein khud agla copyright-free track bajega"
          className={`rounded-2xl border p-3 text-left transition active:scale-[0.98] ${
            mode === "auto"
              ? "border-fuchsia-300 bg-fuchsia-400/20 shadow-[0_0_22px_rgba(217,70,239,0.3)]"
              : "border-fuchsia-400/50 bg-fuchsia-400/[0.07] hover:border-fuchsia-300/80"}`}>
          <span className="flex items-center gap-1.5 text-[13px] font-extrabold tracking-wide text-fuchsia-100">
            <Sparkles size={14} aria-hidden="true" /> AUTO MIX
          </span>
          <span className="mt-1 block text-[11px] font-semibold leading-snug text-[var(--dim)]">
            Saare tracks ek ke baad ek — har ~45s mein khud badlega, boring kabhi nahi
          </span>
          {mode === "auto" && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-fuchsia-500 px-2 py-0.5 text-[10px] font-extrabold tracking-[0.1em] text-white">
              {on && <Equalizer className="text-white" />} {on ? `CHAL RAHA · ${nowPlaying.short}` : "SELECTED"}
            </span>
          )}
        </button>
        {MUSIC_TRACKS.map((t) => {
          const selected = mode === t.id;
          const playing = on && nowPlayingId === t.id && (selected || mode === "auto");
          return (
            <button key={t.id} type="button" onClick={() => onSelectMode(t.id)} aria-pressed={selected}
              aria-label={`${t.name} track lagao — ${t.mood}, ${t.bpm} BPM, copyright-free`}
              className={`rounded-2xl border p-3 text-left transition active:scale-[0.98] ${t.cardClass} ${
                selected ? "shadow-[0_0_22px_rgba(217,70,239,0.28)] ring-1 ring-white/40" : ""}`}>
              <span className="flex items-center gap-1.5 text-[13px] font-extrabold tracking-wide text-[#eaecef]">
                <Music size={14} aria-hidden="true" /> {t.name}
              </span>
              <span className="mt-1 block text-[11px] font-semibold leading-snug text-[var(--dim)]">
                {t.mood}
              </span>
              <span className="font-mono2 mt-1.5 block text-[10px] font-extrabold tracking-[0.12em] text-[var(--dim)]">
                {t.bpm} BPM · ORIGINAL
              </span>
              {playing ? (
                <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-[0.1em] ${t.badgeClass}`}>
                  <Equalizer className="text-white" /> BAJ RAHA HAI
                </span>
              ) : selected ? (
                <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-[0.1em] ${t.badgeClass}`}>
                  SELECTED
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
        Ye saari music terminal ke andar <span className="font-extrabold text-fuchsia-200">live original banti hai</span> — koi
        gaana, file ya sample nahi hai, isliye stream ke liye <span className="font-extrabold text-fuchsia-200">copyright-free
        rakhi gayi hai</span>. Upar wale MUSIC control se volume 10–20% kar sakte ho, aur jab AI naya trade
        lega to ek pyaari si tone bhi bajegi.
      </p>
    </section>
  );
}

/* ---- LIVE ACTION BOX: audience ko bandhe rakhne wala box ----
 * Khaali kaale box ki jagah asli live action: TP vs SL RACE (kaun pehle
 * hit hoga — suspense), AGLA AI MOVE countdowns, box ke andar
 * TRENDING COIN LIST live percentage (5M/1H/24H) ke saath,
 * bada mood meter aur record. Sab kuch real live price/ledger se — koi
 * fake viewer, vote ya P&L nahi. Stream right rail ke neeche STEP 6 aur
 * main page par 1 BOX ke neeche, dono jagah wahi box. */
const ACTION_HOOKS = [
  "COMMENT KARO — TP PEHLE HIT HOGA YA SL?",
  "APNA COIN COMMENT KARO — KAUN SA COIN SABSE TEZ BHAGEGA?",
  "$20 SE MAIN TARGET $50 HOGA? YES YA NO COMMENT KARO",
  "SABSE TEZ MOVER PAR NAZAR RAKHO — NEXT TRADE WAHIN SE AA SAKTA HAI",
];
function LiveActionBox({ stream = false, items, tokens, trending, heldKeys, moodPct, moodLabel,
  wins, losses, sells, realized, livePnl, nextChartName, nextChartSecs, autoOn,
  nextPickNames, chartKey, onPickCoin, dailyHook }: {
  stream?: boolean;
  items: OneBoxItem[];
  tokens: Token[];
  trending: Token[];
  heldKeys: Set<string>;
  moodPct: number;
  moodLabel: string;
  wins: number;
  losses: number;
  sells: number;
  realized: number;
  livePnl: number;
  nextChartName: string | null;
  nextChartSecs: number;
  autoOn: boolean;
  nextPickNames: string[];
  chartKey: string;
  onPickCoin: (t: Token) => void;
  dailyHook?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [hookIdx, setHookIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const id = setInterval(() => setHookIdx((i) => (i + 1) % ACTION_HOOKS.length), 6000);
    return () => clearInterval(id);
  }, []);

  const races = items.map(({ pos, livePrice, buyAt, tok }) => {
    const plan = planFor(pos.chain);
    const diffPct = pos.avgPrice > 0 ? ((livePrice - pos.avgPrice) / pos.avgPrice) * 100 : 0;
    const diff = pos.quantity * livePrice - pos.costUsd;
    const progress = Math.min(100, Math.max(0, ((diffPct + plan.stop) / (plan.stop + plan.target)) * 100));
    const entryAt = (plan.stop / (plan.stop + plan.target)) * 100;
    const tpLeft = Math.max(0, plan.target - diffPct);
    const slLeft = Math.max(0, diffPct + plan.stop);
    const heat = diffPct >= 0 ? diffPct / plan.target : -diffPct / plan.stop;
    const timeLeftMs = buyAt !== null ? buyAt + plan.maxHoldMins * 60_000 - now : null;
    return { pos, tok, plan, diffPct, diff, progress, entryAt, tpLeft, slLeft, heat, timeLeftMs };
  });
  const hottest = races.length ? [...races].sort((a, b) => b.heat - a.heat)[0] : undefined;
  const nearestTime = races.filter((r) => r.timeLeftMs !== null)
    .sort((a, b) => (a.timeLeftMs ?? 0) - (b.timeLeftMs ?? 0))[0];
  const nearestTp = races.length ? [...races].sort((a, b) => a.tpLeft - b.tpLeft)[0] : undefined;
  /* TRENDING COIN LIST box ke andar: DexScreener trending feed (har 15s
   * update) percentage ke saath — 5M / 1H / 24H teeno bade rang mein.
   * Sort audience ke hisaab se: TRENDING order, ya 1H% / 24H% sabse
   * upar. Trending feed khaali ho to live universe list fallback hai. */
  const [trendSort, setTrendSort] = useState<"trend" | "h1" | "h24">("trend");
  const trendList = useMemo(() => {
    const source = trending.length > 0 ? trending : tokens;
    const list = [...source];
    if (trendSort === "h1") list.sort((a, b) => b.changeH1 - a.changeH1);
    if (trendSort === "h24") list.sort((a, b) => b.changeH24 - a.changeH24);
    return list.slice(0, stream ? 8 : 10);
  }, [trending, tokens, trendSort, stream]);
  const moodColor = moodLabel === "BULLISH" ? "text-emerald-300" : moodLabel === "BEARISH" ? "text-rose-300" : "text-amber-300";

  return (
    <section className="panel panel-magenta relative overflow-hidden p-4 sm:p-5"
      aria-label="Live action box — TP SL race, agla AI move, trending coin list percentage ke saath aur market mood">
      <span className="float-orb pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-fuchsia-500/20 blur-3xl" aria-hidden="true" />
      <span className="float-orb-2 pointer-events-none absolute -bottom-16 left-1/4 h-44 w-44 rounded-full bg-cyan-400/15 blur-3xl" aria-hidden="true" />
      <div className="relative">
        <p className={`flex flex-wrap items-center gap-2 font-extrabold tracking-[0.18em] text-fuchsia-300 ${stream ? "text-sm sm:text-base" : "text-xs sm:text-sm"}`}>
          <Zap size={17} className="arrow-bounce" />
          {stream ? "STEP 6 · " : ""}LIVE ACTION BOX — AUDIENCE DEKHTE RAHO
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.14em] text-[var(--dim)] sm:text-xs">
            <Equalizer className="text-fuchsia-300" /> REAL LIVE PRICE
          </span>
        </p>

        {/* Audience hook — har 6 second naya sawal, comment ke liye */}
        <p key={hookIdx} role="status"
          className={`hook-in font-display mt-3 flex items-center justify-center gap-2 rounded-xl border border-fuchsia-400/45 bg-fuchsia-400/[0.08] px-3 py-2.5 text-center font-extrabold leading-snug text-fuchsia-100 ${stream ? "text-base sm:text-lg" : "text-sm sm:text-base"}`}>
          <MessageCircle size={18} className="shrink-0 text-fuchsia-300" aria-hidden="true" />
          {hookIdx === 2 && dailyHook ? dailyHook : ACTION_HOOKS[hookIdx]}
        </p>

        {/* TP vs SL RACE — kaun pehle hit hoga */}
        <p className="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-extrabold tracking-[0.18em] text-amber-300 sm:text-xs">
          <Trophy size={15} /> TP vs SL RACE — KAUN PEHLE HIT HOGA?
          {hottest && races.length > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
              <Flame size={11} /> SABSE GARAM: {hottest.pos.symbol}
            </span>
          )}
        </p>
        {races.length === 0 ? (
          <p className="mt-2.5 rounded-2xl border hairline bg-black/20 px-4 py-3.5 text-sm font-bold leading-relaxed text-[var(--dim)] sm:text-base">
            {nextPickNames.length > 0
              ? <>AI ka next verified trade waiting hai: <span className="text-[#eaecef]">{nextPickNames.join(" + ")}</span> — trade live hote hi yahan TP vs SL race shuru hogi, dekhte raho!</>
              : "AI market scan + post verify kar raha hai — pehla verified trade live hote hi yahan TP vs SL race shuru hogi, dekhte raho!"}
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2.5" aria-label="Har traded coin ki TP SL race live">
            {races.map((r) => {
              const isHot = hottest !== undefined && races.length > 1
                && keyOf(r.pos.chain, r.pos.address) === keyOf(hottest.pos.chain, hottest.pos.address);
              const isChart = keyOf(r.pos.chain, r.pos.address) === chartKey;
              const inner = (
                <>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={`font-display min-w-[130px] flex-1 break-words font-extrabold leading-tight ${stream ? "text-lg sm:text-xl" : "text-base sm:text-lg"}`}
                      style={r.tok ? { color: hueOf(r.tok) } : undefined}>
                      {r.pos.name}
                      <span className="ml-2 text-xs font-bold text-[var(--dim)]">({r.pos.symbol})</span>
                    </span>
                    {isHot && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#f6465d] px-2.5 py-1 text-[10px] font-extrabold tracking-[0.1em] text-white">
                        <Flame size={11} /> SABSE PEHLE HIT?
                      </span>
                    )}
                    {isChart && (
                      <span className="shrink-0 rounded-full border border-emerald-400/60 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.1em] text-emerald-200">
                        CHART PAR HAI ✓
                      </span>
                    )}
                    <span className={`font-mono2 shrink-0 font-extrabold ${stream ? "text-lg sm:text-xl" : "text-base sm:text-lg"} ${r.diff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {r.diff >= 0 ? "▲" : "▼"} <TweenMoney value={r.diff} signed /> ({fmtPct(r.diffPct, true)})
                    </span>
                  </span>
                  {/* Race track: SL (laal) — ENTRY — TP (hara), knob = live price */}
                  <span className="relative mt-3 block h-4 rounded-full"
                    style={{ background: "linear-gradient(90deg,#f6465d 0%,#f0b90b 38%,#0ecb81 100%)" }}
                    role="img"
                    aria-label={`${r.pos.symbol} race: live ${fmtPct(r.diffPct, true)}, TP tak ${r.tpLeft.toFixed(1)} percent bacha, SL tak ${r.slLeft.toFixed(1)} percent`}>
                    <span className="absolute top-0 h-full w-[3px] bg-white/85" style={{ left: `${r.entryAt}%` }} aria-hidden="true" />
                    <span className="race-knob absolute top-1/2 h-6 w-6 rounded-full border-[3px] border-white shadow-[0_0_16px_rgba(255,255,255,0.55)]"
                      style={{ left: `${r.progress}%`, background: r.diff >= 0 ? "#0ecb81" : "#f6465d" }} aria-hidden="true" />
                  </span>
                  <span className="font-mono2 mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-extrabold sm:text-xs">
                    <span className="text-rose-300">SL −{r.plan.stop}% · SL TAK {r.slLeft.toFixed(1)}%</span>
                    <span className="text-[var(--dim)]">ENTRY</span>
                    {r.timeLeftMs !== null && (
                      <span className={r.timeLeftMs < 5 * 60_000 ? "text-rose-300" : "text-amber-200"}>
                        TIME EXIT {r.timeLeftMs > 0 ? fmtHoldClock(r.timeLeftMs) : "ABHI"}
                      </span>
                    )}
                    <span className="text-emerald-300">TP TAK {r.tpLeft.toFixed(1)}% · TP +{r.plan.target}%</span>
                  </span>
                </>
              );
              const cls = `block w-full rounded-2xl border p-3.5 text-left ${isHot
                ? "border-amber-300/80 bg-amber-400/[0.07] shadow-[0_0_24px_rgba(240,185,11,0.2)]"
                : "hairline bg-black/20"}`;
              return (
                <li key={`race-${r.pos.chain}-${r.pos.address}`}>
                  {r.tok ? (
                    <button type="button" onClick={() => r.tok && onPickCoin(r.tok)} className={`${cls} cursor-pointer transition hover:bg-fuchsia-400/[0.06]`}
                      aria-label={`${r.pos.name} ${r.pos.symbol} ka chart dikhao — TP tak ${r.tpLeft.toFixed(1)} percent, SL tak ${r.slLeft.toFixed(1)} percent bacha`}>
                      {inner}
                    </button>
                  ) : (
                    <div className={cls}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* AGLA AI MOVE — teen countdown ek saath */}
        <div className="font-mono2 mt-3.5 grid grid-cols-1 gap-2 text-center min-[520px]:grid-cols-3">
          <div className="rounded-xl border border-cyan-400/40 bg-cyan-400/[0.07] px-2.5 py-2.5">
            <p className="text-[9px] font-extrabold tracking-[0.16em] text-cyan-300 sm:text-[10px]">AGLA CHART COIN</p>
            <p className="mt-1 break-words text-sm font-extrabold leading-snug sm:text-base">
              {nextChartName && autoOn
                ? <>{nextChartName} <span className="text-cyan-300">· {nextChartSecs}s</span></>
                : races.length > 1 ? "AUTO CHART OFF HAI"
                : races.length === 1 ? "EK HI TRADED COIN LIVE"
                : "TRADE KA WAIT"}
            </p>
          </div>
          <div className="rounded-xl border border-amber-400/40 bg-amber-400/[0.07] px-2.5 py-2.5">
            <p className="text-[9px] font-extrabold tracking-[0.16em] text-amber-300 sm:text-[10px]">TIME EXIT SABSE PAAS</p>
            <p className="mt-1 break-words text-sm font-extrabold leading-snug sm:text-base">
              {nearestTime && nearestTime.timeLeftMs !== null
                ? <>{nearestTime.pos.name} ({nearestTime.pos.symbol}) <span className={nearestTime.timeLeftMs < 5 * 60_000 ? "text-rose-300" : "text-amber-200"}>· {nearestTime.timeLeftMs > 0 ? fmtHoldClock(nearestTime.timeLeftMs) : "ABHI"}</span></>
                : "KOI TRADE NAHI"}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/[0.07] px-2.5 py-2.5">
            <p className="text-[9px] font-extrabold tracking-[0.16em] text-emerald-300 sm:text-[10px]">TP SABSE PAAS</p>
            <p className="mt-1 break-words text-sm font-extrabold leading-snug sm:text-base">
              {nearestTp
                ? <>{nearestTp.pos.name} ({nearestTp.pos.symbol}) <span className="text-emerald-300">· {nearestTp.tpLeft.toFixed(1)}% BACHA</span></>
                : nextPickNames.length > 0 ? `NEXT: ${nextPickNames[0]}` : "AI RESEARCH CHAL RAHA"}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          {/* TRENDING COIN LIST — box ke andar, percentage ke saath.
              DexScreener trending feed, har 15 second update; coin par
              click = wahi coin chart par. */}
          <div>
            <p className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold tracking-[0.18em] text-cyan-300 sm:text-xs">
              <Flame size={15} className="arrow-bounce text-orange-400" /> TRENDING COIN LIST · LIVE %
              <span className="ml-auto inline-flex items-center gap-1" role="group" aria-label="Trending list sort karo">
                {([["trend", "TRENDING"], ["h1", "1H %"], ["h24", "24H %"]] as const).map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setTrendSort(key)} aria-pressed={trendSort === key}
                    aria-label={key === "trend" ? "Trending order mein dikhao" : `Sabse zyada ${label} badhne wale coin upar dikhao`}
                    className={`font-mono2 rounded-full px-2 py-1 text-[10px] font-extrabold tracking-wide transition ${
                      trendSort === key
                        ? "bg-cyan-400 text-cyan-950 shadow-[0_0_14px_rgba(34,211,238,0.4)]"
                        : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                    {label}
                  </button>
                ))}
              </span>
            </p>
            {trendList.length === 0 ? (
              <p className="mt-2.5 text-sm font-semibold text-[var(--dim)]">Trending coin list live load ho rahi hai…</p>
            ) : (
              <ol className="mt-2.5 space-y-2" aria-label="Trending coin list live percentage ke saath, coin par click karne se chart khulega">
                {trendList.map((t, i) => {
                  const pctChip = (label: string, v: number) => (
                    <span className={`font-mono2 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-extrabold tabular-nums sm:text-xs ${
                      v >= 0
                        ? "border-emerald-400/45 bg-emerald-400/10 text-emerald-300"
                        : "border-rose-400/45 bg-rose-400/10 text-rose-300"}`}>
                      <span className="text-[9px] tracking-[0.12em] opacity-75">{label}</span>
                      {v >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(v))}
                    </span>
                  );
                  return (
                    <li key={`trend-${t.chain}-${t.address}`}>
                      <button type="button" onClick={() => onPickCoin(t)}
                        aria-label={`Trending rank ${i + 1} ${t.name} ${t.symbol} ka chart dikhao — 5 minute ${fmtPct(t.changeM5, true)}, 1 hour ${fmtPct(t.changeH1, true)}, 24 hour ${fmtPct(t.changeH24, true)}`}
                        className={`w-full cursor-pointer rounded-xl border p-2.5 text-left transition hover:bg-cyan-400/[0.07] ${tokenKey(t) === chartKey ? "border-cyan-300/80 bg-cyan-400/[0.08]" : "hairline bg-black/20"}`}
                        style={{ borderLeft: `4px solid ${hueOf(t)}` }}>
                        <span className="flex items-center gap-2">
                          <span className={`font-mono2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                            i === 0 ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_14px_rgba(240,185,11,0.5)]"
                            : i === 1 ? "bg-slate-300 text-slate-900"
                            : i === 2 ? "bg-amber-700 text-amber-50"
                            : "border hairline text-cyan-300"}`} aria-hidden="true">
                            {i + 1}
                          </span>
                          <span className="min-w-[110px] flex-1 break-words text-sm font-extrabold leading-tight sm:text-base" style={{ color: hueOf(t) }}>
                            {t.name}
                            <span className="ml-1.5 text-[11px] font-bold text-[var(--dim)]">({t.symbol})</span>
                            {heldKeys.has(tokenKey(t)) && (
                              <span className="ml-1.5 rounded-md bg-emerald-400 px-1.5 py-0.5 align-middle text-[9px] font-extrabold tracking-[0.08em] text-emerald-950">TRADED</span>
                            )}
                            {tokenKey(t) === chartKey && (
                              <span className="ml-1.5 rounded-md border border-cyan-300/70 px-1.5 py-0.5 align-middle text-[9px] font-extrabold tracking-[0.08em] text-cyan-200">CHART PAR ✓</span>
                            )}
                          </span>
                          <span className="font-mono2 shrink-0 text-right">
                            <span className="block text-sm font-extrabold tabular-nums text-[#eaecef] sm:text-base">{fmtTokPrice(t)}</span>
                            <span className="block text-[10px] font-bold text-[var(--dim)]">VOL 1H ${fmtK(t.volumeH1)} · LIQ ${fmtK(t.liquidityUsd)}</span>
                          </span>
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-1.5">
                          {pctChip("5M", t.changeM5)}
                          {pctChip("1H", t.changeH1)}
                          {pctChip("24H", t.changeH24)}
                          <span className="font-mono2 ml-auto text-[10px] font-bold tracking-[0.1em] text-[var(--dim)]">
                            AI SCORE {aiScore(t)}/100
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="mt-2 text-[11px] font-bold text-[var(--dim)]">
              DexScreener trending · har 15s update · coin par click = chart. Percentage real live price se hai.
            </p>
          </div>

          {/* Mood meter + record */}
          <div>
            <p className="flex items-center gap-2 text-[11px] font-extrabold tracking-[0.18em] text-amber-300 sm:text-xs">
              <Gauge size={15} /> MARKET MOOD · LIVE SCAN
            </p>
            <p className={`font-display mt-2 font-extrabold leading-none ${stream ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl"} ${moodColor}`}>
              {moodLabel} <span className="font-mono2">{moodPct}%</span>
            </p>
            <p className="mt-1 text-xs font-bold text-[var(--dim)] sm:text-sm">
              Scan hue coins mein se {moodPct}% pichle 24H mein upar hain
            </p>
            <div className="relative mt-3 h-4 rounded-full"
              style={{ background: "linear-gradient(90deg,#f6465d 0%,#f0b90b 50%,#0ecb81 100%)" }}
              role="img" aria-label={`Market mood ${moodLabel}, ${moodPct} percent coin upar`}>
              <span className="race-knob absolute top-1/2 h-6 w-6 rounded-full border-[3px] border-white bg-[#11161f] shadow-[0_0_16px_rgba(255,255,255,0.5)]"
                style={{ left: `${Math.min(100, Math.max(0, moodPct))}%` }} aria-hidden="true" />
            </div>
            <div className="font-mono2 mt-1.5 flex justify-between text-[10px] font-extrabold tracking-[0.14em] text-[var(--dim)] sm:text-[11px]">
              <span className="text-rose-300">BEARISH</span>
              <span>MIXED</span>
              <span className="text-emerald-300">BULLISH</span>
            </div>

            <p className="mt-4 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.18em] text-violet-300 sm:text-xs">
              <History size={15} /> AI RECORD · ASLI LEDGER SE
            </p>
            <div className="font-mono2 mt-2.5 grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/[0.07] px-1.5 py-2.5">
                <p className="text-[9px] font-extrabold tracking-[0.14em] text-emerald-300 sm:text-[10px]">WIN / LOSS</p>
                <p className="mt-0.5 text-base font-extrabold tabular-nums sm:text-lg">
                  {sells > 0 ? `${wins} / ${losses}` : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-violet-400/40 bg-violet-400/[0.07] px-1.5 py-2.5">
                <p className="text-[9px] font-extrabold tracking-[0.14em] text-violet-300 sm:text-[10px]">CLOSED P&amp;L</p>
                <p className={`mt-0.5 text-base font-extrabold tabular-nums sm:text-lg ${realized >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  {sells > 0 ? <TweenMoney value={realized} signed /> : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-fuchsia-400/40 bg-fuchsia-400/[0.07] px-1.5 py-2.5">
                <p className="text-[9px] font-extrabold tracking-[0.14em] text-fuchsia-300 sm:text-[10px]">LIVE P&amp;L</p>
                <p className={`mt-0.5 text-base font-extrabold tabular-nums sm:text-lg ${livePnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  <TweenMoney value={livePnl} signed />
                </p>
              </div>
            </div>
            <p className="mt-2.5 text-xs font-bold leading-relaxed text-[var(--dim)] sm:text-sm">
              {sells === 0
                ? "Abhi koi closed trade nahi — pehla TP/SL hit hote hi record yahan live banega."
                : "Har number asli ledger + real live price se hai — TP, SL ya time-exit hit hote hi AI khud action lega."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("trending");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [pinned, setPinned] = useState<Token | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [sort, setSort] = useState("score");
  const [amount, setAmount] = useState("5");
  const [riskPct, setRiskPct] = useState(2);
  const [notice, setNotice] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [aiAmount, setAiAmount] = useState(10);
  /* BALANCE KE HISAAB SE TRADE AMOUNT (compounding): default AUTO —
   * trade budget live balance (equity) ka % hai. Balance badhega to
   * trade amount khud badhega, balance ghatega to amount khud chhota
   * hoga. FIXED mode mein purana fixed $ budget. Choice yaad rehti hai. */
  const [sizeMode, setSizeMode] = useState<"auto" | "fixed">(() => {
    try { return window.localStorage.getItem("ai-terminal-size-mode") === "fixed" ? "fixed" : "auto"; } catch { return "auto"; }
  });
  const [balancePct, setBalancePct] = useState(() => {
    try {
      const v = Number(window.localStorage.getItem("ai-terminal-balance-pct") ?? 50);
      return [25, 50, 75, 100].includes(v) ? v : 50;
    } catch { return 50; }
  });
  const changeSizeMode = (m: "auto" | "fixed") => {
    setSizeMode(m);
    try { window.localStorage.setItem("ai-terminal-size-mode", m); } catch { /* private mode */ }
  };
  const changeBalancePct = (v: number) => {
    setBalancePct(v);
    try { window.localStorage.setItem("ai-terminal-balance-pct", String(v)); } catch { /* private mode */ }
  };
  /* AI AUTO SELECT 4 ON: default ek saath 4 asset auto-choose hote
   * hain; owner 2/3/4 badal sakta hai, choice yaad rehti hai. */
  const [coinCount, setCoinCountState] = useState(() => {
    try {
      const v = Number(window.localStorage.getItem("ai-terminal-coin-count") ?? 4);
      return [2, 3, 4].includes(v) ? v : 4;
    } catch { return 4; }
  });
  const setCoinCount = (v: number) => {
    setCoinCountState(v);
    try { window.localStorage.setItem("ai-terminal-coin-count", String(v)); } catch { /* private mode */ }
  };
  const [autoMode, setAutoMode] = useState(() => {
    try { return window.localStorage.getItem("ai-terminal-auto-mode") !== "off"; } catch { return true; }
  });
  const pendingPicksRef = useRef<Token[]>([]);
  const pendingPerCoinRef = useRef(0);
  const pendingSizeLabelRef = useRef("");
  const lastAutoRef = useRef(0);
  const [confirmAiStart, setConfirmAiStart] = useState(false);
  const [researchStep, setResearchStep] = useState(-1);
  const [pendingReset, setPendingReset] = useState(false);
  const autoExitRef = useRef<Set<string>>(new Set());
  const postTradeTriedRef = useRef<Set<string>>(new Set());
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  const [starred, setStarred] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem("ai-terminal-watchlist-ca");
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch { return []; }
  });
  const prevPriceRef = useRef<{ addr: string; price: number }>({ addr: "", price: 0 });
  const [tradeEvent, setTradeEvent] = useState<TradeEvent | null>(null);
  const [lastPrices, setLastPrices] = useState<Record<string, number>>({});
  const [priceHistory, setPriceHistory] = useState<Record<string, number[]>>({});
  const [tokenFlash, setTokenFlash] = useState<Record<string, "up" | "down">>({});
  const [tickFeed, setTickFeed] = useState<TickChip[]>([]);
  const [chartToken, setChartToken] = useState<Token | null>(null);
  const [streamMode, setStreamMode] = useState(false);
  /* AUTO TRADE CHART: jo coin trade hue hain, unka chart set wait
   * (10-30 second) par khud badalta hai (normal page + stream dono
   * par). ON/OFF + wait sirf upar fixed bar se hota hai. Koi coin
   * manual click karne par auto ruk jata hai. Choice yaad rehti hai. */
  const [autoSpotlight, setAutoSpotlight] = useState(() => {
    try { return window.localStorage.getItem("ai-terminal-auto-chart") !== "off"; } catch { return true; }
  });
  const [autoWaitSecs, setAutoWaitSecs] = useState(() => {
    try { return clampAutoWait(Number(window.localStorage.getItem("ai-terminal-auto-chart-wait") ?? 10)); } catch { return 10; }
  });
  const autoWaitRef = useRef(autoWaitSecs);
  autoWaitRef.current = autoWaitSecs;
  const [autoSecsLeft, setAutoSecsLeft] = useState(autoWaitSecs);
  const autoSecsRef = useRef(autoWaitSecs);
  const [streamConfirm, setStreamConfirm] = useState(false);
  /* Notification system: naya meme coin post + AI buy/sell — hamesha ON.
   * Toast bada dikhta hai (stream par bhi), bell panel mein history,
   * browser notification + sound optional toggle se. */
  const [notifFeed, setNotifFeed] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);
  const [alertToast, setAlertToast] = useState<MemeAlert | null>(null);
  const alertQueueRef = useRef<MemeAlert[]>([]);
  const [queueCount, setQueueCount] = useState(0);
  /* RE-CLICKABLE alert: band/auto-dismiss ho gaya alert bhi phir khulta hai.
   * lastAlert = sabse recent alert coin (floating PHIR KHOLO chip + stream
   * top-bar button isi se banta hai). alertPinned = user ne khud re-open
   * kiya hai, to auto-dismiss nahi hoga — band karne tak rahega. */
  const [lastAlert, setLastAlert] = useState<MemeAlert | null>(null);
  const [alertPinned, setAlertPinned] = useState(false);
  const [reopenChipHiddenKey, setReopenChipHiddenKey] = useState("");
  /* Browser notification click -> alert re-open (function neeche banta hai,
   * ref se hamesha latest wala chalega). */
  const reopenNotifRef = useRef<(item: NotifItem) => void>(() => {});
  const seenAlertsRef = useRef<Set<string> | null>(null);
  const [soundOn, setSoundOn] = useState(() => {
    try { return window.localStorage.getItem("ai-terminal-notif-sound") !== "off"; } catch { return true; }
  });
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  /* INTERESTING COPYRIGHT-FREE MUSIC (default ON, AUTO MIX, volume
   * 10-20% default 15%). Browser autoplay rokta hai, isliye pehle
   * tap/click par khud shuru ho jata hai. Track choice yaad rehti
   * hai; naya trade tone bhi isi volume par bajta hai. */
  const [musicOn, setMusicOn] = useState(() => {
    try { return window.localStorage.getItem("ai-terminal-music") !== "off"; } catch { return true; }
  });
  const [musicVolume, setMusicVolumeState] = useState(() => {
    try { return clampMusicVolume(Number(window.localStorage.getItem("ai-terminal-music-volume") ?? 15)); } catch { return 15; }
  });
  const [musicMode, setMusicMode] = useState<MusicMode>(() => {
    try {
      const saved = window.localStorage.getItem("ai-terminal-music-track");
      return isMusicMode(saved) ? saved : "auto";
    } catch { return "auto"; }
  });
  const [nowPlayingId, setNowPlayingId] = useState<MusicTrackId>(() => (musicMode === "auto" ? "lofi" : musicMode));
  const musicOnRef = useRef(musicOn);
  musicOnRef.current = musicOn;
  const musicVolumeRef = useRef(musicVolume);
  musicVolumeRef.current = musicVolume;
  const musicModeRef = useRef(musicMode);
  musicModeRef.current = musicMode;
  /* AUTO MIX mein track badle to screen par naam bhi badal jaye. */
  useEffect(() => {
    setMusicTrackListener(setNowPlayingId);
    return () => setMusicTrackListener(null);
  }, []);
  useEffect(() => {
    if (!musicOn) { stopMusic(); return; }
    startMusic(musicVolumeRef.current, musicModeRef.current);
    const resume = () => { if (musicOnRef.current) startMusic(musicVolumeRef.current, musicModeRef.current); };
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    return () => {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
  }, [musicOn]);
  const toggleMusic = () => {
    setMusicOn((v) => {
      try { window.localStorage.setItem("ai-terminal-music", v ? "off" : "on"); } catch { /* private mode */ }
      if (v) stopMusic(); else startMusic(musicVolumeRef.current, musicModeRef.current);
      return !v;
    });
  };
  /* Track par tap = wahi track turant bajao (music band ho to on bhi). */
  const selectMusicMode = (mode: MusicMode) => {
    setMusicMode(mode);
    musicModeRef.current = mode;
    if (mode !== "auto") setNowPlayingId(mode);
    try {
      window.localStorage.setItem("ai-terminal-music-track", mode);
      window.localStorage.setItem("ai-terminal-music", "on");
    } catch { /* private mode */ }
    setMusicOn(true);
    musicOnRef.current = true;
    startMusic(musicVolumeRef.current, mode);
  };
  const changeMusicVolume = (pct: number) => {
    const v = clampMusicVolume(pct);
    setMusicVolumeState(v);
    try { window.localStorage.setItem("ai-terminal-music-volume", String(v)); } catch { /* private mode */ }
    setMusicVolume(v);
  };
  const [browserNotif, setBrowserNotif] = useState<string>(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported");
  const prevPositionKeysRef = useRef<Set<string> | null>(null);
  const [sideChartOpen, setSideChartOpen] = useState(false);
  const [tabMine, setTabMine] = useState(false);
  const [caInput, setCaInput] = useState("");
  const [universe, setUniverse] = useState<Universe>("all");
  const [budgetMode, setBudgetMode] = useState<"challenge" | "wallet">("challenge");
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [walletPct, setWalletPct] = useState(10);
  const [walletMsg, setWalletMsg] = useState("");
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletPicks, setWalletPicks] = useState<{ token: Token; amountUsd: number }[]>([]);
  const pendingModeRef = useRef<"challenge" | "wallet">("challenge");
  const prevTokenPricesRef = useRef<Record<string, number>>({});
  const historyStampRef = useRef("");
  const selectFirstRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
      if (e.key === "/" && !typing) { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "Escape" && el === searchRef.current) { setSearchInput(""); searchRef.current?.blur(); }
      if (e.key === "Escape") setSideChartOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const market = useQuery({
    queryKey: ["market", mode, mode === "search" ? searchQuery : ""],
    queryFn: () => api.getMarket({ mode, query: mode === "search" ? searchQuery : "" }),
    refetchInterval: 10000,
    staleTime: 8000,
  });
  const tokens = useMemo(() => market.data?.tokens ?? [], [market.data]);
  /* SIDE TRENDING feed: scanner mode kuch bhi ho, side list hamesha asli
   * DexScreener trending coins ki rahegi. Mode trending par yehi query
   * upar wali se share ho jati hai (extra fetch nahi). */
  const trendingMarket = useQuery({
    queryKey: ["market", "trending", ""],
    queryFn: () => api.getMarket({ mode: "trending", query: "" }),
    refetchInterval: 15000,
    staleTime: 10000,
  });
  const trendingSideCoins = useMemo(
    () => (trendingMarket.data?.tokens ?? []).slice(0, 8),
    [trendingMarket.data],
  );
  /* LIVE ACTION BOX ke andar TRENDING COIN LIST ke liye wahi feed,
   * thode zyada coin (box mein top 8 stream / top 10 main page). */
  const trendingBoxCoins = useMemo(
    () => (trendingMarket.data?.tokens ?? []).slice(0, 12),
    [trendingMarket.data],
  );
  // Crypto coins (Kraken) + forex pairs + commodities (Yahoo Finance) — live.
  const cryptoMarket = useQuery({
    queryKey: ["asset-market", "crypto"],
    queryFn: () => api.getAssetMarket({ assetClass: "crypto" }),
    refetchInterval: 12000, staleTime: 8000,
  });
  const forexMarket = useQuery({
    queryKey: ["asset-market", "forex"],
    queryFn: () => api.getAssetMarket({ assetClass: "forex" }),
    refetchInterval: 15000, staleTime: 10000,
  });
  const commodityMarket = useQuery({
    queryKey: ["asset-market", "commodity"],
    queryFn: () => api.getAssetMarket({ assetClass: "commodity" }),
    refetchInterval: 15000, staleTime: 10000,
  });
  const cryptoTokens = useMemo(() => cryptoMarket.data?.tokens ?? [], [cryptoMarket.data]);
  const forexTokens = useMemo(() => forexMarket.data?.tokens ?? [], [forexMarket.data]);
  const commodityTokens = useMemo(() => commodityMarket.data?.tokens ?? [], [commodityMarket.data]);
  const assetTokens = useMemo(
    () => [...cryptoTokens, ...forexTokens, ...commodityTokens],
    [cryptoTokens, forexTokens, commodityTokens],
  );
  const universeTokens = useMemo(() => {
    if (universe === "meme") return tokens;
    if (universe === "crypto") return cryptoTokens;
    if (universe === "forex") return forexTokens;
    if (universe === "commodity") return commodityTokens;
    return [...tokens, ...assetTokens];
  }, [universe, tokens, cryptoTokens, forexTokens, commodityTokens, assetTokens]);
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  /* Roz 12AM IST balance refresh + naya target unlock. Query har 20s
   * chalti hai — raat 12 baje page/stream khula ho to naya target
   * khud unlock hokar dikh jayega; page band ho to 12AM schedule
   * server par unlock kar deta hai. */
  const dailyCycle = useQuery({
    queryKey: ["daily-cycle"],
    queryFn: () => api.getDailyCycle({}),
    refetchInterval: 20000,
    staleTime: 15000,
  });
  const positions = useMemo(() => state.data?.positions ?? [], [state.data]);
  const positionKeys = useMemo(
    () => positions.filter((p) => p.address).map((p) => keyOf(p.chain, p.address)),
    [positions],
  );
  const positionItems = useMemo(
    () => positions.filter((p) => p.address).map((p) => ({ address: p.address, chain: p.chain })),
    [positions],
  );
  const prices = useQuery({
    queryKey: ["prices", positionItems.map((i) => `${i.chain}:${i.address}`).join(",")],
    queryFn: () => api.getPrices({ items: positionItems }),
    enabled: positionItems.length > 0,
    refetchInterval: 5000,
    staleTime: 4000,
  });
  const watch = useQuery({
    queryKey: ["watch-coins"],
    queryFn: () => api.getWatchCoins({}),
    refetchInterval: 15000,
    staleTime: 10000,
  });
  const watchTokens = useMemo(() => watch.data?.tokens ?? [], [watch.data]);
  /* New meme coin post feed — har 15 second DexScreener newest verified
   * profile posts. Naya coin aate hi notification (toast + bell + browser). */
  const memeAlerts = useQuery({
    queryKey: ["meme-alerts"],
    queryFn: () => api.getNewMemeAlerts({}),
    refetchInterval: 15000,
    staleTime: 10000,
  });
  const memeAlertTokens = useMemo(() => memeAlerts.data?.tokens ?? [], [memeAlerts.data]);

  const pushNotif = (
    kind: NotifItem["kind"], title: string, detail: string,
    coinRef?: { symbol?: string; address?: string; chain?: string; alertCoin?: MemeAlert; coin?: Token },
  ) => {
    const item: NotifItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, kind, title, detail, at: Date.now(),
      symbol: coinRef?.symbol ?? coinRef?.alertCoin?.symbol ?? coinRef?.coin?.symbol,
      address: coinRef?.address ?? coinRef?.alertCoin?.address ?? coinRef?.coin?.address,
      chain: coinRef?.chain ?? coinRef?.alertCoin?.chain ?? coinRef?.coin?.chain,
      alertCoin: coinRef?.alertCoin,
      coin: coinRef?.coin,
      clicks: 0,
    };
    setNotifFeed((prev) => [item, ...prev].slice(0, 40));
    setUnread((n) => n + 1);
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        const n = new Notification(title, { body: `${detail} (Notification par click karo — alert phir khulega.)`, tag: item.id });
        /* Browser notification bhi RE-CLICKABLE: click = terminal focus +
         * wahi alert card/chart phir khula. */
        n.onclick = () => {
          try { window.focus(); } catch { /* iframe */ }
          reopenNotifRef.current(item);
          n.close();
        };
      } catch { /* iframe block — in-page toast hai hi */ }
    }
    /* NAYA TRADE = 1 TONE music set volume (10-20%) par. Baaki alerts
     * par purani halki beep. SOUND ya MUSIC mein se ek bhi ON ho to
     * trade tone bajega — owner ne khaas manga hai. */
    if (kind === "buy" && (soundOnRef.current || musicOnRef.current)) {
      playTradeTone(musicVolumeRef.current);
    } else if (soundOnRef.current) {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const ac = new Ctx();
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(kind === "newcoin" ? 880 : 660, ac.currentTime);
          osc.frequency.exponentialRampToValueAtTime(kind === "newcoin" ? 1320 : 990, ac.currentTime + 0.18);
          gain.gain.setValueAtTime(0.12, ac.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35);
          osc.connect(gain).connect(ac.destination);
          osc.start();
          osc.stop(ac.currentTime + 0.36);
          osc.onended = () => { void ac.close(); };
        }
      } catch { /* sound blocked until user tap — toast dikhta rahega */ }
    }
  };
  const pushNotifRef = useRef(pushNotif);
  pushNotifRef.current = pushNotif;

  /* Naye meme coin post detect karo: pehli load par purane posts seed ho
   * jate hain (spam nahi), uske baad jo naya aaye usi par notification.
   * Seen list localStorage mein — page dobara khulne par bhi purane coin
   * par dobara notification nahi aayega, sirf sach mein naye par. */
  useEffect(() => {
    if (memeAlertTokens.length === 0) return;
    if (seenAlertsRef.current === null) {
      let stored: string[] = [];
      try {
        const raw = window.localStorage.getItem("ai-terminal-seen-meme-alerts");
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        stored = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
      } catch { stored = []; }
      seenAlertsRef.current = new Set(stored);
      if (stored.length === 0) {
        for (const t of memeAlertTokens) seenAlertsRef.current.add(tokenKey(t));
        try {
          window.localStorage.setItem("ai-terminal-seen-meme-alerts", JSON.stringify([...seenAlertsRef.current].slice(-300)));
        } catch { /* private mode */ }
        return;
      }
    }
    const seen = seenAlertsRef.current;
    const fresh = memeAlertTokens.filter((t) => !seen.has(tokenKey(t)));
    if (fresh.length === 0) return;
    for (const t of fresh) seen.add(tokenKey(t));
    try {
      window.localStorage.setItem("ai-terminal-seen-meme-alerts", JSON.stringify([...seen].slice(-300)));
    } catch { /* private mode */ }
    for (const t of fresh.slice(0, 5)) {
      const { verifiedCount, checks } = alertResearch(t);
      pushNotifRef.current(
        "newcoin",
        `🚀 NEW MEME COIN POST: ${t.symbol}`,
        `${t.name} (${chainLabel(t.chain)}) — AI score ${aiScore(t)}/100, account research ${verifiedCount}/${checks.length} check pass, liquidity $${fmtK(t.liquidityUsd)}, 1h buy/sell ${t.buysH1}/${t.sellsH1}. Alert band ho jaye to bell history se baar-baar phir kholo, Sir.`,
        { alertCoin: t },
      );
    }
    setAlertToast((current) => {
      if (current) {
        alertQueueRef.current = [...alertQueueRef.current, ...fresh].slice(0, 6);
        setQueueCount(alertQueueRef.current.length);
        return current;
      }
      const [first, ...rest] = fresh;
      alertQueueRef.current = [...alertQueueRef.current, ...rest].slice(0, 6);
      setQueueCount(alertQueueRef.current.length);
      return first ?? null;
    });
  }, [memeAlertTokens]);

  /* Toast auto-dismiss + queue ka agla coin. Stream par zyada der dikhta
   * hai taaki audience padh sake. RE-CLICKABLE: auto-dismiss ke baad bhi
   * lastAlert yaad rehta hai — PHIR KHOLO chip / bell history se wahi
   * alert baar-baar khulta hai. User ne khud re-open kiya ho (pinned) to
   * auto-dismiss bilkul nahi, band karne tak rahega. */
  useEffect(() => {
    if (alertToast) {
      setLastAlert(alertToast);
      setReopenChipHiddenKey("");
    }
  }, [alertToast]);
  /* Page khulte hi sabse latest meme post hi "last alert" hai — PHIR KHOLO
   * chip/button turant milta hai, naye alert ka wait nahi karna padta. */
  useEffect(() => {
    const latest = memeAlertTokens[0];
    if (!lastAlert && latest) setLastAlert(latest);
  }, [memeAlertTokens, lastAlert]);
  useEffect(() => {
    if (!alertToast || alertPinned) return;
    const id = setTimeout(() => {
      const [next, ...rest] = alertQueueRef.current;
      alertQueueRef.current = rest;
      setQueueCount(rest.length);
      setAlertToast(next ?? null);
    }, streamMode ? 18000 : 14000);
    return () => clearTimeout(id);
  }, [alertToast, streamMode, alertPinned]);

  const dismissAlertToast = () => {
    const [next, ...rest] = alertQueueRef.current;
    alertQueueRef.current = rest;
    setQueueCount(rest.length);
    setAlertPinned(false);
    setAlertToast(next ?? null);
  };

  /** Band ho gaya alert PHIR KHOLO — kitni bhi baar. Live feed mein coin
   *  abhi hai to fresh data wala card, nahi to snapshot wala card. Pinned
   *  rehta hai: khud band karne tak auto-dismiss nahi hoga. */
  const reopenAlert = (t: MemeAlert) => {
    const live = memeAlertTokens.find((x) => tokenKey(x) === tokenKey(t));
    alertQueueRef.current = [];
    setQueueCount(0);
    setAlertPinned(true);
    setLastAlert(live ?? t);
    setReopenChipHiddenKey("");
    setAlertToast(live ?? t);
  };

  const enableBrowserNotif = async () => {
    if (!("Notification" in window)) { setBrowserNotif("unsupported"); return; }
    try {
      const perm = await Notification.requestPermission();
      setBrowserNotif(perm);
      if (perm === "granted") {
        pushNotif("newcoin", "🔔 NOTIFICATION ON HO GAYA", "Ab naya meme coin post aur AI buy/sell par browser notification bhi aayega, Sir.");
      }
    } catch {
      setBrowserNotif("denied");
    }
  };
  const savedAddrs = useMemo(
    () => new Set((watch.data?.saved ?? []).map((x) => keyOf(x.chain, x.address))),
    [watch.data],
  );
  /* AI jo coin BUY kare, uski notification hamesha: naya position dikhte hi
   * bell + browser notification. Pehli load ke purane positions seed hote
   * hain, un par spam nahi. */
  useEffect(() => {
    if (!state.data) return;
    const keys = new Set(positions.map((p) => keyOf(p.chain, p.address)));
    if (prevPositionKeysRef.current === null) {
      prevPositionKeysRef.current = keys;
      return;
    }
    const prev = prevPositionKeysRef.current;
    for (const pos of positions) {
      if (!prev.has(keyOf(pos.chain, pos.address))) {
        pushNotifRef.current(
          "buy",
          `✅ AI NE BUY KIYA: ${pos.symbol}`,
          `$${pos.costUsd.toFixed(2)} lagaya entry ${fmtPosPrice(pos.chain, pos.avgPrice)} par (${chainLabel(pos.chain)}). Live P&L terminal + stream par chal raha hai, Sir. Alert par click karo — chart phir khulega.`,
          { symbol: pos.symbol, address: pos.address, chain: pos.chain },
        );
      }
    }
    prevPositionKeysRef.current = keys;
  }, [positions, state.data]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const invalidateWatch = () => queryClient.invalidateQueries({ queryKey: ["watch-coins"] });

  useEffect(() => {
    try { window.localStorage.setItem("ai-terminal-watchlist-ca", JSON.stringify(starred)); } catch { /* private mode */ }
  }, [starred]);

  /* Traded coins ke poore live records (getPrices se) — coin trending
   * list se bahar ho jaye to bhi uska chart auto-rotation mein rahega. */
  const positionTokens = useMemo(() => prices.data?.tokens ?? [], [prices.data]);
  // Keep the selected token fresh from each live refresh; pin it if it leaves the list.
  const allTokens = useMemo(
    () => [...positionTokens, ...tokens, ...trendingSideCoins, ...assetTokens, ...watchTokens],
    [positionTokens, tokens, trendingSideCoins, assetTokens, watchTokens],
  );
  const selected: Token | null = useMemo(() => {
    const live = allTokens.find((t) => tokenKey(t) === selectedKey);
    if (live) return live;
    if (pinned && tokenKey(pinned) === selectedKey) return pinned;
    return universeTokens[0] ?? tokens[0] ?? pinned;
  }, [allTokens, universeTokens, tokens, selectedKey, pinned]);

  useEffect(() => {
    if (selectFirstRef.current && tokens.length > 0) {
      selectFirstRef.current = false;
      const first = tokens[0];
      if (first) { setAutoSpotlight(false); setSelectedKey(tokenKey(first)); setPinned(first); }
    }
  }, [tokens]);

  /* Manual coin click = auto chart ruk jata hai, taaki dekhte waqt chart
   * khud na badal jaye. Auto-rotation pickAuto use karta hai. */
  const pick = (t: Token) => { setAutoSpotlight(false); setSelectedKey(tokenKey(t)); setPinned(t); };
  const pickAuto = (t: Token) => { setSelectedKey(tokenKey(t)); setPinned(t); };
  /** Coin click = chart RIGHT SIDE panel mein khulega, wahi jahan ho.
   *  Page upar scroll NAHI hoga — list apni jagah rehti hai, chart side
   *  mein dikhta hai, doosra coin click karne par wahi chart badal jata hai. */
  const showChartRight = (t: Token) => {
    pick(t);
    setSideChartOpen(true);
  };
  const selectedLive = useLivePrice(selected);
  const selectedLivePrice = selectedLive.price ?? selected?.priceUsd ?? 0;
  const selectedIsLive = !!selected && allTokens.some(
    (t) => tokenKey(t) === tokenKey(selected));

  /** Asset class badlo: AI + scanner usi class par, pehla asset select. */
  const handleUniverse = (u: Universe) => {
    setUniverse(u);
    setTabMine(false);
    setFilter("ALL");
    const list = u === "meme" ? tokens
      : u === "crypto" ? cryptoTokens
      : u === "forex" ? forexTokens
      : u === "commodity" ? commodityTokens
      : [...tokens, ...assetTokens];
    const first = [...list].sort((a, b) => aiScore(b) - aiScore(a))[0];
    if (first && u !== "all") pick(first);
  };

  const ownerView = state.data?.isOwner ?? true;
  const balance = state.data?.balance ?? 20;
  const priceMap = useMemo(() => {
    const m = new Map<string, number>();
    // Last known real prices stay on screen if one fetch misses — P&L never
    // snaps back to entry price just because a tick was dropped.
    for (const [addr, price] of Object.entries(lastPrices)) m.set(addr, price);
    for (const t of tokens) m.set(tokenKey(t), t.priceUsd);
    for (const t of trendingSideCoins) m.set(tokenKey(t), t.priceUsd);
    for (const t of assetTokens) m.set(tokenKey(t), t.priceUsd);
    for (const t of watchTokens) m.set(tokenKey(t), t.priceUsd);
    for (const t of positionTokens) m.set(tokenKey(t), t.priceUsd);
    for (const p of prices.data?.prices ?? []) m.set(keyOf(p.chain, p.address), p.priceUsd);
    if (selected) m.set(tokenKey(selected), selectedLivePrice > 0 ? selectedLivePrice : selected.priceUsd);
    return m;
  }, [tokens, trendingSideCoins, assetTokens, watchTokens, positionTokens, prices.data, selected, lastPrices, selectedLivePrice]);

  // Record every real observed price: session history drives the live charts,
  // and per-token direction drives the scanner tick flashes.
  useEffect(() => {
    const stamp = `${market.data?.fetchedAt ?? ""}|${cryptoMarket.data?.fetchedAt ?? ""}|${forexMarket.data?.fetchedAt ?? ""}|${commodityMarket.data?.fetchedAt ?? ""}|${prices.data?.fetchedAt ?? ""}`;
    if (stamp === "|" || stamp === historyStampRef.current) return;
    historyStampRef.current = stamp;
    const observed: Record<string, number> = {};
    for (const t of universeTokens) observed[tokenKey(t)] = t.priceUsd;
    for (const t of assetTokens) observed[tokenKey(t)] = t.priceUsd;
    for (const p of prices.data?.prices ?? []) observed[keyOf(p.chain, p.address)] = p.priceUsd;
    if (Object.keys(observed).length === 0) return;

    const flashes: Record<string, "up" | "down"> = {};
    for (const [addr, price] of Object.entries(observed)) {
      const prev = prevTokenPricesRef.current[addr];
      if (prev !== undefined && prev > 0 && price !== prev) flashes[addr] = price > prev ? "up" : "down";
    }
    // Live tick feed: biggest real price moves since the previous fetch.
    const symbolOf = new Map(allTokens.map((t) => [tokenKey(t), t.symbol]));
    const tokenOf = new Map(allTokens.map((t) => [tokenKey(t), t]));
    const moves: TickChip[] = [];
    for (const [addr, price] of Object.entries(observed)) {
      const prev = prevTokenPricesRef.current[addr];
      const symbol = symbolOf.get(addr);
      if (!symbol || prev === undefined || prev <= 0 || price === prev) continue;
      const pct = ((price - prev) / prev) * 100;
      if (Math.abs(pct) < 0.05) continue;
      const tok = tokenOf.get(addr);
      moves.push({ id: `${stamp}-${addr}`, symbol, dir: pct >= 0 ? "up" : "down", pct, price, priceLabel: tok ? fmtTokPrice(tok, price) : fmtPrice(price) });
    }
    if (moves.length > 0) {
      moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
      setTickFeed((prevFeed) => [...moves.slice(0, 6), ...prevFeed].slice(0, 14));
    }
    prevTokenPricesRef.current = { ...prevTokenPricesRef.current, ...observed };
    if (Object.keys(flashes).length > 0) {
      setTokenFlash(flashes);
      const id = setTimeout(() => setTokenFlash({}), 900);
      // cleared below via cleanup of next run; also self-clears
      void id;
    }
    setLastPrices((prev) => ({ ...prev, ...observed }));
    const held = new Set(positionKeys);
    if (held.size > 0) {
      setPriceHistory((prev) => {
        const next = { ...prev };
        for (const addr of held) {
          const price = observed[addr];
          if (!price) continue;
          const series = next[addr] ?? [];
          if (series[series.length - 1] !== price) next[addr] = [...series, price].slice(-40);
        }
        return next;
      });
    }
  }, [market.data?.fetchedAt, cryptoMarket.data?.fetchedAt, forexMarket.data?.fetchedAt, commodityMarket.data?.fetchedAt, prices.data?.fetchedAt, universeTokens, assetTokens, allTokens, prices.data, positionKeys]);

  // Trade event banner auto-dismiss.
  useEffect(() => {
    if (!tradeEvent) return;
    const id = setTimeout(() => setTradeEvent(null), 8000);
    return () => clearTimeout(id);
  }, [tradeEvent]);
  const fireEvent = (
    kind: TradeEvent["kind"], title: string, detail: string,
    coinRef?: { symbol?: string; address?: string; chain?: string; coin?: Token },
  ) => {
    setTradeEvent({
      id: Date.now(), kind, title, detail,
      coin: coinRef?.coin,
      symbol: coinRef?.symbol ?? coinRef?.coin?.symbol,
      address: coinRef?.address ?? coinRef?.coin?.address,
      chain: coinRef?.chain ?? coinRef?.coin?.chain,
    });
    /* Sell/target/stop ki notification bell + browser mein bhi. Buy ki
     * notification naya position detect hone par alag se aati hai.
     * Coin ref saath jata hai — alert RE-CLICKABLE rehta hai. */
    if (kind !== "buy") pushNotifRef.current(kind, title, detail, coinRef);
  };
  /* 12AM unlock detect: din badla (ya page khulne par hi unlock hua) to
   * bada banner + bell/browser notification. Pehli normal load par
   * spam nahi — sirf sach mein naya unlock. */
  const dailyDayRef = useRef<string | null>(null);
  useEffect(() => {
    const d = dailyCycle.data;
    if (!d?.isOwner) return;
    const prevDay = dailyDayRef.current;
    dailyDayRef.current = d.dayKey;
    if (prevDay === d.dayKey) return;
    if (prevDay === null && !d.refreshed) return;
    fireEvent("target", "🌙 12AM BALANCE REFRESH — NAYA TARGET UNLOCK! 🔓",
      `Balance $${d.startBalance.toFixed(2)} refresh hua, aaj ka naya target $${d.targetBalance} unlock (MAIN target — 50/75/100/125 ladder)${d.prevDayKey ? ` · Kal ka target $${d.prevTargetBalance} ${d.prevTargetHit ? "POORA 🏆" : "poora nahi hua"}` : ""}. Agla refresh kal raat 12:00 AM IST.`);
    void queryClient.invalidateQueries({ queryKey: ["state"] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dailyCycle.data?.dayKey, dailyCycle.data?.refreshed]);
  const priceOfPos = (chain: string, address: string, fallback: number) =>
    (address ? priceMap.get(keyOf(chain, address)) : undefined) ?? fallback;
  const positionsValue = positions.reduce((sum, p) => sum + p.quantity * priceOfPos(p.chain, p.address, p.avgPrice), 0);
  const equity = balance + positionsValue;
  const pnl = equity - (state.data?.startingBalance ?? 20);
  const dailyStart = dailyCycle.data?.isOwner && dailyCycle.data.startBalance > 0
    ? dailyCycle.data.startBalance : 20;
  const dailyTarget = dailyCycle.data?.isOwner && dailyCycle.data.targetBalance > 0
    ? dailyCycle.data.targetBalance : 50;
  const dayPnl = equity - dailyStart;
  const daily: DailyTarget = {
    start: dailyStart,
    target: dailyTarget,
    prevLabel: dailyCycle.data?.prevDayKey
      ? `KAL $${dailyCycle.data.prevStartBalance.toFixed(2)} → $${dailyCycle.data.prevEndBalance.toFixed(2)} · TARGET $${dailyCycle.data.prevTargetBalance} ${dailyCycle.data.prevTargetHit ? "POORA 🏆" : "POORA NAHI"}`
      : "",
  };
  const held = selected
    ? positions.find((p) => keyOf(p.chain, p.address) === tokenKey(selected))
    : undefined;
  const cashPct = equity > 0 ? Math.min(100, Math.max(0, (balance / equity) * 100)) : 100;

  useEffect(() => {
    if (!selected) return;
    const prev = prevPriceRef.current;
    if (prev.addr === tokenKey(selected) && prev.price > 0 && selected.priceUsd !== prev.price) {
      setFlash(selected.priceUsd > prev.price ? "up" : "down");
      const id = setTimeout(() => setFlash(""), 650);
      prevPriceRef.current = { addr: tokenKey(selected), price: selected.priceUsd };
      return () => clearTimeout(id);
    }
    prevPriceRef.current = { addr: tokenKey(selected), price: selected.priceUsd };
  }, [selected]);

  const listSource = tabMine ? watchTokens : universeTokens;
  const visible = useMemo(() => {
    const list = listSource.filter((t) =>
      filter === "ALL" || (filter === "STARRED" ? starred.includes(tokenKey(t)) : verdict(t) === filter));
    const sorted = [...list];
    if (sort === "score") sorted.sort((a, b) => aiScore(b) - aiScore(a));
    if (sort === "change") sorted.sort((a, b) => b.changeH24 - a.changeH24);
    if (sort === "volume") sorted.sort((a, b) => b.volumeH24 - a.volumeH24);
    if (sort === "liquidity") sorted.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    if (sort === "risk") sorted.sort((a, b) => riskScore(a) - riskScore(b));
    if (sort === "newest") sorted.sort((a, b) => b.pairCreatedAt - a.pairCreatedAt);
    return sorted;
  }, [listSource, filter, sort, starred]);

  /* ---- Real wallet: connect, balance, trade-by-balance ---- */
  const nativePrice = (symbol: string): number | null =>
    cryptoTokens.find((t) => t.symbol === symbol)?.priceUsd ?? null;
  const walletUsd = wallet && wallet.balance !== null
    ? (() => { const px = nativePrice(wallet.nativeSymbol); return px ? wallet.balance * px : null; })()
    : null;
  const walletBudgetUsd = walletUsd !== null ? (walletUsd * walletPct) / 100 : 0;
  const ethPrice = nativePrice("ETH") ?? undefined;

  const saveWallet = (w: WalletInfo | null) => {
    setWallet(w);
    try {
      if (w) window.localStorage.setItem("ai-terminal-wallet", JSON.stringify({ kind: w.kind, address: w.address }));
      else window.localStorage.removeItem("ai-terminal-wallet");
    } catch { /* private mode */ }
  };

  const refreshWalletBalance = async (w: WalletInfo): Promise<WalletInfo> => {
    try {
      const balance = w.nativeSymbol === "SOL"
        ? await fetchSolBalance(w.address)
        : w.kind === "metamask" && window.ethereum
          ? Number(BigInt(String(await window.ethereum.request({ method: "eth_getBalance", params: [w.address, "latest"] })))) / 1e18
          : await fetchEthBalance(w.address);
      return { ...w, balance };
    } catch {
      return w;
    }
  };

  const connectPhantom = async () => {
    setWalletBusy(true); setWalletMsg("");
    try {
      const provider = window.solana;
      if (!provider?.isPhantom) {
        setWalletMsg("Phantom is browser mein nahi mila, Sir — Phantom app ke andar ke browser mein terminal kholo ya computer par Phantom extension lagao, phir connect hoga. Tab tak address paste karke balance dekh sakte ho.");
        return;
      }
      const resp = await provider.connect();
      const address = resp.publicKey.toString();
      const w: WalletInfo = { kind: "phantom", address, network: "Solana", nativeSymbol: "SOL", balance: null, connected: true };
      saveWallet(await refreshWalletBalance(w));
      setWalletMsg("Phantom connect ho gaya, Sir — balance live hai. AI trade wallet balance ke % se size lega.");
    } catch {
      setWalletMsg("Phantom connect cancel ho gaya, Sir — wallet mein approve karne par hi connect hoga.");
    } finally { setWalletBusy(false); }
  };

  const connectMetamask = async () => {
    setWalletBusy(true); setWalletMsg("");
    try {
      const provider = window.ethereum;
      if (!provider) {
        setWalletMsg("MetaMask is browser mein nahi mila, Sir — MetaMask app ke andar ke browser mein terminal kholo ya computer par MetaMask extension lagao, phir connect hoga. Tab tak address paste karke balance dekh sakte ho.");
        return;
      }
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts[0] ?? "";
      if (!address) throw new Error("No account");
      const chainHex = String(await provider.request({ method: "eth_chainId" }));
      const chain = EVM_CHAINS[parseInt(chainHex, 16)] ?? { network: "EVM", symbol: "ETH" };
      const w: WalletInfo = { kind: "metamask", address, network: chain.network, nativeSymbol: chain.symbol, balance: null, connected: true };
      saveWallet(await refreshWalletBalance(w));
      setWalletMsg(`MetaMask connect ho gaya, Sir — ${chain.network} balance live hai. AI trade wallet balance ke % se size lega.`);
    } catch {
      setWalletMsg("MetaMask connect cancel ho gaya, Sir — wallet mein approve karne par hi connect hoga.");
    } finally { setWalletBusy(false); }
  };

  const viewWalletAddress = async (address: string) => {
    setWalletBusy(true); setWalletMsg("");
    try {
      const isEvm = /^0x[0-9a-fA-F]{40}$/.test(address);
      const w: WalletInfo = isEvm
        ? { kind: "view", address, network: "Ethereum", nativeSymbol: "ETH", balance: null, connected: false }
        : { kind: "view", address, network: "Solana", nativeSymbol: "SOL", balance: null, connected: false };
      const withBalance = await refreshWalletBalance(w);
      if (withBalance.balance === null) {
        setWalletMsg("Is address ka balance nahi aaya, Sir — address check karke dobara try karo.");
        return;
      }
      saveWallet(withBalance);
      setWalletMsg("Real balance dikh raha hai, Sir — ye view-only hai, trade ke liye wallet connect karo.");
    } finally { setWalletBusy(false); }
  };

  const disconnectWallet = async () => {
    try { await window.solana?.disconnect?.(); } catch { /* already disconnected */ }
    saveWallet(null);
    setBudgetMode("challenge");
    setWalletPicks([]);
    setWalletMsg("Wallet disconnect ho gaya, Sir.");
  };

  const manualRefreshWallet = async () => {
    if (!wallet) return;
    setWalletBusy(true);
    saveWallet(await refreshWalletBalance(wallet));
    setWalletBusy(false);
  };

  // Silent restore: pehle connect kiya wallet bina popup ke wapas, warna view-only balance.
  useEffect(() => {
    let saved: { kind?: string; address?: string } | null = null;
    try {
      const raw = window.localStorage.getItem("ai-terminal-wallet");
      saved = raw ? (JSON.parse(raw) as { kind?: string; address?: string }) : null;
    } catch { saved = null; }
    if (!saved?.address) return;
    const address = saved.address;
    void (async () => {
      if (saved.kind === "phantom" && window.solana?.isPhantom) {
        try {
          const resp = await window.solana.connect({ onlyIfTrusted: true });
          if (resp.publicKey.toString() === address) {
            const w: WalletInfo = { kind: "phantom", address, network: "Solana", nativeSymbol: "SOL", balance: null, connected: true };
            setWallet(await refreshWalletBalance(w));
            return;
          }
        } catch { /* not trusted anymore — view only below */ }
      }
      if (saved.kind === "metamask" && window.ethereum) {
        try {
          const accounts = (await window.ethereum.request({ method: "eth_accounts" })) as string[];
          if (accounts.some((a) => a.toLowerCase() === address.toLowerCase())) {
            const chainHex = String(await window.ethereum.request({ method: "eth_chainId" }));
            const chain = EVM_CHAINS[parseInt(chainHex, 16)] ?? { network: "EVM", symbol: "ETH" };
            const w: WalletInfo = { kind: "metamask", address, network: chain.network, nativeSymbol: chain.symbol, balance: null, connected: true };
            setWallet(await refreshWalletBalance(w));
            return;
          }
        } catch { /* view only below */ }
      }
      const isEvm = /^0x[0-9a-fA-F]{40}$/.test(address);
      const w: WalletInfo = isEvm
        ? { kind: "view", address, network: "Ethereum", nativeSymbol: "ETH", balance: null, connected: false }
        : { kind: "view", address, network: "Solana", nativeSymbol: "SOL", balance: null, connected: false };
      setWallet(await refreshWalletBalance(w));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wallet balance har 30 second live refresh.
  useEffect(() => {
    if (!wallet) return;
    const id = setInterval(() => {
      void refreshWalletBalance(wallet).then((w) => {
        if (w.balance !== null && w.balance !== wallet.balance) setWallet(w);
      });
    }, 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet?.address, wallet?.kind]);

  const gainers = universeTokens.filter((t) => t.changeH24 >= 0).length;
  const moodPct = universeTokens.length ? Math.round((gainers / universeTokens.length) * 100) : 50;
  const moodLabel = moodPct >= 60 ? "BULLISH" : moodPct <= 40 ? "BEARISH" : "MIXED";
  const avgScore = universeTokens.length ? Math.round(universeTokens.reduce((s, t) => s + aiScore(t), 0) / universeTokens.length) : 0;
  const topToken = universeTokens.length
    ? universeTokens.reduce((best, t) => (aiScore(t) > aiScore(best) ? t : best), universeTokens[0] as Token)
    : null;
  /* POST VERIFY map: naya-post feed mein jo coin hai, uska poora
   * real/fake research yahan se milega; baaki on-chain verify honge. */
  const alertByKey = useMemo(
    () => new Map(memeAlertTokens.map((t) => [tokenKey(t), t])),
    [memeAlertTokens],
  );
  const verifyOf = (t: Token): VerifyResult => verifyToken(t, alertByKey.get(tokenKey(t)) ?? null);
  const aiPool = useMemo(
    () => [...universeTokens]
      .filter((t) => (assetClassOf(t) === "meme" ? t.liquidityUsd >= 10000 : true) && riskScore(t) < 68)
      .sort((a, b) => aiScore(b) - aiScore(a))
      .slice(0, 8),
    [universeTokens],
  );
  const aiCandidates = aiPool.slice(0, 4);
  // Automatic multi-coin picks: top-ranked, VERIFIED (fake-risk band),
  // safe, not already held. Verify fail = AI trade nahi lega.
  const heldAddrs = new Set(positions.map((pos) => keyOf(pos.chain, pos.address)));
  const aiPicks = aiPool
    .filter((t) => verdict(t) !== "AVOID" && verifyOf(t).tradeAllowed && !heldAddrs.has(tokenKey(t)))
    .slice(0, coinCount);
  const challengeStarted = (state.data?.trades.length ?? 0) > 0;
  /* BALANCE KE HISAAB SE SIZE: AUTO mein budget = live balance (equity)
   * ka balancePct% — $20 par 50% = $10, balance $30 hua to $15, $40 hua
   * to $20, $100 hua to $50. Cash se zyada kabhi nahi lagega (cap).
   * Fresh $20 restart par size $20 ke hisaab se banta hai. */
  const sizingEquity = ownerView ? equity : 20;
  const sizingCash = ownerView ? balance : 20;
  const autoBudgetRaw = Math.round(((sizingEquity * balancePct) / 100) * 100) / 100;
  const challengeBudgetRaw = sizeMode === "auto" ? autoBudgetRaw : aiAmount;
  const challengeBudget = challengeStarted
    ? Math.min(challengeBudgetRaw, Math.round(sizingCash * 100) / 100)
    : challengeBudgetRaw;
  const freshBudget = sizeMode === "auto" ? Math.round(((20 * balancePct) / 100) * 100) / 100 : aiAmount;
  const perCoinBudget = challengeBudgetRaw / coinCount;
  const sizingLabel = sizeMode === "auto"
    ? `BALANCE KA ${balancePct}%`
    : `FIXED $${aiAmount}`;
  const effectiveBudget = budgetMode === "wallet" ? walletBudgetUsd : challengeBudget;
  const perCoin = aiPicks.length > 0 ? effectiveBudget / aiPicks.length : 0;
  /* Auto-refill effects price tick par reset na hon, isliye sizing
   * hamesha ref se latest padha jata hai. */
  const sizingRef = useRef({ equity: 20, balancePct: 50, sizeMode: "auto" as "auto" | "fixed", aiAmount: 10, coinCount: 4 });
  sizingRef.current = { equity, balancePct, sizeMode, aiAmount, coinCount };
  const perCoinFromBalance = () => {
    const s = sizingRef.current;
    const total = s.sizeMode === "auto" ? (s.equity * s.balancePct) / 100 : s.aiAmount;
    return total / s.coinCount;
  };
  const targetEquity = dailyTarget;
  const targetPct = Math.min(100, Math.max(0,
    dailyTarget > dailyStart ? ((equity - dailyStart) / (dailyTarget - dailyStart)) * 100 : 0));

  /* AUTO TRADE CHART LIVE — SET WAIT (10-30 SECOND) PAR: sirf wohi coin
   * chart par ghumenge jo AI ne trade kiye hain (open positions).
   * Normal page aur STREAM dono par chalta hai. Naya trade aate hi
   * chart usi par aa jata hai, phir wait khatam hote hi agla traded
   * coin. Manual click = auto band. ON/OFF + wait upar fixed bar se. */
  const tradedTokens = useMemo(() => {
    const seen = new Set<string>();
    return positions
      .map((pos) => allTokens.find((t) => keyOf(pos.chain, pos.address) === tokenKey(t)))
      .filter((t): t is Token => !!t)
      .filter((t) => {
        const k = tokenKey(t);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [positions, allTokens]);
  const spotlightTokens = tradedTokens;
  const tradedRef = useRef<Token[]>([]);
  tradedRef.current = tradedTokens;
  const selectedKeyRef = useRef("");
  selectedKeyRef.current = selected ? tokenKey(selected) : selectedKey;
  const tradedKeysJoined = tradedTokens.map((t) => tokenKey(t)).join(",");
  const resetAutoCountdown = () => { autoSecsRef.current = autoWaitRef.current; setAutoSecsLeft(autoWaitRef.current); };
  /* EK fixed jagah wala control: upar sticky bar (stream par top bar).
   * Toggle ya wait badalte hi countdown naye wait se fresh start. */
  const toggleAutoChart = () => { setAutoSpotlight((v) => !v); resetAutoCountdown(); };
  const changeAutoWait = (secs: number) => {
    const next = clampAutoWait(secs);
    autoWaitRef.current = next;
    setAutoWaitSecs(next);
    autoSecsRef.current = next;
    setAutoSecsLeft(next);
  };
  /* Auto ON + traded coin hai, par chart kisi aur coin par hai (naya trade
   * aaya / auto abhi chalu kiya / traded coin sell ho gaya) — chart turant
   * pehle traded coin par le aao, wait ka intezaar nahi. */
  useEffect(() => {
    if (!autoSpotlight || tradedTokens.length === 0) return;
    if (tradedTokens.some((t) => tokenKey(t) === selectedKeyRef.current)) return;
    const first = tradedTokens[0];
    if (first) { pickAuto(first); resetAutoCountdown(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSpotlight, tradedKeysJoined, selectedKey]);
  /* 1-second countdown; 0 par agla traded coin. Ek hi traded coin ho to
   * wahi chart live rehta hai, countdown sirf refresh cycle dikhata hai. */
  useEffect(() => {
    if (!autoSpotlight || tradedTokens.length === 0) return;
    resetAutoCountdown();
    const id = setInterval(() => {
      if (autoSecsRef.current > 1) {
        autoSecsRef.current -= 1;
        setAutoSecsLeft(autoSecsRef.current);
        return;
      }
      const list = tradedRef.current;
      if (list.length > 1) {
        const idx = list.findIndex((t) => tokenKey(t) === selectedKeyRef.current);
        const next = list[(idx + 1) % list.length] ?? list[0];
        if (next) pickAuto(next);
      }
      resetAutoCountdown();
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSpotlight, tradedTokens.length, autoWaitSecs]);
  useEffect(() => {
    try { window.localStorage.setItem("ai-terminal-auto-chart", autoSpotlight ? "on" : "off"); } catch { /* private mode */ }
  }, [autoSpotlight]);
  useEffect(() => {
    try { window.localStorage.setItem("ai-terminal-auto-chart-wait", String(autoWaitSecs)); } catch { /* private mode */ }
  }, [autoWaitSecs]);
  const autoChartIndex = tradedTokens.findIndex((t) => selected && tokenKey(t) === tokenKey(selected));
  const autoNextToken = tradedTokens.length > 1
    ? tradedTokens[(Math.max(autoChartIndex, 0) + 1) % tradedTokens.length]
    : tradedTokens[0];
  /* Chart par abhi jo coin hai uski position (entry/P&L ke liye). */
  const chartPos = selected
    ? positions.find((p) => keyOf(p.chain, p.address) === tokenKey(selected))
    : undefined;
  const chartPosLive = chartPos ? priceOfPos(chartPos.chain, chartPos.address, chartPos.avgPrice) : 0;
  const chartPosDiff = chartPos ? chartPos.quantity * chartPosLive - chartPos.costUsd : 0;
  const chartPosDiffPct = chartPos && chartPos.avgPrice > 0
    ? ((chartPosLive - chartPos.avgPrice) / chartPos.avgPrice) * 100 : 0;
  /* Chart wale coin ki ENTRY/SL/TP lines + buy time — chart lines aur
     right side live trade box dono yehi use karte hain. Trade nahi hai
     to AI PLAN lines live price par dikhti hain (saaf label ke saath),
     taaki chart par hamesha entry/SL/TP nazar aaye. */
  const chartTrade: TradeLines | null = chartPos
    ? tradeLinesFor(chartPos.chain, chartPos.avgPrice)
    : selected && selectedLivePrice > 0
      ? { ...tradeLinesFor(selected.chain, selectedLivePrice), plan: true }
      : null;
  const chartBuyTrade = chartPos
    ? (state.data?.trades ?? []).find(
        (t) => t.side === "BUY" && keyOf(t.chain, t.address) === keyOf(chartPos.chain, chartPos.address))
    : undefined;
  const chartBuyTime = chartBuyTrade
    ? new Date(chartBuyTrade.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : undefined;
  /* STREAM SCOREBOARD derived stats — sab real ledger/live price se.
   * Closed P&L FIFO matching se: har SELL ko uske pehle ke BUY lots se
   * milakar realized profit/loss; koi andaza ya fake win-rate nahi. */
  const investedTotal = positions.reduce((sum, pos) => sum + pos.costUsd, 0);
  const livePnlTotal = positionsValue - investedTotal;
  const posDiffPct = (pos: (typeof positions)[number]) => pos.avgPrice > 0
    ? ((priceOfPos(pos.chain, pos.address, pos.avgPrice) - pos.avgPrice) / pos.avgPrice) * 100 : 0;
  const nearestTpPos = positions.length
    ? [...positions].sort((a, b) => (posDiffPct(b) / planFor(b.chain).target) - (posDiffPct(a) / planFor(a.chain).target))[0]
    : undefined;
  const nearestSlPos = positions.length
    ? [...positions].sort((a, b) => (posDiffPct(a) / planFor(a.chain).stop) - (posDiffPct(b) / planFor(b.chain).stop))[0]
    : undefined;
  const closedStats = (() => {
    const lots = new Map<string, { qty: number; cost: number }[]>();
    let realized = 0; let wins = 0; let losses = 0; let sells = 0;
    const ordered = [...(state.data?.trades ?? [])].sort((a, b) => a.id - b.id);
    for (const t of ordered) {
      const k = keyOf(t.chain, t.address);
      if (t.side === "BUY") {
        const arr = lots.get(k) ?? [];
        arr.push({ qty: t.quantity, cost: t.amountUsd });
        lots.set(k, arr);
      } else {
        sells += 1;
        let remaining = t.quantity;
        let cost = 0;
        const arr = lots.get(k) ?? [];
        while (remaining > 0 && arr.length > 0) {
          const lot = arr[0];
          if (!lot) break;
          const take = Math.min(remaining, lot.qty);
          cost += lot.qty > 0 ? (lot.cost * take) / lot.qty : 0;
          lot.qty -= take; lot.cost -= lot.qty > 0 ? (lot.cost * take) / (lot.qty + take) : lot.cost;
          if (lot.qty <= 1e-12) arr.shift();
          remaining -= take;
        }
        const matched = t.quantity - remaining;
        if (matched > 0 && t.quantity > 0) {
          const pnlSell = (t.amountUsd * matched) / t.quantity - cost;
          realized += pnlSell;
          if (pnlSell > 0.0001) wins += 1;
          else if (pnlSell < -0.0001) losses += 1;
        }
      }
    }
    return { realized, wins, losses, sells, buys: ordered.filter((t) => t.side === "BUY").length };
  })();
  /* Position kab khuli: last SELL ke baad ki sabse pehli BUY. Isi se
   * trade-time + time-exit countdown chalta hai. */
  const buyAtOf = (pos: (typeof positions)[number]): number | null => {
    const trades = [...(state.data?.trades ?? [])]
      .filter((t) => keyOf(t.chain, t.address) === keyOf(pos.chain, pos.address))
      .sort((a, b) => a.id - b.id);
    let buyAt: number | null = null;
    for (const t of trades) {
      if (t.side === "SELL") buyAt = null;
      else if (buyAt === null) buyAt = new Date(t.createdAt).getTime();
    }
    return buyAt;
  };
  const oneBoxItems: OneBoxItem[] = positions.map((pos) => {
    const tok = tradedTokens.find((t) => keyOf(t.chain, t.address) === keyOf(pos.chain, pos.address)) ?? null;
    return {
      pos,
      livePrice: priceOfPos(pos.chain, pos.address, pos.avgPrice),
      buyAt: buyAtOf(pos),
      verify: tok ? verifyOf(tok) : {
        verdict: "RISKY" as const, score: 0, total: 5, tradeAllowed: false,
        label: "⏳ VERIFY DATA LOAD HO RAHA HAI",
        detail: "Coin ka live data aate hi real/fake verify badge dikhega.",
      },
      tok,
    };
  });
  const nextWaitingPicks = aiPicks.map((t) => ({ t, verify: verifyOf(t) }));
  const nearestTimeExit = oneBoxItems
    .filter((i) => i.buyAt !== null)
    .sort((a, b) => ((a.buyAt ?? 0) + planFor(a.pos.chain).maxHoldMins * 60_000)
      - ((b.buyAt ?? 0) + planFor(b.pos.chain).maxHoldMins * 60_000))[0];
  const streamStatus = researchStep >= 0
    ? "AI RESEARCH CHAL RAHA HAI — NAYA TRADE JALD LIVE HOGA"
    : positions.length > 0 && nearestTpPos
      ? `TP KE SABSE PAAS: ${nearestTpPos.name} (${nearestTpPos.symbol}) ${fmtPct(posDiffPct(nearestTpPos), true)} / TP +${planFor(nearestTpPos.chain).target}%${nearestSlPos && posDiffPct(nearestSlPos) < 0 ? ` · SL WATCH: ${nearestSlPos.symbol} ${fmtPct(posDiffPct(nearestSlPos), true)}` : ""}${nearestTimeExit ? ` · TIME LIMIT ${planFor(nearestTimeExit.pos.chain).maxHoldMins} MIN — ZYADA TIME LAGA TO AI EXIT + NAYA VERIFIED TRADE` : ""}`
      : aiPicks.length > 0
        ? `AI NEXT VERIFIED TRADE READY: ${aiPicks.map((t) => `${t.name} (${t.symbol})`).join(" + ")} — AUDIENCE WAIT KARO`
        : "AI MARKET SCAN + POST VERIFY KAR RAHA HAI — REAL POST / SAFE PICK DHUNDH RAHA HAI, FAKE PAR TRADE NAHI";
  // Update time usi source ka jo abhi screen par hai — pehle crypto/forex
  // dekhte waqt bhi meme (DexScreener) fetch ka time dikh raha tha.
  const updatedSourceAt = universe === "crypto" ? cryptoMarket.data?.fetchedAt
    : universe === "forex" ? forexMarket.data?.fetchedAt
    : universe === "commodity" ? commodityMarket.data?.fetchedAt
    : market.data?.fetchedAt;
  const updatedAt = updatedSourceAt
    ? new Date(updatedSourceAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "";

  const stopPct = selected ? planFor(selected.chain).stop : AI_STOP_PCT;
  const suggested = Math.min(balance, Math.floor((equity * (riskPct / 100)) / (stopPct / 100)));
  const amountNum = Number(amount) || 0;

  const onDone = (msg: string) => { setNotice(msg); invalidate(); };
  const buy = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("No token selected.");
      return api.liveBuy({
        symbol: selected.symbol, name: selected.name, address: selected.address, chain: selected.chain,
        amountUsd: amountNum, price: selected.priceUsd, riskScore: riskScore(selected), reason: reasonFor(selected),
      });
    },
    onSuccess: (r) => {
      if (r.ok && selected) {
        setAutoSpotlight(true);
        resetAutoCountdown();
        fireEvent("buy", "TRADE LIVE ON", `${selected.symbol} real coin mein $${amountNum.toFixed(2)} real live price par lag gaya — traded coin ka chart har ${autoWaitSecs} second auto ghumega, Sir.`, { coin: selected });
      }
      onDone(r.message);
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Buy failed."),
  });
  const sell = useMutation({
    mutationFn: (pos: { address: string; chain: string; symbol: string; avgPrice: number; reason?: string }) =>
      api.liveSellAll({
        address: pos.address, symbol: pos.symbol,
        price: priceOfPos(pos.chain, pos.address, pos.avgPrice),
        riskScore: selected && keyOf(pos.chain, pos.address) === tokenKey(selected) ? riskScore(selected) : 50,
        reason: pos.reason ?? "",
      }),
    onSuccess: (r, vars) => {
      if (r.ok && !vars.reason) fireEvent("sell", "TRADE CLOSE HO GAYA", `${vars.symbol} position band ho gayi real price par — paisa cash mein wapas, Sir.`, { symbol: vars.symbol, address: vars.address, chain: vars.chain });
      onDone(r.message);
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Sell failed."),
  });
  const logIt = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("No token selected.");
      return api.logDecision({
        symbol: selected.symbol, verdict: verdict(selected),
        reason: reasonFor(selected), riskScore: riskScore(selected),
      });
    },
    onSuccess: (r) => onDone(r.message),
    onError: (e) => setNotice(e instanceof Error ? e.message : "Could not save decision."),
  });
  const reset = useMutation({
    mutationFn: () => api.resetAccount({}),
    onSuccess: (r) => { setConfirmReset(false); onDone(r.message); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Reset failed."),
  });

  const addCoin = useMutation({
    mutationFn: (address: string) => api.addWatchCoin({ address }),
    onSuccess: (r) => {
      setNotice(r.message);
      if (r.ok && r.token) {
        setCaInput("");
        setTabMine(true);
        setFilter("ALL");
        showChartRight(r.token);
        invalidateWatch();
      }
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Coin add nahi hua, Sir."),
  });
  const removeCoin = useMutation({
    mutationFn: (address: string) => api.removeWatchCoin({ address }),
    onSuccess: (r) => { setNotice(r.message); invalidateWatch(); },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Coin remove nahi hua."),
  });
  const submitAddCoin = (e: FormEvent) => {
    e.preventDefault();
    const ca = caInput.trim();
    if (!ca) { setNotice("Pehle coin ka contract address (CA) paste karo, Sir — phir ADD dabao, chart khul jayega."); return; }
    addCoin.mutate(ca);
  };
  /** Chart for a held asset: known token, else live lookup by class/CA. */
  const openChartByAddress = async (address: string, symbol: string, chain = "") => {
    /* Stream par alert re-click = chart stream par hi badle, side panel
     * stream ke neeche nahi khulega. */
    const show = (t: Token) => { if (streamMode) { pick(t); setAutoSpotlight(false); } else showChartRight(t); };
    const known = allTokens.find(
      (t) => t.address.toLowerCase() === address.toLowerCase()
        && (!chain || t.chain === chain));
    if (known) { show(known); return; }
    try {
      if (chain === "crypto" || chain === "forex" || chain === "commodity") {
        const r = await api.getAssetMarket({ assetClass: chain });
        const found = r.tokens.find((t) => t.address.toLowerCase() === address.toLowerCase());
        if (found) { show(found); return; }
      } else {
        const r = await api.getMarket({ mode: "search", query: address });
        // Exact CA match hi chalega — pehla result uthana galat coin ka
        // chart khol deta tha.
        const found = r.tokens.find(
          (t) => t.address.toLowerCase() === address.toLowerCase()
            && (!chain || t.chain === chain));
        if (found) { show(found); return; }
      }
      setNotice(`${symbol} ka chart data nahi mila, Sir — refresh karke dobara try karo.`);
    } catch {
      setNotice(`${symbol} ka chart load nahi hua, Sir — refresh karke dobara try karo.`);
    }
  };

  /* ===== ALERT RE-CLICKABLE =====
   * Koi bhi alert kitni bhi baar phir khulta hai:
   * - Naya meme coin alert -> bada alert card phir (pinned, auto-band nahi)
   * - Buy/sell/target/stop alert -> usi coin ka chart phir
   * Bell history, browser notification, floating PHIR KHOLO chip aur
   * stream top-bar — sab yahi function chalate hain. Click count history
   * mein badhta hai taaki dikhe alert phir khula. */
  const reopenNotif = (item: NotifItem) => {
    setNotifFeed((prev) => prev.map((n) =>
      n.id === item.id ? { ...n, clicks: (n.clicks ?? 0) + 1 } : n));
    setUnread(0);
    if (item.alertCoin) {
      reopenAlert(item.alertCoin);
      return;
    }
    const live = item.address
      ? [...allTokens, ...memeAlertTokens].find(
          (t) => keyOf(t.chain, t.address) === keyOf(item.chain ?? "", item.address ?? ""))
      : undefined;
    const coin = live ?? item.coin;
    if (coin) {
      if (streamMode) { pick(coin); setAutoSpotlight(false); }
      else showChartRight(coin);
      return;
    }
    if (item.address) {
      void openChartByAddress(item.address, item.symbol ?? "Coin", item.chain ?? "");
      return;
    }
    setNotice("Is alert ke saath coin save nahi hai, Sir — naya alert aate hi woh baar-baar re-clickable hoga.");
  };
  reopenNotifRef.current = reopenNotif;

  /** Trade event banner par click = usi coin ka chart phir khula. */
  const reopenTradeEvent = (event: TradeEvent) => {
    if (event.coin) {
      if (streamMode) { pick(event.coin); setAutoSpotlight(false); }
      else showChartRight(event.coin);
    } else if (event.address) {
      void openChartByAddress(event.address, event.symbol ?? "Coin", event.chain ?? "");
    }
  };

  const startAi = useMutation({
    mutationFn: (resetTo20: boolean) => {
      const picks = pendingPicksRef.current;
      const each = pendingPerCoinRef.current;
      if (picks.length === 0 || each <= 0) throw new Error("Abhi safe AI setup nahi mila, Sir — refresh karke dobara research chalao.");
      return api.startAiMultiTrade({
        picks: picks.map((t, i) => ({
          symbol: t.symbol, name: t.name, address: t.address, chain: t.chain,
          amountUsd: Math.round(each * 100) / 100, riskScore: riskScore(t),
          reason: (assetClassOf(t) === "meme"
            ? `AI AUTO RESEARCH + POST VERIFY: ${verifyOf(t).label}. ${t.name} (${t.symbol}) MEME pick #${i + 1}/${picks.length} — score ${aiScore(t)}/100, momentum ${momentum(t)}/100, risk ${riskScore(t)}/100, liquidity $${fmtK(t.liquidityUsd)}, 1h buys/sells ${t.buysH1}/${t.sellsH1}, age ${fmtAge(t)}. Size ${pendingSizeLabelRef.current}: $${each.toFixed(2)} entry, stop -${planFor(t.chain).stop}%, target +${planFor(t.chain).target}%, time limit ${planFor(t.chain).maxHoldMins} min — zyada time laga to exit + naya trade. CA ${t.address}`
            : `AI AUTO RESEARCH + VERIFIED SOURCE: ${verifyOf(t).label}. ${t.name} (${t.symbol}) ${CLASS_LABEL[assetClassOf(t)]} pick #${i + 1}/${picks.length} — score ${aiScore(t)}/100, momentum ${momentum(t)}/100, risk ${riskScore(t)}/100, 24h ${fmtPct(t.changeH24, true)}. Size ${pendingSizeLabelRef.current}: $${each.toFixed(2)} entry, stop -${planFor(t.chain).stop}%, target +${planFor(t.chain).target}%, time limit ${planFor(t.chain).maxHoldMins} min.`).slice(0, 400),
        })),
        resetTo20,
      });
    },
    onSuccess: (r) => {
      setResearchStep(-1);
      setConfirmAiStart(false);
      const picks = pendingPicksRef.current;
      const first = picks[0];
      if (r.ok && first) {
        /* Trade live hote hi auto chart ON — traded coin ka chart set
         * wait par khud ghumega, pehla coin abhi dikh raha hai. */
        setAutoSpotlight(true);
        pickAuto(first);
        resetAutoCountdown();
        fireEvent("buy", "AI TRADE LIVE ON", `${picks.map((t) => t.symbol).join(" + ")} — $${pendingPerCoinRef.current.toFixed(2)} per coin, real live price par. Traded coin ka chart har ${autoWaitSecs} second auto badlega, side mein trending coins live hain, Sir.`, { coin: first });
      }
      onDone(r.message);
    },
    onError: (e) => { setResearchStep(-1); setNotice(e instanceof Error ? e.message : "AI trade start nahi hua."); },
  });

  const beginResearch = (resetTo20: boolean, picks: Token[] = aiPicks, totalUsd?: number) => {
    if (picks.length === 0) { setNotice("Abhi safe AI setup nahi mila, Sir — market refresh karke dobara research chalao."); return; }
    /* Fresh $20 restart: size naye $20 balance ke hisaab se, purane
     * bade balance ke hisaab se nahi. Baaki har trade live balance se. */
    const total = totalUsd ?? (resetTo20 && budgetMode === "challenge" ? freshBudget : effectiveBudget);
    pendingPicksRef.current = picks;
    pendingPerCoinRef.current = total / picks.length;
    pendingSizeLabelRef.current = budgetMode === "wallet"
      ? `wallet balance ka ${walletPct}%`
      : sizeMode === "auto"
        ? `balance $${(resetTo20 ? 20 : equity).toFixed(2)} ka ${balancePct}%`
        : `fixed $${aiAmount} budget`;
    pendingModeRef.current = budgetMode;
    setPendingReset(resetTo20);
    setConfirmAiStart(false);
    setResearchStep(0);
  };

  useEffect(() => {
    try { window.localStorage.setItem("ai-terminal-auto-mode", autoMode ? "on" : "off"); } catch { /* private mode */ }
  }, [autoMode]);

  // AUTO MODE: slot khaali hote hi (TP/SL/manual close ke baad) AI khud
  // research karke naya real coin chun ke real price par trade laga deta hai.
  useEffect(() => {
    if (!autoMode || budgetMode !== "challenge" || !ownerView || !challengeStarted || researchStep >= 0 || startAi.isPending) return;
    const slots = coinCount - positions.length;
    if (slots <= 0) return;
    const picks = aiPicks.slice(0, slots);
    /* Balance ke hisaab se size: balance badha hai to naya trade bhi
     * bade amount ka, balance ghata hai to chhota — compounding. */
    const each = perCoinFromBalance();
    const total = Math.min(balance, each * picks.length);
    if (picks.length === 0 || total < 1) return;
    if (Date.now() - lastAutoRef.current < 25000) return;
    const id = setTimeout(() => {
      lastAutoRef.current = Date.now();
      setNotice(`AUTO MODE, Sir — ${picks.length} khaali slot par AI research karke ${picks.map((t) => t.symbol).join(", ")} mein $${total.toFixed(2)} ka live trade laga raha hai (balance $${sizingRef.current.equity.toFixed(2)} ke hisaab se size) real price par.`);
      beginResearch(false, picks, total);
    }, 6000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMode, ownerView, challengeStarted, positions.length, coinCount, balance, researchStep]);

  /* VERIFIED POST SE TRADE: naya meme coin post REAL verify ho
   * (official links + liquidity + buy pressure pass), slot khaali ho
   * aur AUTO MODE on ho — AI usi post wale coin mein trade lega.
   * FAKE/RISKY post par kabhi nahi. Ek coin par ek hi baar try. */
  useEffect(() => {
    if (!autoMode || budgetMode !== "challenge" || !ownerView || !challengeStarted || researchStep >= 0 || startAi.isPending) return;
    if (positions.length >= coinCount || balance < 2) return;
    if (Date.now() - lastAutoRef.current < 25000) return;
    const post = memeAlertTokens.find((t) => {
      const v = verifyToken(t, t);
      return v.verdict === "REAL" && v.tradeAllowed
        && t.liquidityUsd >= 25000 && aiScore(t) >= 55 && riskScore(t) < 60
        && !heldAddrs.has(tokenKey(t)) && !postTradeTriedRef.current.has(tokenKey(t));
    });
    if (!post) return;
    const each = Math.min(balance, perCoinFromBalance());
    if (each < 1) return;
    const id = setTimeout(() => {
      postTradeTriedRef.current.add(tokenKey(post));
      lastAutoRef.current = Date.now();
      setNotice(`VERIFIED POST MILA, Sir — ${post.name} (${post.symbol}) REAL post verify pass (${verifyToken(post, post).score}/7). AI research karke $${each.toFixed(2)} ka trade le raha hai. FAKE post par AI trade nahi leta.`);
      beginResearch(false, [post], each);
    }, 4000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMode, budgetMode, ownerView, challengeStarted, positions.length, coinCount, balance, researchStep, memeAlertTokens]);

  /* EXIT + NAYA TRADE: trade zyada time le raha hai ya mann bhar gaya —
   * ek click par exit, AUTO MODE research + verify karke naya trade
   * khaali slot par khud laga dega. */
  const exitAndRotate = (pos: (typeof positions)[number]) => {
    setAutoMode(true);
    setNotice(`${pos.name} (${pos.symbol}) exit ho raha hai, Sir — AI research + post verify karke naya trade khaali slot par khud lega.`);
    sell.mutate({
      address: pos.address, chain: pos.chain, symbol: pos.symbol, avgPrice: pos.avgPrice,
      reason: `MANUAL EXIT + NAYA TRADE: ${pos.name} (${pos.symbol}) owner ne exit kiya — AI research + verify karke naya trade lega.${isMemeChain(pos.chain) ? ` CA ${pos.address}` : ""}`.slice(0, 400),
    });
  };

  useEffect(() => {
    if (researchStep < 0) return;
    if (researchStep >= RESEARCH_STEPS.length) {
      if (pendingModeRef.current === "wallet") {
        // Wallet mode: AI picks ready — final trade wallet mein tum sign karoge.
        const picks = pendingPicksRef.current;
        const each = pendingPerCoinRef.current;
        setWalletPicks(picks.map((token) => ({ token, amountUsd: each })));
        setResearchStep(-1);
        const first = picks[0];
        if (first) pick(first);
        fireEvent("buy", "AI WALLET PICKS READY — SIGN TUM KAROGE", `${picks.map((t) => t.symbol).join(" + ")} — $${each.toFixed(2)} per pick, wallet balance se. Neeche har pick ka WALLET SE TRADE button hai, Sir — sign tum karoge.`, { coin: first });
        setNotice(`AI research complete, Sir — ${picks.length} picks wallet balance ke ${walletPct}% ($${(each * picks.length).toFixed(2)}) se ready hain. Har pick par WALLET SE TRADE dabao aur wallet mein sign karo.`);
        if (ownerView) {
          for (const t of picks) {
            void api.logDecision({
              symbol: t.symbol, verdict: "AI WALLET PICK",
              reason: `AI WALLET RESEARCH: ${t.symbol} ${CLASS_LABEL[assetClassOf(t)]} — score ${aiScore(t)}/100, momentum ${momentum(t)}/100, risk ${riskScore(t)}/100, amount $${each.toFixed(2)} (wallet balance ka ${walletPct}% total). Plan stop -${planFor(t.chain).stop}% / target +${planFor(t.chain).target}%. Final sign wallet mein owner karega.${assetClassOf(t) === "meme" ? ` CA ${t.address}` : ""}`.slice(0, 400),
              riskScore: riskScore(t),
            }).then(() => invalidate()).catch(() => undefined);
          }
        }
        return;
      }
      startAi.mutate(pendingReset);
      return;
    }
    const id = setTimeout(() => setResearchStep((v) => v + 1), 750);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [researchStep]);

  // Live auto-exit: target +30% / stop -12% par AI khud sell kar deta hai real price par.
  useEffect(() => {
    if (!ownerView || sell.isPending) return;
    for (const pos of positions) {
      if (!pos.address) continue;
      const livePrice = priceMap.get(keyOf(pos.chain, pos.address));
      if (!livePrice || pos.avgPrice <= 0) continue;
      const diffPct = ((livePrice - pos.avgPrice) / pos.avgPrice) * 100;
      const plan = planFor(pos.chain);
      const key = `${keyOf(pos.chain, pos.address)}:${pos.avgPrice}`;
      if (autoExitRef.current.has(key)) continue;
      /* TIME EXIT: trade time limit se zyada chala aur TP ke paas nahi
       * hai — exit karke AI research se naya verified trade lega.
       * TP ke 80% ke paas ho to trade ko chalne do. */
      const buyAt = buyAtOf(pos);
      const heldMins = buyAt ? (Date.now() - buyAt) / 60_000 : 0;
      if (buyAt && heldMins >= plan.maxHoldMins && diffPct < plan.target * 0.8
        && diffPct > -plan.stop) {
        autoExitRef.current.add(key);
        fireEvent(
          "sell",
          "TIME POORA — AI EXIT + NAYA TRADE",
          `${pos.name} (${pos.symbol}) ${Math.round(heldMins)} minute chala, TP nahi aaya — AI exit karke research + verify se naya trade lega, Sir. Audience wait karo!`,
          { symbol: pos.symbol, address: pos.address, chain: pos.chain },
        );
        setNotice(`TIME EXIT, Sir — ${pos.symbol} ${Math.round(heldMins)} min ho gaye (limit ${plan.maxHoldMins} min), AI exit karke naya verified trade dhundhega.`);
        sell.mutate({
          address: pos.address, chain: pos.chain, symbol: pos.symbol, avgPrice: pos.avgPrice,
          reason: `AI TIME EXIT: ${pos.name} (${pos.symbol}) ${Math.round(heldMins)} min chala (limit ${plan.maxHoldMins} min), P&L ${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(1)}% — TP ke paas nahi, isliye exit + naya verified trade research se.${isMemeChain(pos.chain) ? ` CA ${pos.address}` : ""}`.slice(0, 400),
        });
        break;
      }
      if (diffPct >= plan.target || diffPct <= -plan.stop) {
        autoExitRef.current.add(key);
        const hitTarget = diffPct >= plan.target;
        fireEvent(
          hitTarget ? "target" : "stop",
          hitTarget ? "TARGET HIT — AI NE SELL KIYA" : "STOP-LOSS HIT — AI EXIT",
          hitTarget
            ? `${pos.symbol} +${diffPct.toFixed(1)}% par book ho gaya, Sir. Profit cash mein aa raha hai.`
            : `${pos.symbol} ${diffPct.toFixed(1)}% par roka gaya — $20 capital bachana first rule hai, Sir.`,
          { symbol: pos.symbol, address: pos.address, chain: pos.chain },
        );
        setNotice(hitTarget
          ? `TARGET HIT, Sir — ${pos.symbol} +${diffPct.toFixed(1)}% par AI auto-sell kar raha hai.`
          : `STOP-LOSS HIT, Sir — ${pos.symbol} ${diffPct.toFixed(1)}% par AI auto-exit kar raha hai, $20 capital bachana first rule hai.`);
        sell.mutate({
          address: pos.address, chain: pos.chain, symbol: pos.symbol, avgPrice: pos.avgPrice,
          reason: `AI AUTO-EXIT ${hitTarget ? "TARGET" : "STOP-LOSS"}: ${pos.symbol} ${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(1)}% from entry (plan stop -${plan.stop}% / target +${plan.target}%).${isMemeChain(pos.chain) ? ` CA ${pos.address}` : ""}`.slice(0, 400),
        });
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, priceMap, ownerView]);

  const toggleStar = (address: string) =>
    setStarred((prev) => (prev.includes(address) ? prev.filter((s) => s !== address) : [...prev, address]));

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) { setNotice("Token ka naam ya contract address (CA) paste karo, Sir — phir CHECK dabao."); return; }
    selectFirstRef.current = true;
    setSearchQuery(q);
    setTabMine(false);
    if (universe !== "all" && universe !== "meme") setUniverse("meme");
    setMode("search");
    setFilter("ALL");
  };
  const switchMode = (m: Mode) => { setMode(m); setTabMine(false); setFilter("ALL"); };

  const selRisk = selected ? riskScore(selected) : 0;
  const selVerdict = selected ? verdict(selected) : "WATCH";
  const selHue = selected ? hueOf(selected) : "#5b8def";

  return (
    <div className="min-h-screen">
      <SafeAreaTopScrim backgroundColor="#0b0e13" />
      <AmbientCanvas />
      {/* FULL PAGE: koi max-width bandish nahi — poori screen width use
          hoti hai, side mein khaali jagah nahi (owner: IN FULL PAGE MAKE) */}
      <main className="relative z-10 w-full px-2 pb-12 sm:px-3 xl:px-4">
        {/* Command bar */}
        <header className="glass-bar sticky top-0 z-40 -mx-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-2 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:-mx-3 sm:gap-x-3 sm:px-3 xl:-mx-4 xl:px-4">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold tracking-[0.14em] text-emerald-300 sm:px-3 sm:text-[11px] sm:tracking-[0.18em]">
            <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
            LIVE<span className="hidden min-[460px]:inline"> · REAL MARKET</span>
            <Equalizer className="text-emerald-300" />
          </span>
          <LiveClock />
          <span className="hidden shrink-0 items-center gap-1.5 rounded-full border hairline px-3 py-1 text-[11px] font-bold tracking-[0.18em] text-[var(--dim)] xl:inline-flex">
            MEME · CRYPTO · FOREX · COMMODITY
          </span>
          <button type="button"
            onClick={() => document.getElementById("wallet-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            aria-label={wallet ? `Wallet ${wallet.network} balance dekho` : "Real wallet connect karo"}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold tracking-[0.12em] transition ${
              wallet?.connected
                ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-300"
                : "border hairline text-[#eaecef] hover:bg-white/5"}`}>
            <Wallet size={13} />
            {wallet
              ? wallet.balance !== null
                ? `${wallet.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${wallet.nativeSymbol}`
                : "WALLET …"
              : <>WALLET<span className="hidden min-[460px]:inline"> CONNECT</span></>}
          </button>
          {selected && (
            <span className="font-mono2 hidden min-w-0 shrink items-baseline gap-2 overflow-hidden whitespace-nowrap text-xs xl:flex" aria-label={`Selected ${selected.symbol} at ${fmtTokPrice(selected, selectedLivePrice)}`}>
              <span className="font-bold tracking-wider" style={{ color: selHue }}>{selected.symbol}</span>
              <span className="text-[#c9d1d9]">{fmtTokPrice(selected, selectedLivePrice)}</span>
              <span className={selected.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}>
                {selected.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(selected.changeH24))}
              </span>
            </span>
          )}
          {updatedAt && <span className="font-mono2 hidden shrink-0 text-xs text-[var(--dim)] 2xl:inline">updated {updatedAt}</span>}
          <button type="button"
            onClick={() => { setBellOpen((v) => !v); setUnread(0); }}
            aria-expanded={bellOpen}
            aria-label={unread > 0 ? `Notifications kholo, ${unread} naye hain — naya meme coin aur AI trade alerts` : "Notifications kholo — naya meme coin aur AI trade alerts"}
            className={`relative ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-extrabold tracking-[0.12em] transition ${
              unread > 0
                ? "border-amber-400/70 bg-amber-400/15 text-amber-200 shadow-[0_0_18px_rgba(240,185,11,0.17)]"
                : "border hairline text-[#eaecef] hover:bg-white/5"}`}>
            {unread > 0 ? <BellRing size={14} className="bell-shake" /> : <Bell size={14} />}
            <span className="hidden min-[460px]:inline">ALERTS</span>
            {unread > 0 && (
              <span className="font-mono2 absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white shadow-[0_0_12px_rgba(246,70,93,0.31)]">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          <button type="button" onClick={() => { setStreamMode(true); setSideChartOpen(false); setChartToken(null); setBellOpen(false); }}
            aria-label="YouTube live stream mode kholo — bada chart, bada P&L, wallet address hidden"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#f6465d] px-3 py-1.5 text-[11px] font-extrabold tracking-[0.14em] text-white shadow-[0_0_20px_rgba(246,70,93,0.19)] transition hover:brightness-110">
            <Radio size={13} /> STREAM<span className="hidden min-[460px]:inline"> MODE</span>
          </button>
          {/* AUTO CHART ka EK fixed control — sticky bar mein hai, page
              kitna bhi scroll ho, ON/OFF + 10-30s wait hamesha yahi milega */}
          <AutoChartControl
            on={autoSpotlight}
            waitSecs={autoWaitSecs}
            secsLeft={autoSecsLeft}
            total={tradedTokens.length}
            nextSymbol={autoNextToken?.symbol ?? "—"}
            onToggle={toggleAutoChart}
            onWaitChange={changeAutoWait}
          />
          {/* INTERESTING COPYRIGHT-FREE MUSIC + naya trade tone */}
          <MusicControl
            on={musicOn}
            volume={musicVolume}
            mode={musicMode}
            nowPlaying={musicTrackById(nowPlayingId)}
            onToggle={toggleMusic}
            onVolume={changeMusicVolume}
            onModeChange={selectMusicMode}
            onTestTone={() => playTradeTone(musicVolume)}
          />
          <button type="button" onClick={() => { void market.refetch(); void cryptoMarket.refetch(); void forexMarket.refetch(); void commodityMarket.refetch(); }} disabled={market.isFetching}
            aria-label="Refresh live market data"
            className="inline-flex items-center gap-1.5 rounded-full border hairline px-3 py-1.5 text-[11px] font-bold tracking-[0.14em] text-[var(--dim)] transition hover:border-[#f0b90b]/60 hover:text-[#5b8def] disabled:opacity-50">
            <RefreshCw size={13} className={market.isFetching ? "animate-spin" : ""} />
            <span className="hidden min-[460px]:inline">{market.isFetching ? "UPDATING" : "REFRESH"}</span>
          </button>
        </header>

        {/* Notification panel — naya meme coin post + AI buy/sell history */}
        {bellOpen && (
          <section className="panel panel-magenta event-in relative z-30 mt-3 p-4" aria-label="Notification history aur settings">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex items-center gap-2 text-sm font-extrabold tracking-[0.14em] text-amber-200">
                <BellRing size={17} /> NOTIFICATIONS — HAMESHA ON
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.12em] text-emerald-300">
                <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                NAYA MEME COIN POST · HAR 15s CHECK
              </span>
              <div className="ml-auto flex flex-wrap gap-1.5">
                <button type="button" onClick={() => void enableBrowserNotif()}
                  disabled={browserNotif === "granted" || browserNotif === "unsupported"}
                  aria-label="Browser notification on karo naya meme coin aur AI trade ke liye"
                  className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/50 bg-blue-400/10 px-3 py-2 text-[11px] font-extrabold tracking-wide text-blue-200 transition hover:bg-blue-400/20 disabled:opacity-60">
                  <Bell size={13} />
                  {browserNotif === "granted" ? "BROWSER NOTIFICATION ON ✓"
                    : browserNotif === "denied" ? "BROWSER BLOCKED — SITE SETTINGS SE ALLOW KARO"
                    : browserNotif === "unsupported" ? "BROWSER NOTIFICATION SUPPORT NAHI"
                    : "BROWSER NOTIFICATION ON KARO"}
                </button>
                <button type="button"
                  onClick={() => {
                    setSoundOn((v) => {
                      try { window.localStorage.setItem("ai-terminal-notif-sound", v ? "off" : "on"); } catch { /* private mode */ }
                      return !v;
                    });
                  }}
                  aria-pressed={soundOn}
                  aria-label={soundOn ? "Notification sound band karo" : "Notification sound chalu karo"}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11px] font-extrabold tracking-wide transition ${
                    soundOn ? "border-amber-400/50 bg-amber-400/10 text-amber-200" : "hairline text-[var(--dim)]"}`}>
                  {soundOn ? <Volume2 size={13} /> : <VolumeX size={13} />} SOUND {soundOn ? "ON" : "OFF"}
                </button>
                <button type="button" onClick={() => setBellOpen(false)} aria-label="Notification panel band karo"
                  className="flex h-9 w-9 items-center justify-center rounded-full border hairline text-[var(--dim)] transition hover:text-[#eaecef]">
                  <X size={16} />
                </button>
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              Jab bhi DexScreener par naya meme coin verified profile post aayega, ya AI koi coin buy/sell karega —
              bada alert card screen par (stream mode mein bhi), yahan history, aur browser notification on ho to phone/PC par bhi.
              <span className="font-extrabold text-amber-200"> Har alert RE-CLICKABLE hai, Sir — neeche kisi bhi alert par baar-baar click karo, wahi alert card / chart phir khul jayega.</span>
              <span className="font-extrabold text-fuchsia-200"> Upar MUSIC control se interesting copyright-free music chalega — LOFI LOVE, TRADING PULSE, PIANO DREAM, SYNTHWAVE NIGHT, DESI FUSION ya AUTO MIX (terminal ke andar live original banta hai, koi gaana/sample nahi), volume 10–20% — aur jab AI naya trade lega, ek tone bhi bajega. Neeche MUSIC BOX se apna pasandeeda track choose kar lo, Sir.</span>
            </p>
            {lastAlert && (
              <button type="button" onClick={() => reopenAlert(lastAlert)}
                aria-label={`Last alert ${lastAlert.symbol} phir kholo, baar-baar click kar sakte ho`}
                className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-amber-400/60 bg-amber-400/15 px-4 py-2 text-xs font-extrabold tracking-wide text-amber-100 transition hover:bg-amber-400/25">
                <BellRing size={14} /> ↻ LAST ALERT PHIR KHOLO: {lastAlert.name} ({lastAlert.symbol})
              </button>
            )}
            {notifFeed.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-amber-400/35 bg-[#0e1219]/40 p-4 text-sm font-semibold text-[var(--dim)]">
                Abhi koi notification nahi, Sir — feed live hai. Naya meme coin post ya AI trade aate hi yahan dikhega.
                Neeche NEW MEME COIN POSTS section mein abhi ke sabse naye coin research ke saath hain.
              </p>
            ) : (
              <ul className="thin-scroll mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                {notifFeed.map((n) => (
                  <li key={n.id} className="log-in">
                    {/* RE-CLICKABLE: poora alert ek button hai — kitni bhi
                        baar click karo, har baar wahi alert phir khulta hai. */}
                    <button type="button" onClick={() => reopenNotif(n)}
                      aria-label={`${n.title} alert phir kholo — baar-baar click kar sakte ho${(n.clicks ?? 0) > 0 ? `, ab tak ${n.clicks} baar khola` : ""}`}
                      className={`block w-full cursor-pointer rounded-2xl border p-3 text-left transition hover:brightness-125 active:scale-[0.995] ${
                        n.kind === "newcoin" ? "border-amber-400/45 bg-amber-400/[0.06] hover:border-amber-300/80"
                        : n.kind === "buy" || n.kind === "target" ? "border-emerald-400/40 bg-emerald-400/[0.05] hover:border-emerald-300/80"
                        : "border-rose-400/35 bg-rose-400/[0.04] hover:border-rose-300/70"}`}>
                      <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-extrabold">
                        {n.kind === "newcoin" ? <Rocket size={15} className="text-amber-300" />
                          : n.kind === "buy" ? <Zap size={15} className="text-emerald-300" />
                          : n.kind === "target" ? <Target size={15} className="text-blue-300" />
                          : <ShieldAlert size={15} className="text-rose-300" />}
                        {n.title}
                        <span className="font-mono2 ml-auto text-[11px] font-semibold text-[var(--dim)]">
                          {new Date(n.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--dim)]">{n.detail}</span>
                      <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/10 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.14em] text-amber-200">
                        <BellRing size={11} />
                        ↻ CLICK KARO — {n.alertCoin ? "ALERT CARD PHIR KHULEGA" : "CHART PHIR KHULEGA"} · BAAR-BAAR CLICK KAR SAKTE HO
                        {(n.clicks ?? 0) > 0 ? ` · ${n.clicks} BAAR KHOLA ✓` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Bada notification toast — normal page aur STREAM dono par upar.
            Stream-safe: stream mode mein CA nahi dikhta. */}
        {alertToast && (
          <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[90] flex justify-center px-3">
            <div className="pointer-events-auto w-full max-w-[600px]">
              <MemeAlertCard
                key={`${tokenKey(alertToast)}-${alertPinned ? "reopened" : "fresh"}`}
                t={alertToast}
                big
                isNew={!alertPinned}
                reopened={alertPinned}
                streamSafe={streamMode}
                onClose={dismissAlertToast}
                onChart={(t) => {
                  dismissAlertToast();
                  if (streamMode) { pick(t); setAutoSpotlight(false); }
                  else showChartRight(t);
                }}
              />
              {queueCount > 0 && (
                <p className="mt-2 text-center text-xs font-extrabold tracking-[0.14em] text-amber-200">
                  +{queueCount} AUR NAYA MEME COIN QUEUE MEIN — YE BAND KARTE HI AAYEGA
                </p>
              )}
            </div>
          </div>
        )}

        {/* RE-CLICKABLE chip: alert band/auto-dismiss ho gaya, phir bhi
            yahan se baar-baar phir khulta hai. X se chip chhup sakta hai —
            bell history se tab bhi alert phir khulega. */}
        {!streamMode && !alertToast && lastAlert && reopenChipHiddenKey !== tokenKey(lastAlert) && (
          <div className="fixed bottom-safe-offset-4 left-3 z-[85] flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5">
            <button type="button" onClick={() => reopenAlert(lastAlert)}
              aria-label={`Last alert ${lastAlert.name} ${lastAlert.symbol} phir kholo — baar-baar click kar sakte ho`}
              className="event-in inline-flex min-w-0 items-center gap-2 rounded-full border border-amber-400/70 bg-[#11161f]/95 px-4 py-2.5 text-xs font-extrabold tracking-wide text-amber-100 shadow-[0_16px_44px_rgba(0,0,0,0.35),0_0_28px_rgba(240,185,11,0.25)] backdrop-blur transition hover:bg-amber-400/20">
              <BellRing size={15} className="shrink-0 text-amber-300" />
              <span className="whitespace-nowrap">↻ LAST ALERT PHIR KHOLO: {lastAlert.symbol}</span>
            </button>
            <button type="button" onClick={() => setReopenChipHiddenKey(tokenKey(lastAlert))}
              aria-label="Last alert phir kholo chip chhupao — bell history se alert tab bhi phir khulega"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border hairline bg-[#11161f]/95 text-[var(--dim)] backdrop-blur transition hover:text-[#eaecef]">
              <X size={15} />
            </button>
          </div>
        )}

        {/* 1 BOX — balance + live traded coin ek jagah, page ke upar */}
        <OneBox
          ownerView={ownerView}
          equity={equity}
          pnl={dayPnl}
          balance={balance}
          invested={investedTotal}
          positionsValue={positionsValue}
          targetPct={targetPct}
          daily={daily}
          walletLabel={wallet
            ? `WALLET ${wallet.network.toUpperCase()}${wallet.balance !== null ? ` · ${wallet.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${wallet.nativeSymbol}` : ""}${walletUsd !== null ? ` ≈ $${walletUsd.toFixed(2)}` : ""}`
            : "WALLET CONNECT NAHI — $20 CHALLENGE LIVE HAI"}
          recordLabel={`RECORD: ${closedStats.buys} BUY · ${closedStats.sells} SELL${closedStats.sells > 0 ? ` · ${closedStats.wins} WIN / ${closedStats.losses} LOSS · CLOSED P&L ${closedStats.realized >= 0 ? "+" : "−"}$${Math.abs(closedStats.realized).toFixed(2)}` : ""} · MOOD ${moodLabel} ${moodPct}%`}
          sizingLabel={sizeMode === "auto"
            ? `NEXT TRADE SIZE: BALANCE $${sizingEquity.toFixed(2)} KA ${balancePct}% = $${challengeBudget.toFixed(2)} ($${(challengeBudget / coinCount).toFixed(2)}/COIN)${challengeBudget < challengeBudgetRaw ? ` · CASH CAP (SIZE $${challengeBudgetRaw.toFixed(2)})` : ""} — BALANCE BADHEGA, TRADE AMOUNT BHI BADHEGA`
            : `NEXT TRADE SIZE: FIXED $${aiAmount} ($${perCoinBudget.toFixed(2)}/COIN)`}
          items={oneBoxItems}
          nextPicks={nextWaitingPicks}
          status={streamStatus}
          chartKey={selected ? tokenKey(selected) : ""}
          closing={sell.isPending}
          onPickCoin={(t) => showChartRight(t)}
          onExitRotate={exitAndRotate}
        />

        {/* LIVE ACTION BOX — TP/SL race, agla AI move, trending coin list %, mood */}
        <div className="mt-4">
          <LiveActionBox
            items={oneBoxItems}
            tokens={universeTokens}
            trending={trendingBoxCoins}
            heldKeys={heldAddrs}
            moodPct={moodPct}
            moodLabel={moodLabel}
            wins={closedStats.wins}
            losses={closedStats.losses}
            sells={closedStats.sells}
            realized={closedStats.realized}
            livePnl={livePnlTotal}
            nextChartName={autoNextToken ? `${autoNextToken.name} (${autoNextToken.symbol})` : null}
            nextChartSecs={autoSecsLeft}
            autoOn={autoSpotlight}
            nextPickNames={nextWaitingPicks.map(({ t }) => `${t.name} (${t.symbol})`)}
            dailyHook={`AAJ $${dailyStart.toFixed(2)} SE $${dailyTarget} HOGA? YES YA NO COMMENT KARO`}
            chartKey={selected ? tokenKey(selected) : ""}
            onPickCoin={(t) => showChartRight(t)}
          />
        </div>

        {/* MUSIC BOX — interesting copyright-free tracks, tap = wahi bajega */}
        <MusicBox
          on={musicOn}
          mode={musicMode}
          nowPlayingId={nowPlayingId}
          onSelectMode={selectMusicMode}
        />

        {/* AI $20 real challenge — research + live trade at real prices */}
        <section className="panel panel-gold panel-violet hero-bg scan-sweep rise rise-1 relative mt-4 overflow-hidden p-4 sm:p-6" aria-label="AI 20 dollar real live trade">
          <div className="grid-pan pointer-events-none absolute inset-x-0 top-0 h-56" aria-hidden="true" />
          <div className="float-orb pointer-events-none absolute -left-16 top-10 h-40 w-40 rounded-full bg-amber-500/[0.14] blur-3xl" aria-hidden="true" />
          <div className="float-orb-2 pointer-events-none absolute bottom-0 right-1/4 h-36 w-36 rounded-full bg-blue-400/[0.12] blur-3xl" aria-hidden="true" />
                    <div className="relative">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="icon-medal ring-orbit mx-1.5 flex h-10 w-10 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                <Bot size={19} />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold leading-tight sm:text-xl">
                  AI REAL TRADE <span className="font-serif-accent gold-text">meme · crypto · forex · commodity</span>
                </h2>
                <p className="text-[11px] font-semibold tracking-[0.16em] text-[var(--dim)]">
                  AI RESEARCH → TRADE → LIVE P&amp;L · $20 CHALLENGE YA WALLET BALANCE SE
                </p>
              </div>
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-emerald-300">
                <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <Equalizer className="text-emerald-300" />
                {positions.length > 0 ? `LIVE TRADE ON · ${positions.length} OPEN` : challengeStarted ? "CHALLENGE CHAL RAHA HAI" : "READY TO START"}
              </span>
            </div>

            {tradeEvent && (
              <TradeEventBanner key={tradeEvent.id} event={tradeEvent} onClose={() => setTradeEvent(null)} onOpen={tradeEvent.coin || tradeEvent.address ? () => reopenTradeEvent(tradeEvent) : undefined} />
            )}

            <div className="mt-4 rounded-2xl border hairline bg-black/20 p-3.5 sm:p-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(240px,360px)] lg:items-center lg:gap-x-8">
              <p className="text-[11px] font-extrabold tracking-[0.14em] text-[var(--dim)] lg:col-start-1 lg:row-start-1">
                AI KYA TRADE KARE? — MEME COIN, CRYPTO COIN, FOREX PAIR YA COMMODITY
              </p>
              <div className="mt-2 lg:col-start-1 lg:row-start-2">
                <ClassChips universe={universe} onChange={handleUniverse} labelPrefix="AI" />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:border-l lg:pl-6 hairline">
                {universe === "all"
                  ? `ALL ASSETS: AI ${universeTokens.length} live assets (meme + crypto + forex + commodity) scan karke sabse best picks lega, Sir.`
                  : universe === "meme"
                    ? `MEME COIN: DexScreener live trending meme coins, CA verify ke saath — sabse zyada risk, sabse tez move.`
                    : universe === "crypto"
                      ? `CRYPTO COIN: BTC, ETH, SOL jaise ${cryptoTokens.length} bade coins Kraken live price par.`
                      : universe === "forex"
                        ? `FOREX PAIR: EUR/USD, GBP/USD, USD/JPY, USD/INR jaise ${forexTokens.length} pairs Yahoo Finance live price par. Real order forex broker se hota hai.`
                        : `COMMODITY: Gold, Silver, Crude Oil, Natural Gas, Copper jaise ${commodityTokens.length} items Yahoo Finance live price par. Real order broker/CFD se hota hai.`}
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
              {/* $20 account + start controls */}
              <div className="rounded-2xl border hairline bg-black/20 p-3.5 sm:p-4 lg:col-span-4">
                <p className="text-[11px] font-bold tracking-[0.22em] text-[var(--dim)]">
                  REAL-TIME EQUITY (START $20)
                </p>
                <p className="font-display gold-text mt-1 text-[40px] font-extrabold leading-none tabular-nums">
                  {ownerView ? <TweenMoney value={equity} /> : "Owner only"}
                </p>
                {ownerView && (
                  <>
                    <p className={`font-mono2 mt-2 text-sm font-semibold ${pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      <span className={pnl >= 0 ? "arrow-bounce" : "arrow-bounce-down"} aria-hidden="true">{pnl >= 0 ? "▲" : "▼"}</span>{" "}
                      <TweenMoney value={pnl} signed /> (<TweenPct value={(pnl / 20) * 100} />) · Cash ${balance.toFixed(2)}
                    </p>
                    <div className="mt-3" aria-label={`Aaj ke target ${dailyTarget} dollar tak progress: ${targetPct.toFixed(0)} percent`}>
                      <div className="flex justify-between text-[10px] font-bold tracking-[0.16em] text-[var(--dim)]">
                        <span>12AM ${dailyStart.toFixed(2)}</span><span>AAJ KA TARGET ${dailyTarget} 🔓</span>
                      </div>
                      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/5">
                        <div className="shimmer-sweep h-full rounded-full bg-[#0ecb81] transition-all duration-1000" style={{ width: `${targetPct}%` }} />
                      </div>
                    </div>
                  </>
                )}

                <p className="mt-4 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">AI AUTO SELECT — EK SAATH KITNE ASSET? <span className="text-emerald-300">({coinCount} ON ✓)</span></p>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="group" aria-label="How many assets AI trades at one time">
                  {[2, 3, 4].map((v) => (
                    <button key={v} type="button" onClick={() => setCoinCount(v)} aria-pressed={coinCount === v}
                      aria-label={`AI trades ${v} assets at one time`}
                      className={`font-mono2 rounded-lg py-2 text-sm font-bold transition ${
                        coinCount === v ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                      {v} ASSET{coinCount === v ? " ON ✓" : ""}
                    </button>
                  ))}
                </div>

                <p className="mt-4 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">AI TRADE KIS BALANCE SE?</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="AI trade budget source choose karo">
                  <button type="button" onClick={() => setBudgetMode("challenge")} aria-pressed={budgetMode === "challenge"}
                    aria-label="AI trade 20 dollar challenge balance se"
                    className={`rounded-lg px-2 py-2.5 text-xs font-extrabold tracking-wide transition ${
                      budgetMode === "challenge" ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                    $20 CHALLENGE
                  </button>
                  <button type="button" onClick={() => setBudgetMode("wallet")} aria-pressed={budgetMode === "wallet"}
                    aria-label="AI trade real wallet balance se"
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2.5 text-xs font-extrabold tracking-wide transition ${
                      budgetMode === "wallet" ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.17)]" : "border border-emerald-400/40 text-emerald-200 hover:bg-emerald-400/10"}`}>
                    <Wallet size={13} /> WALLET BALANCE
                  </button>
                </div>

                {budgetMode === "challenge" ? (
                  <>
                    <p className="mt-4 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">TRADE AMOUNT KAISE BANE?</p>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="Trade amount balance ke hisaab se ya fixed">
                      <button type="button" onClick={() => changeSizeMode("auto")} aria-pressed={sizeMode === "auto"}
                        aria-label="Trade amount balance ke hisaab se auto badhega"
                        className={`rounded-lg px-2 py-2.5 text-xs font-extrabold tracking-wide transition ${
                          sizeMode === "auto" ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.2)]" : "border border-emerald-400/40 text-emerald-200 hover:bg-emerald-400/10"}`}>
                        📈 BALANCE KE HISAAB SE
                        <span className="block text-[10px] font-bold opacity-80">BALANCE BADHA = AMOUNT BADHA</span>
                      </button>
                      <button type="button" onClick={() => changeSizeMode("fixed")} aria-pressed={sizeMode === "fixed"}
                        aria-label="Trade amount fixed dollars"
                        className={`rounded-lg px-2 py-2.5 text-xs font-extrabold tracking-wide transition ${
                          sizeMode === "fixed" ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                        FIXED $
                        <span className="block text-[10px] font-bold opacity-80">HAR TRADE EK JITNA</span>
                      </button>
                    </div>
                    {sizeMode === "auto" ? (
                      <>
                        <p className="mt-3 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">
                          BALANCE KA KITNA % TRADE MEIN? (ABHI BALANCE ${sizingEquity.toFixed(2)}{ownerView ? "" : " FRESH START"})
                        </p>
                        <div className="mt-1.5 grid grid-cols-4 gap-1.5" role="group" aria-label="Balance ka kitna percent AI trade mein lagega">
                          {[25, 50, 75, 100].map((v) => (
                            <button key={v} type="button" onClick={() => changeBalancePct(v)} aria-pressed={balancePct === v}
                              aria-label={`Trade amount balance ka ${v} percent, abhi ${((sizingEquity * v) / 100).toFixed(2)} dollars`}
                              className={`font-mono2 rounded-lg px-1 py-2 text-sm font-bold transition ${
                                balancePct === v ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_18px_rgba(14,203,129,0.2)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                              {v}%
                              <span className="block text-[10px] font-semibold opacity-80">${((sizingEquity * v) / 100).toFixed(2)}</span>
                            </button>
                          ))}
                        </div>
                        <div className="font-mono2 mt-2 grid grid-cols-4 gap-1.5 text-center" aria-label="Balance badhne par trade amount kitna hoga">
                          {[20, 30, 40, 100].map((b) => (
                            <div key={b} className={`rounded-lg border px-1 py-1.5 ${sizingEquity >= b ? "border-emerald-400/60 bg-emerald-400/[0.1]" : "hairline bg-black/20"}`}>
                              <p className="text-[9px] font-extrabold tracking-[0.1em] text-[var(--dim)]">BALANCE ${b}</p>
                              <p className="text-xs font-extrabold text-emerald-300">→ ${((b * balancePct) / 100).toFixed(0)} TRADE</p>
                            </div>
                          ))}
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                          Balance badhega to har naya trade khud bade amount ka hoga, balance ghatega to amount khud
                          chhota ho jayega — profit compound hoga, loss mein risk kam hoga. Cash se zyada kabhi nahi lagega.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-3 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">TOTAL AI BUDGET ($) — SAB PICKS MEIN BATEGA</p>
                        <div className="mt-1.5 grid grid-cols-4 gap-1.5" role="group" aria-label="AI trade size in dollars">
                          {[5, 10, 15, 20].map((v) => (
                            <button key={v} type="button" onClick={() => setAiAmount(v)} aria-pressed={aiAmount === v}
                              aria-label={`AI trade size ${v} dollars`}
                              className={`font-mono2 rounded-lg py-2 text-sm font-bold transition ${
                                aiAmount === v ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                              ${v}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p className="mt-4 text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">
                      WALLET BALANCE KA KITNA %? {walletUsd !== null ? `(BALANCE ≈ $${walletUsd.toFixed(2)})` : ""}
                    </p>
                    {wallet?.connected && walletUsd !== null ? (
                      <div className="mt-1.5 grid grid-cols-5 gap-1.5" role="group" aria-label="Wallet balance percent AI trade ke liye">
                        {[5, 10, 25, 50, 100].map((v) => (
                          <button key={v} type="button" onClick={() => setWalletPct(v)} aria-pressed={walletPct === v}
                            aria-label={`AI trade wallet balance ka ${v} percent`}
                            className={`font-mono2 rounded-lg px-1 py-2 text-xs font-bold transition ${
                              walletPct === v ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_16px_rgba(14,203,129,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                            {v}%
                            <span className="block text-[10px] font-semibold opacity-80">${((walletUsd * v) / 100).toFixed(0)}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button type="button"
                        onClick={() => document.getElementById("wallet-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                        aria-label="Pehle real wallet connect karo"
                        className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-4 py-3 text-xs font-extrabold tracking-wide text-emerald-200 transition hover:bg-emerald-400/20">
                        <Wallet size={15} /> PEHLE WALLET CONNECT KARO — PHANTOM / METAMASK
                      </button>
                    )}
                  </>
                )}
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                  {budgetMode === "wallet"
                    ? <>Wallet balance ka {walletPct}% = <span className="font-mono2 font-bold text-emerald-300">${walletBudgetUsd.toFixed(2)}</span> budget {coinCount} picks mein batega</>
                    : sizeMode === "auto"
                      ? <>Balance <span className="font-mono2 font-bold text-[#fcd535]">${sizingEquity.toFixed(2)}</span> ka {balancePct}% = <span className="font-mono2 font-bold text-emerald-300">${challengeBudgetRaw.toFixed(2)}</span> budget {coinCount} picks mein batega{challengeBudget < challengeBudgetRaw ? <> (cash ${balance.toFixed(2)} hai, isliye abhi <span className="font-mono2 font-bold text-[#fcd535]">${challengeBudget.toFixed(2)}</span> lagega)</> : null}</>
                      : <>Fixed ${aiAmount} budget {coinCount} picks mein batega</>}
                  {perCoin > 0 ? <> — abhi <span className="font-mono2 font-bold text-[#fcd535]">${perCoin.toFixed(2)} per pick</span> ({aiPicks.map((t) => t.symbol).join(" + ")})</> : null}.
                  Har class ka apna plan: meme SL −12%/TP +30% · crypto −7%/+15% · commodity −4%/+8% · forex −1.2%/+2.5%.
                  {budgetMode === "wallet" ? " Final trade wallet mein tum sign karoge." : " Auto-exit live."}
                </p>

                <button type="button" onClick={() => setAutoMode((v) => !v)} aria-pressed={autoMode}
                  aria-label={autoMode ? "Turn automatic AI trading off" : "Turn automatic AI trading on"}
                  className={`mt-3 flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold tracking-wide transition ${
                    autoMode ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-200" : "hairline text-[var(--dim)]"}`}>
                  <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${autoMode ? "blink bg-emerald-400" : "bg-white/25"}`} />
                  AUTO MODE {autoMode ? "ON" : "OFF"} — $20 challenge mein slot khaali hote hi AI khud naya asset chun ke trade lega
                </button>

                {researchStep >= 0 ? (
                  <div className="event-in mt-4 rounded-2xl border border-[#f0b90b]/50 bg-[#0e1219]/40 p-3.5 shadow-[0_0_36px_rgba(240,185,11,0.16)]" role="status" aria-label="AI research in progress">
                    <div className="flex items-center gap-3">
                      <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#f0b90b]/50 bg-[#0e1219]/50" aria-hidden="true">
                        <span className="radar-sweep absolute inset-0 rounded-full" />
                        <span className="absolute h-7 w-7 rounded-full border border-[#f0b90b]/35" />
                        <span className="pulse-dot" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.16em] text-[#5b8def]">
                          <RefreshCw size={14} className="animate-spin" /> AI RESEARCH CHAL RAHA HAI…
                        </p>
                        <p className="font-mono2 mt-0.5 text-[11px] text-[var(--dim)]">
                          {Math.min(researchStep + 1, RESEARCH_STEPS.length)}/{RESEARCH_STEPS.length} · {universeTokens.length} live assets scan ho rahe hain
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
                      <div className="shimmer-sweep h-full rounded-full bg-[#0ecb81] transition-all duration-700"
                        style={{ width: `${(Math.min(researchStep + 1, RESEARCH_STEPS.length) / RESEARCH_STEPS.length) * 100}%` }} />
                    </div>
                    <ul className="mt-2.5 space-y-1.5 text-[13px]">
                      {RESEARCH_STEPS.map((step, i) => (
                        <li key={step} className={`${i <= researchStep ? "step-pop" : ""} ${i < researchStep ? "text-emerald-300" : i === researchStep ? "font-semibold text-[#eaecef]" : "text-[var(--dim)]"}`}>
                          {i < researchStep ? "✓ " : i === researchStep ? "▶ " : "· "}{step}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : confirmAiStart ? (
                  <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-400/[0.06] p-3.5">
                    <p className="text-sm font-semibold leading-relaxed">
                      Fresh $20 se start hoga, Sir — purana trade record clear ho jayega.
                      AI research karke top {coinCount} asset auto-choose karega ({universe === "all" ? "meme + crypto + forex + commodity" : CLASS_LABEL[universe]}) aur ${freshBudget.toFixed(2)} budget ({sizeMode === "auto" ? `fresh $20 balance ka ${balancePct}% — aage balance badhne par trade amount bhi khud badhega` : "fixed"}) sab mein baant ke real price par ek saath trade lega. Confirm?
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => beginResearch(true)}
                        className="btn-gold font-display flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold">
                        <Play size={15} /> YES, START $20
                      </button>
                      <button type="button" onClick={() => setConfirmAiStart(false)}
                        className="rounded-xl border hairline px-4 py-3 text-sm font-bold">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button"
                      disabled={aiPicks.length < 2 || startAi.isPending || (budgetMode === "challenge"
                        ? !ownerView || (challengeStarted && challengeBudget < 2)
                        : !wallet?.connected || walletBudgetUsd < 1)}
                      onClick={() => (budgetMode === "wallet" || challengeStarted ? beginResearch(false) : setConfirmAiStart(true))}
                      aria-label={budgetMode === "wallet"
                        ? `AI research karke wallet balance se ${aiPicks.length} picks ready karo`
                        : challengeStarted ? `AI research and take next real trade of ${challengeBudget.toFixed(2)} dollars, ${sizingLabel.toLowerCase()}` : `Start 20 dollar real AI trade of ${freshBudget.toFixed(2)} dollars`}
                      className="btn-gold btn-pulse font-display mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-base font-extrabold tracking-wide disabled:opacity-40">
                      <Play size={18} />
                      {market.isPending && universeTokens.length === 0
                        ? "AI RESEARCH LOAD HO RAHA HAI…"
                        : aiPicks.length < 2
                          ? "ABHI 2 SAFE PICK NAHI — WAIT KARO"
                          : budgetMode === "wallet"
                            ? wallet?.connected
                              ? `AI PICKS READY KARO ${aiPicks.length} · $${walletBudgetUsd.toFixed(2)}`
                              : "WALLET CONNECT KARO PHIR AI TRADE"
                            : challengeStarted
                              ? `AI AUTO TRADE ${aiPicks.length} ASSET · $${challengeBudget.toFixed(2)}`
                              : `START $20 · AI AUTO ${aiPicks.length} ASSET · $${freshBudget.toFixed(2)}`}
                    </button>
                    {budgetMode === "challenge" && challengeStarted && ownerView && (
                      <button type="button" onClick={() => setConfirmAiStart(true)} disabled={startAi.isPending}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[var(--dim)] transition hover:text-[#5b8def] disabled:opacity-50">
                        <RotateCcw size={13} /> RESTART $20 CHALLENGE (FRESH)
                      </button>
                    )}
                    {!ownerView && (
                      <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                        Guest view hai, Sir — AI research ranking dikh rahi hai, $20 live trade sirf owner start kar sakta hai.
                      </p>
                    )}
                    {budgetMode === "challenge" && ownerView && challengeStarted && challengeBudget < 2 && (
                      <p className="mt-2 text-xs font-semibold text-rose-300">
                        Cash ${balance.toFixed(2)} hi bacha hai — position sell hote hi balance ke hisaab se naya trade lagega.
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* AI research ranking */}
              <div className="rounded-2xl border hairline bg-black/20 p-3.5 sm:p-4 lg:col-span-4">
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.2em] text-[#f0b90b]">
                  <BrainCircuit size={14} /> AI RESEARCH — TOP LIVE CANDIDATES · AUTO PICK {coinCount}
                </p>
                {universeTokens.length === 0 && (market.isPending || cryptoMarket.isPending) ? (
                  <div className="mt-3 space-y-2" aria-label="AI research loading">
                    {[0, 1, 2].map((i) => <div key={i} className="skeleton h-[74px] rounded-2xl" />)}
                  </div>
                ) : aiCandidates.length === 0 ? (
                  <p className="mt-3 rounded-2xl border hairline bg-[#0e1219]/30 p-4 text-sm leading-relaxed text-[var(--dim)]">
                    Abhi koi asset AI filter pass nahi kar raha, Sir — liquidity ya risk theek nahi.
                    AI zabardasti trade nahi lega. Class badlo ya thodi der mein refresh karo.
                  </p>
                ) : (
                  <ol className="mt-3 space-y-2">
                    {aiCandidates.map((t, i) => {
                      const v = verdict(t);
                      const pickIdx = aiPicks.findIndex((x) => tokenKey(x) === tokenKey(t)); const isPick = pickIdx >= 0;
                      return (
                        <li key={`${t.chain}-${t.address}`}
                          style={{ ...(researchStep >= 0 ? { animationDelay: `${i * 0.32}s` } : {}), borderLeft: `3px solid ${hueOf(t)}` }}
                          className={`lift-hover rounded-2xl border p-3 ${researchStep >= 0 ? "scan-card" : ""} ${isPick ? "border-amber-400/60 bg-amber-400/[0.06] shadow-[0_0_28px_rgba(240,185,11,0.2)]" : "hairline bg-[#11161f]/60"}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono2 text-xs font-bold text-[#5b8def]">#{i + 1}</span>
                            <button type="button" onClick={() => showChartRight(t)}
                              aria-label={`Inspect AI candidate ${t.name} ${t.symbol} and see chart in right side panel`}
                              className="min-w-[150px] flex-1 break-words text-left font-bold leading-tight">
                              {t.name} <span className="text-xs font-semibold text-[var(--dim)]">({t.symbol}) · {assetClassOf(t) === "meme" ? chainLabel(t.chain) : CLASS_LABEL[assetClassOf(t)]}</span>
                            </button>
                            {isPick && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#f0b90b] px-2 py-0.5 text-[10px] font-extrabold tracking-[0.1em] text-[#1a1405] shadow-[0_0_16px_rgba(240,185,11,0.19)]">
                                <Target size={11} /> AI PICK #{pickIdx + 1} · ${perCoin.toFixed(2)}
                              </span>
                            )}
                            <span className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-bold tracking-[0.12em] ${verdictStyle[v]}`}>{v}</span>
                          </div>
                          <p className="font-mono2 mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                            Score <span className="font-bold text-[#fcd535]">{aiScore(t)}</span> · Momentum {momentum(t)} · Risk {riskScore(t)} ·{" "}
                            {assetClassOf(t) === "meme"
                              ? <>Liq ${fmtK(t.liquidityUsd)} · 1h {t.buysH1}B/{t.sellsH1}S · {fmtPct(t.changeH1, true)} 1h</>
                              : <>{fmtTokPrice(t)} · {fmtPct(t.changeH24, true)} 24h · {fmtPct(t.changeH1, true)} 1h · {t.dex}</>}
                          </p>
                          <div className="mt-2 space-y-1.5" aria-hidden="true">
                            <div className="h-1.5 rounded-full bg-white/5">
                              <div className="score-fill h-full rounded-full bg-[#f0b90b]"
                                style={{ width: `${aiScore(t)}%` }} />
                            </div>
                            <div className="h-1.5 rounded-full bg-white/5">
                              <div className="score-fill h-full rounded-full bg-[#0ecb81]"
                                style={{ width: `${momentum(t)}%` }} />
                            </div>
                          </div>
                          <div className="mt-2"><VerifyBadge v={verifyOf(t)} /></div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {assetClassOf(t) === "meme"
                              ? <CopyCa address={t.address} symbol={t.symbol} />
                              : (
                                <span className="rounded-md border border-blue-400/40 bg-blue-400/10 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.1em] text-blue-200">
                                  {CLASS_LABEL[assetClassOf(t)]}
                                </span>
                              )}
                            <ChartButton symbol={t.symbol} compact onClick={() => showChartRight(t)} />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--dim)]">
                  Har candidate pehle POST VERIFY hota hai — real post / verified source par hi AI trade
                  lega, FAKE RISK wala block. Ranking live metrics se: meme (DexScreener), crypto (Kraken),
                  forex + commodity (Yahoo Finance). Trade time limit se zyada chale to AI exit + naya verified trade.
                </p>
              </div>

              {/* Live open trade */}
              <div className="rounded-2xl border hairline bg-black/20 p-3.5 sm:p-4 lg:col-span-4">
                <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.2em] text-emerald-300">
                  <span className="pulse-dot" aria-hidden="true" />
                  AI NE BUY KIYE — ALL LIVE TRADE COIN ({positions.length}) · HAR 5s TICK
                  {prices.isFetching && <RefreshCw size={12} className="animate-spin text-emerald-300" aria-label="Price update ho raha hai" />}
                </p>
                {positions.length > 0 && (
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
                    <div key={prices.data?.fetchedAt ?? "start"} className="tick-bar h-full rounded-full bg-[#0ecb81]" />
                  </div>
                )}
                {positions.length === 0 ? (
                  <div className="mt-3">
                    <p className="text-sm font-semibold">
                      {ownerView ? "Abhi koi live trade nahi, Sir — NEXT VERIFIED QUEUE ready hai:" : "Live trade sirf owner ko dikhta hai — NEXT VERIFIED QUEUE:"}
                    </p>
                    {nextWaitingPicks.length > 0 ? (
                      <ul className="mt-2.5 space-y-2" aria-label="Next verified trade queue">
                        {nextWaitingPicks.map(({ t, verify }, i) => {
                          const plan = planFor(t.chain);
                          return (
                            <li key={`queue-${tokenKey(t)}`} className="rounded-2xl border border-amber-400/35 bg-amber-400/[0.04] p-3"
                              style={{ borderLeft: `3px solid ${hueOf(t)}` }}>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono2 text-xs font-extrabold text-[#5b8def]">#{i + 1}</span>
                                <button type="button" onClick={() => showChartRight(t)}
                                  aria-label={`Next queue coin ${t.name} ${t.symbol} ka chart dekho`}
                                  className="min-w-[130px] flex-1 break-words text-left font-bold leading-tight">
                                  {t.name} <span className="text-xs font-semibold text-[var(--dim)]">({t.symbol})</span>
                                </button>
                                <span className={`font-mono2 text-sm font-extrabold ${t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                  {fmtPct(t.changeH24, true)}
                                </span>
                              </div>
                              <div className="mt-1.5"><VerifyBadge v={verify} /></div>
                              <p className="font-mono2 mt-1.5 text-[11px] font-semibold leading-relaxed text-[var(--dim)]">
                                {fmtTokPrice(t)} · AI {aiScore(t)}/100 · PLAN SL −{plan.stop}% / TP +{plan.target}% · TIME LIMIT {plan.maxHoldMins} MIN
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="mt-2 rounded-2xl border border-dashed border-[#f0b90b]/35 bg-[#0e1219]/30 p-4 text-sm leading-relaxed text-[var(--dim)]">
                        AI research + post verify chal raha hai — koi coin abhi REAL verify pass nahi hua,
                        isliye AI trade nahi lega. FAKE/RISKY par paisa nahi lagega, Sir.
                      </p>
                    )}
                    <p className="mt-2.5 text-xs leading-relaxed text-[var(--dim)]">
                      START dabate hi AI sirf verified queue se {coinCount} asset lega — entry, live price,
                      P&amp;L, SL/TP aur trade-time yahin + upar 1 BOX mein live dikhega. Time limit poori
                      hui to AI exit karke naya verified trade lega.
                    </p>
                  </div>
                ) : !ownerView ? (
                  <p className="mt-3 rounded-2xl border hairline bg-[#0e1219]/30 p-4 text-sm leading-relaxed text-[var(--dim)]">
                    Live trade sirf owner ko dikhta hai, Sir.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {positions.map((pos) => {
                      const buyTrade = (state.data?.trades ?? []).find(
                        (t) => t.side === "BUY" && keyOf(t.chain, t.address) === keyOf(pos.chain, pos.address));
                      return (
                        <LivePositionCard
                          key={`${pos.chain}-${pos.address}-${pos.symbol}`}
                          pos={pos}
                          livePrice={priceOfPos(pos.chain, pos.address, pos.avgPrice)}
                          hasLive={!!pos.address && priceMap.has(keyOf(pos.chain, pos.address))}
                          history={priceHistory[keyOf(pos.chain, pos.address)] ?? []}
                          buyTime={buyTrade ? new Date(buyTrade.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined}
                          closing={sell.isPending}
                          onChart={() => void openChartByAddress(pos.address, pos.symbol, pos.chain)}
                          onClose={() => sell.mutate({ address: pos.address, chain: pos.chain, symbol: pos.symbol, avgPrice: pos.avgPrice })}
                        />
                      );
                    })}
                  </ul>
                )}
                <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--dim)]">
                  Target, stop-loss ya time limit hit hote hi AI khud real price par exit karke log mein
                  reason likhega aur naya verified trade lega. Profit ki guarantee nahi hai, Sir.
                </p>
              </div>
            </div>

            {walletPicks.length > 0 && (
              <div className="event-in mt-4 rounded-2xl border border-emerald-400/50 bg-emerald-400/[0.06] p-4 shadow-[0_0_36px_rgba(14,203,129,0.16)]" role="status" aria-label="AI wallet trade picks ready">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="flex items-center gap-2 text-sm font-extrabold tracking-[0.1em] text-emerald-200">
                    <Wallet size={17} /> AI PICKS READY — HAR TRADE WALLET/EXCHANGE PAR SIGN KARKE (MANUAL APPROVAL)
                  </p>
                  <button type="button" onClick={() => setWalletPicks([])} aria-label="Wallet picks band karo"
                    className="ml-auto flex h-7 w-7 items-center justify-center rounded-full text-emerald-200 transition hover:bg-emerald-400/15">
                    <X size={15} />
                  </button>
                </div>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {walletPicks.map(({ token: t, amountUsd }) => {
                    const link = tradeLinks(t, { amountUsd, ethPrice, walletKind: wallet?.kind ?? null })[0];
                    const plan = planFor(t.chain);
                    return (
                      <li key={`${t.chain}-${t.address}`} className="rounded-2xl border border-emerald-400/30 bg-[#0e1219]/40 p-3"
                        style={{ borderLeft: `3px solid ${hueOf(t)}` }}>
                        <div className="flex items-center gap-2">
                          <span className="font-display font-extrabold text-[#fcd535]">{t.symbol}</span>
                          <span className="rounded-full border border-blue-400/40 bg-blue-400/10 px-2 py-px text-[9px] font-bold tracking-[0.12em] text-blue-200">
                            {CLASS_LABEL[assetClassOf(t)]}
                          </span>
                          <span className="font-mono2 ml-auto text-sm font-extrabold text-emerald-300">${amountUsd.toFixed(2)}</span>
                        </div>
                        <p className="font-mono2 mt-1 text-[11px] leading-relaxed text-[var(--dim)]">
                          {fmtTokPrice(t)} live · Score {aiScore(t)} · Risk {riskScore(t)} · Plan SL −{plan.stop}% / TP +{plan.target}%
                          {assetClassOf(t) === "meme" ? <> · CA {shortAddr(t.address)}</> : <> · {t.dex}</>}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {link && (
                            <a href={link.href} target="_blank" rel="noopener noreferrer"
                              aria-label={`Wallet se ${t.symbol} trade karo ${amountUsd.toFixed(2)} dollars (opens in new tab)`}
                              className="btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold tracking-wide">
                              <Wallet size={14} /> WALLET SE TRADE · ${amountUsd.toFixed(2)}
                            </a>
                          )}
                          <ChartButton symbol={t.symbol} compact onClick={() => showChartRight(t)} />
                          {assetClassOf(t) === "meme" && <CopyCa address={t.address} symbol={t.symbol} />}
                        </div>
                        {(assetClassOf(t) === "forex" || assetClassOf(t) === "commodity") && (
                          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                            {assetClassOf(t) === "forex" ? "Forex" : "Commodity"} ka real order broker account se hota hai, Sir — wallet se nahi. Upar chart/broker link hai.
                          </p>
                        )}
                        {assetClassOf(t) === "meme" && t.chain === "solana" && (
                          <JupiterQuote token={t} amountUsd={amountUsd} solPrice={nativePrice("SOL")} />
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--dim)]">
                  AI ne research aur size ready kar diya, Sir — paisa sirf tumhare wallet sign se hilega.
                  Har trade par stop-loss plan yaad rakho, profit ki guarantee nahi hoti.
                </p>
              </div>
            )}

            {/* Live tick feed — real price moves between fetches */}
            <div className="mt-4 border-t hairline pt-3" aria-label="Live price tick feed">
              <p className="flex items-center gap-2 text-[10px] font-bold tracking-[0.22em] text-[#f0b90b]">
                <Equalizer className="text-emerald-300" /> LIVE TICKS — REAL PRICE MOVES
                <span className="font-mono2 font-semibold normal-case tracking-normal text-[var(--dim)]">
                  {tickFeed.length > 0 ? "har refresh par naye ticks" : "pehle refresh ke baad ticks dikhenge…"}
                </span>
              </p>
              {tickFeed.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {tickFeed.map((tick, i) => (
                    <li key={tick.id} style={{ animationDelay: `${Math.min(i, 6) * 0.06}s` }}
                      className={`tick-in font-mono2 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        tick.dir === "up"
                          ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
                          : "border-rose-400/40 bg-rose-400/10 text-rose-200"}`}>
                      {tick.dir === "up" ? "▲" : "▼"} {tick.symbol} {fmtPct(tick.pct, true)} · {tick.priceLabel}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* AUTO TRADE CHART LIVE (set wait par traded coin) + SIDE TRENDING */}
        <section className="panel panel-green rise rise-2 relative mt-4 overflow-hidden p-4 sm:p-6" aria-label={`Auto trade chart live har ${autoWaitSecs} second aur side trending coins`}>
          <div className="float-orb pointer-events-none absolute -left-16 top-8 h-40 w-40 rounded-full bg-emerald-500/[0.13] blur-3xl" aria-hidden="true" />
          <div className="float-orb-2 pointer-events-none absolute -right-16 top-10 h-40 w-40 rounded-full bg-amber-500/[0.13] blur-3xl" aria-hidden="true" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="icon-medal flex h-10 w-10 items-center justify-center rounded-full border border-emerald-400/40 text-emerald-300">
                <ChartCandlestick size={19} />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold leading-tight sm:text-xl">
                  AUTO TRADE CHART <span className="font-serif-accent gold-text">live · har {autoWaitSecs} second</span>
                </h2>
                <p className="text-[11px] font-semibold tracking-[0.16em] text-[var(--dim)]">
                  JO COIN TRADE KIYA, USI KA CHART · CHART PAR ENTRY / SL / TP LINES · RIGHT SIDE LIVE TRADE BOX + TRENDING
                </p>
              </div>
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-emerald-300">
                <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <Equalizer className="text-emerald-300" />
                {tradedTokens.length > 0 ? `${tradedTokens.length} TRADED COIN ROTATION MEIN` : "TRADE KA WAIT"}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
              {/* Main: traded coin chart, set wait par auto badalta hai */}
              <div className="thin-scroll lg:col-span-8 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1.5">
                <AutoChartStatus
                  on={autoSpotlight}
                  secsLeft={autoSecsLeft}
                  total={tradedTokens.length}
                  index={Math.max(autoChartIndex, 0)}
                  currentSymbol={selected?.symbol ?? "—"}
                  nextSymbol={autoNextToken?.symbol ?? "—"}
                  waitSecs={autoWaitSecs}
                />
                {selected ? (
                  <>
                    <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
                      <p className="font-display text-4xl font-extrabold leading-none sm:text-5xl" style={{ color: selHue }}>
                        {selected.symbol}
                      </p>
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold">{selected.name}</p>
                        <p className="text-[11px] font-extrabold tracking-[0.16em] text-[var(--dim)]">
                          {assetClassOf(selected) === "meme" ? chainLabel(selected.chain).toUpperCase() : CLASS_LABEL[assetClassOf(selected)]} · {selected.dex.toUpperCase()} LIVE
                          {chartPos ? ` · AI NE $${chartPos.costUsd.toFixed(2)} LAGAYA` : tradedTokens.length > 0 ? " · YE TRADED NAHI, MANUAL COIN HAI" : " · ABHI TRADE NAHI, TRENDING COIN DIKH RAHA HAI"}
                        </p>
                      </div>
                      <div className="ml-auto text-right">
                        <p className={`price-flash font-mono2 text-3xl font-extrabold leading-none sm:text-4xl ${selectedLive.dir === "up" ? "flash-up" : selectedLive.dir === "down" ? "flash-down" : ""}`}>
                          {fmtTokPrice(selected, selectedLivePrice)}
                        </p>
                        {chartPos ? (
                          <p className={`font-mono2 mt-1 text-sm font-extrabold sm:text-base ${chartPosDiff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {chartPosDiff >= 0 ? "▲" : "▼"} LIVE P&amp;L <TweenMoney value={chartPosDiff} signed /> (<TweenPct value={chartPosDiffPct} />)
                            <span className="ml-2 text-xs font-semibold text-[var(--dim)]">
                              ENTRY {fmtPosPrice(chartPos.chain, chartPos.avgPrice)} → LIVE {fmtPosPrice(chartPos.chain, chartPosLive)}
                            </span>
                          </p>
                        ) : (
                          <p className={`font-mono2 mt-1 text-sm font-extrabold ${selected.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {selected.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(selected.changeH24))} / 24H · AI SCORE {aiScore(selected)}/100
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3">
                      <InlineCoinChart token={selected} defaultTf="1m" big trade={chartTrade} />
                    </div>
                    {tradedTokens.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Traded coin choose karo, click par auto chart rukega">
                        {tradedTokens.map((t, i) => {
                          const active = tokenKey(t) === tokenKey(selected);
                          const pos = positions.find((p) => keyOf(p.chain, p.address) === tokenKey(t));
                          const diffPct = pos && pos.avgPrice > 0
                            ? ((priceOfPos(pos.chain, pos.address, pos.avgPrice) - pos.avgPrice) / pos.avgPrice) * 100 : 0;
                          return (
                            <button key={`auto-chip-${tokenKey(t)}`} type="button" onClick={() => pick(t)}
                              aria-pressed={active}
                              aria-label={`Traded coin ${i + 1} ${t.symbol} ka chart dikhao, live profit loss ${diffPct.toFixed(1)} percent`}
                              className={`font-mono2 rounded-full px-4 py-2.5 text-sm font-extrabold tracking-wide transition ${
                                active
                                  ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_22px_rgba(14,203,129,0.21)]"
                                  : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}
                              style={active ? undefined : { borderLeft: `4px solid ${hueOf(t)}` }}>
                              {i + 1}. {t.symbol}
                              <span className={`ml-1.5 ${active ? "" : diffPct >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                {fmtPct(diffPct, true)}
                              </span>
                            </button>
                          );
                        })}
                        <span className="self-center text-[11px] font-semibold text-[var(--dim)]">
                          Chip click = auto rukega · AUTO CHART ON = har {autoWaitSecs}s agla traded coin · ON/OFF upar fixed bar mein
                        </span>
                      </div>
                    ) : (
                      <p className="mt-3 rounded-2xl border border-dashed border-emerald-400/35 bg-[#0e1219]/40 p-4 text-sm leading-relaxed text-[var(--dim)]" role="status">
                        {ownerView
                          ? <>Abhi koi traded coin nahi, Sir — upar <strong className="text-emerald-300">START / AI AUTO TRADE</strong> dabate hi jo coin trade honge, unhi ka chart yahan har {autoWaitSecs} second auto ghumega. Tab tak side trending coin ka chart dikh raha hai.</>
                          : "Live traded coin sirf owner ko dikhta hai, Sir — side trending coins sabke liye live hain."}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-4 rounded-2xl border hairline p-6 text-center text-base font-bold" role="status">
                    Live market load ho raha hai, Sir…
                  </p>
                )}
              </div>

              {/* Chart ke RIGHT side: live trade box (details ke saath)
                  upar, uske neeche trending coins live */}
              <aside className="space-y-4 lg:col-span-4" aria-label="Chart right side live trade box aur trending coins">
                {selected && (
                  <ChartTradeBox
                    token={selected}
                    pos={chartPos}
                    livePrice={chartPos ? chartPosLive : selectedLivePrice}
                    hasLive={!!chartPos && priceMap.has(keyOf(chartPos.chain, chartPos.address))}
                    buyTime={chartBuyTime}
                    closing={sell.isPending}
                    onCloseTrade={chartPos ? () => sell.mutate({
                      address: chartPos.address, chain: chartPos.chain,
                      symbol: chartPos.symbol, avgPrice: chartPos.avgPrice,
                    }) : undefined}
                  />
                )}
                <div className="rounded-2xl border border-amber-400/40 bg-amber-400/[0.05] p-3.5 shadow-[0_0_32px_rgba(240,185,11,0.14)] sm:p-4">
                  <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold tracking-[0.2em] text-amber-300 sm:text-sm">
                    <Flame size={16} className="arrow-bounce" /> STEP 4 · SIDE TRENDING COINS LIVE
                    <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.12em] text-[var(--dim)]">
                      <Equalizer className="text-amber-300" /> HAR 15s UPDATE
                      {trendingMarket.isFetching && <RefreshCw size={12} className="animate-spin" aria-label="Trending update ho raha hai" />}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[var(--dim)]">
                    DexScreener trending — 1H volume ke hisaab se top 8. Click karo, chart yahi badal jayega.
                  </p>
                  <TrendingSideList
                    coins={trendingSideCoins}
                    selectedKey={selected ? tokenKey(selected) : ""}
                    heldKeys={heldAddrs}
                    verifyFor={verifyOf}
                    onPick={(t) => pick(t)}
                  />
                </div>
              </aside>
            </div>
          </div>
        </section>

        {/* New meme coin posts — verified account research + notification feed */}
        <section className="panel panel-magenta rise rise-2 relative mt-4 overflow-hidden p-4 sm:p-6" aria-label="New meme coin posts account research">
          <div className="float-orb pointer-events-none absolute -right-16 top-6 h-36 w-36 rounded-full bg-amber-500/[0.13] blur-3xl" aria-hidden="true" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="icon-medal flex h-10 w-10 items-center justify-center rounded-full border border-amber-400/40 text-amber-300">
                <Rocket size={19} />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-extrabold leading-tight sm:text-xl">
                  NEW MEME COIN POSTS <span className="font-serif-accent gold-text">account research ke saath</span>
                </h2>
                <p className="text-[11px] font-semibold tracking-[0.16em] text-[var(--dim)]">
                  NAYA COIN POST AATE HI NOTIFICATION · WEBSITE / X / TELEGRAM ACCOUNT CHECK · LIQUIDITY · BUY PRESSURE · ↻ HAR ALERT CARD RE-CLICKABLE
                </p>
              </div>
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/10 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-amber-200">
                <span className="heartbeat inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
                <Equalizer className="text-amber-300" />
                NOTIFICATION ON · HAR 15s
                {memeAlerts.isFetching && <RefreshCw size={12} className="animate-spin" aria-label="Naya coin check ho raha hai" />}
              </span>
              <button type="button" onClick={() => { setBellOpen(true); setUnread(0); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                aria-label="Notification settings aur history kholo"
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/50 bg-blue-400/10 px-3 py-1.5 text-[11px] font-extrabold tracking-wide text-blue-200 transition hover:bg-blue-400/20">
                <BellRing size={13} /> NOTIFICATION SETTING
              </button>
            </div>
            {memeAlertTokens.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-amber-400/35 bg-[#0e1219]/40 p-5 text-center text-sm font-semibold text-[var(--dim)]" role="status">
                {memeAlerts.isLoading
                  ? "Naye meme coin posts load ho rahe hain, Sir…"
                  : memeAlerts.data?.error || "Abhi koi naya meme coin post nahi aaya, Sir — feed live hai, naya aate hi notification aayega."}
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
                {memeAlertTokens.slice(0, 6).map((t, i) => (
                  <div key={tokenKey(t)} className="row-in" style={{ animationDelay: `${Math.min(i, 5) * 0.07}s` }}>
                    <MemeAlertCard t={t} onChart={(x) => showChartRight(x)} />
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
              Source: DexScreener newest token profile posts (live). Account research = profile par post hue
              links + liquidity + buy pressure + pair age ka AI check. Naya meme coin sabse zyada risky hota hai —
              account link khol ke khud verify karo, CA match karo, phir hi chhota trade socho. Profit ki guarantee nahi.
            </p>
          </div>
        </section>

        {/* Real wallet connect — balance se trade */}
        <WalletPanel
          wallet={wallet}
          walletUsd={walletUsd}
          walletPct={walletPct}
          setWalletPct={setWalletPct}
          msg={walletMsg}
          busy={walletBusy}
          onConnectPhantom={() => void connectPhantom()}
          onConnectMetamask={() => void connectMetamask()}
          onViewAddress={(addr) => void viewWalletAddress(addr)}
          onDisconnect={() => void disconnectWallet()}
          onRefresh={() => void manualRefreshWallet()}
          onUseForAi={() => {
            setBudgetMode("wallet");
            setNotice(`AI wallet mode ON, Sir — upar AI panel mein START dabao, AI wallet balance ke ${walletPct}% ($${walletBudgetUsd.toFixed(2)}) se ${universe === "all" ? "meme/crypto/forex/commodity" : CLASS_LABEL[universe]} picks ready karega.`);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />

        {/* CA / token search */}
        <form onSubmit={submitSearch} className="panel panel-gold panel-cyan rise rise-1 mt-4 flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:p-3.5">
          <label className="relative flex-1">
            <span className="sr-only">Search token by name, symbol or contract address</span>
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#f0b90b]" />
            <input ref={searchRef} {...FIELDS.getMarket.query} value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Paste CA or token name — coin check karo…"
              autoCapitalize="off" autoCorrect="off" spellCheck={false}
              className="font-mono2 w-full rounded-xl border hairline bg-[#0e1219]/40 py-3 pl-10 pr-16 text-sm outline-none placeholder:font-sans placeholder:text-[var(--dim)] focus:border-blue-400/70 focus:shadow-[0_0_0_3px_rgba(91,141,239,0.16),0_0_28px_rgba(91,141,239,0.14)]" />
            {searchInput ? (
              <button type="button" onClick={() => { setSearchInput(""); searchRef.current?.focus(); }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-white/5 hover:text-[#eaecef]">
                <X size={15} />
              </button>
            ) : (
              <span className="kbd pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 sm:block" aria-hidden="true">/</span>
            )}
          </label>
          <button type="submit" aria-label="Check this token or contract address"
            className="btn-gold font-display flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold tracking-wide">
            <Radar size={16} /> CHECK COIN
          </button>
        </form>

        {/* Ticker tape */}
        {universeTokens.length > 0 && (
          <div className="ticker-mask rise rise-1 mt-4 overflow-hidden border-y hairline py-2.5" aria-label="Live market ticker">
            <div className="ticker-track flex w-max gap-3 whitespace-nowrap px-2">
              {[...universeTokens.slice(0, 30), ...universeTokens.slice(0, 30)].map((t, i) => (
                <span key={`${t.chain}-${t.address}-${i}`} aria-hidden={i >= Math.min(universeTokens.length, 30)}
                  className="ticker-chip font-mono2 rounded-full border hairline bg-white/[0.03] px-3.5 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(255,252,244,0.06)]">
                  <span className="font-semibold tracking-wider" style={{ color: hueOf(t) }}>{t.symbol}</span>{" "}
                  <span className="text-[#c9d1d9]">{fmtTokPrice(t)}</span>{" "}
                  <span className={t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}>
                    {t.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(t.changeH24))}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Hero: thesis + equity + selected real token */}
        <section className="panel panel-gold panel-blue hero-bg scan-sweep rise rise-2 relative mt-4 overflow-hidden p-5 sm:p-7">
          <div className="float-orb pointer-events-none absolute left-1/3 top-0 h-44 w-44 rounded-full bg-blue-400/[0.12] blur-3xl" aria-hidden="true" />
          <div className="dot-grid pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-40" aria-hidden="true" />
          <div className="spin-slow pointer-events-none absolute -right-28 -top-28 h-80 w-80 rounded-full border border-dashed border-[#f0b90b]/15" aria-hidden="true" />
          <div className="spin-slower-rev pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full border border-[#f0b90b]/10" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-32 -left-24 h-64 w-64 rounded-full bg-[#0ecb81]/[0.05] blur-3xl" aria-hidden="true" />
          <div className="relative grid grid-cols-1 gap-7 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-5">
              <p className="inline-flex items-center gap-2 whitespace-nowrap text-[10px] font-bold tracking-[0.2em] text-[#f0b90b] sm:text-[11px] sm:tracking-[0.32em]">
                <Gem size={14} /> PRIVATE AI TERMINAL · REAL MARKET
              </p>
              <h1 className="font-display mt-3 text-[34px] font-extrabold leading-[1.06] tracking-tight sm:text-5xl sm:leading-[1.04]">
                Meme. Crypto. Forex. Commodity.{" "}
                <span className="font-serif-accent gold-text whitespace-nowrap">AI trades live.</span>
              </h1>
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-[var(--dim)]">
                Sir, AI upar live hai — meme coin, crypto coin, forex pair aur commodity (gold, silver, oil)
                sab research karke real price par trade leta hai, $20 challenge se ya tumhare real wallet
                balance ke % se. Wallet connect karo (Phantom/MetaMask), balance live dikhega, aur final
                trade tum wallet mein khud sign karoge — keys terminal kabhi nahi maangta.
              </p>

              <div className="mt-6 border-t hairline pt-5">
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                  <div>
                    <p className="text-[11px] font-bold tracking-[0.22em] text-[var(--dim)]">
                      REAL-TIME EQUITY{positions.some((p) => !p.address) ? " (OLD ENTRY PRICE)" : " (REAL LIVE PRICES)"}
                    </p>
                    <p className="font-display gold-text mt-1 text-[42px] font-extrabold leading-none tabular-nums">
                      {ownerView ? <TweenMoney value={equity} /> : "Owner only"}
                    </p>
                  </div>
                  {ownerView && (<span className={`font-mono2 mb-1.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                    pnl >= 0
                      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                      : "border-rose-400/30 bg-rose-400/10 text-rose-300"}`}>
                    {pnl >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                    <TweenMoney value={pnl} signed /> LIVE P&amp;L
                  </span>)}
                </div>

                {ownerView ? (<div className="mt-4" aria-label={`Allocation: ${cashPct.toFixed(0)} percent cash`}>
                  <div className="flex h-2 overflow-hidden rounded-full bg-white/5">
                    <div className="shimmer-sweep h-full bg-[#f0b90b] transition-all duration-1000" style={{ width: `${cashPct}%` }} />
                    <div className="shimmer-sweep h-full flex-1 bg-emerald-400/80 transition-all duration-1000" />
                  </div>
                  <div className="font-mono2 mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--dim)]">
                    <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-[#f0b90b]" />Cash ${balance.toFixed(2)}</span>
                    <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-emerald-400" />Positions ${positionsValue.toFixed(2)} · {positions.length} open</span>
                  </div>
                </div>) : (
                  <p className="mt-4 text-sm leading-relaxed text-[var(--dim)]">
                    Guest view hai, Sir — live market, CA verify aur real-trade links sab khule hain.
                    Trading account sirf terminal owner ko dikhta hai.
                  </p>
                )}

                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="stat-card rounded-2xl border border-emerald-400/35 bg-emerald-400/[0.08] px-3 py-2.5 shadow-[0_0_22px_rgba(14,203,129,0.12)]">
                    <p className="text-[10px] font-bold tracking-[0.18em] text-emerald-300">GAINERS 24H</p>
                    <p className="font-mono2 mt-0.5 text-lg font-semibold">{gainers}<span className="text-[var(--dim)]">/{tokens.length}</span></p>
                  </div>
                  <div className="stat-card rounded-2xl border border-amber-400/35 bg-amber-400/[0.09] px-3 py-2.5 shadow-[0_0_22px_rgba(240,185,11,0.14)]">
                    <p className="whitespace-nowrap text-[10px] font-bold tracking-[0.14em] text-amber-300">AVG SCORE</p>
                    <p className="font-mono2 mt-0.5 text-lg font-semibold">{avgScore}</p>
                  </div>
                  {topToken ? (
                    <button type="button" onClick={() => showChartRight(topToken)}
                      aria-label={`Inspect top signal ${topToken.symbol} and see chart in right side panel`}
                      className="stat-card rounded-2xl border border-amber-400/40 bg-amber-400/[0.07] px-2.5 py-2.5 text-left shadow-[0_0_24px_rgba(240,185,11,0.18)] transition hover:bg-amber-400/[0.12] sm:px-3">
                      <p className="whitespace-nowrap text-[9px] font-bold tracking-[0.1em] text-amber-300 sm:text-[10px] sm:tracking-[0.14em]">TOP SIGNAL</p>
                      <p className="font-mono2 mt-0.5 truncate text-sm font-semibold text-amber-200 sm:text-lg">{topToken.symbol} · {aiScore(topToken)}</p>
                    </button>
                  ) : (
                    <div className="stat-card rounded-2xl border hairline bg-[#0e1219]/25 px-3 py-2.5">
                      <p className="text-[10px] font-bold tracking-[0.14em] text-[var(--dim)]">TOP SIGNAL</p>
                      <p className="font-mono2 mt-0.5 text-lg font-semibold">—</p>
                    </div>
                  )}
                </div>

                <div className="mt-4" aria-label={`Market mood ${moodLabel}, ${moodPct} percent of scanned coins up in 24 hours`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[10px] font-bold tracking-[0.2em] text-[var(--dim)]">MARKET MOOD · LIVE SCAN</p>
                    <p className={`font-mono2 text-xs font-bold tracking-[0.14em] ${
                      moodLabel === "BULLISH" ? "text-emerald-300" : moodLabel === "BEARISH" ? "text-rose-300" : "text-amber-300"}`}>
                      {moodLabel} · {moodPct}% UP
                    </p>
                  </div>
                  <div className="relative mt-2 h-2 rounded-full bg-gradient-to-r from-rose-500/70 via-[#f0b90b]/80 to-emerald-400/80">
                    <span className="knob-pulse absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b0e13] bg-[#eaecef] transition-all duration-1000"
                      style={{ left: `${moodPct}%` }} />
                  </div>
                  <div className="font-mono2 mt-1.5 flex justify-between text-[10px] text-[var(--dim)]">
                    <span>FEAR</span><span>NEUTRAL</span><span>GREED</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Selected real token */}
            <div className="lg:col-span-7">
              {market.isPending && !selected ? (
                <div className="flex h-full min-h-72 flex-col items-center justify-center rounded-[var(--radius)] border hairline bg-[#0e1219]/35 p-8 text-center">
                  <RefreshCw size={26} className="animate-spin text-[#f0b90b]" />
                  <p className="mt-4 font-semibold">Live market load ho raha hai, Sir…</p>
                  <p className="mt-1 text-sm text-[var(--dim)]">Meme (DexScreener), crypto (Kraken), forex + commodity (Yahoo Finance) live aa rahe hain.</p>
                </div>
              ) : !selected ? (
                <div className="flex h-full min-h-72 flex-col items-center justify-center rounded-[var(--radius)] border border-rose-400/30 bg-rose-400/[0.04] p-8 text-center">
                  <ShieldAlert size={26} className="text-rose-300" />
                  <p className="mt-4 font-semibold">Live data nahi aaya.</p>
                  <p className="mt-1 max-w-sm text-sm text-[var(--dim)]">
                    {market.data?.error || "DexScreener feed unreachable hai. Internet check karke refresh karo."}
                  </p>
                  <button type="button" onClick={() => market.refetch()}
                    className="btn-gold mt-5 flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold">
                    <RefreshCw size={15} /> TRY AGAIN
                  </button>
                </div>
              ) : (
                <div className="rounded-[var(--radius)] border border-white/[0.06] bg-[#0e1219]/30 p-4 shadow-[inset_0_1px_0_rgba(255,252,244,0.05)] sm:p-5">
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-[10px] font-extrabold tracking-wide"
                        style={{ color: selHue, borderColor: `${selHue}99`, background: `radial-gradient(circle at 32% 28%, ${selHue}40, ${selHue}10 65%)`, boxShadow: `0 0 22px ${selHue}44, inset 0 1px 0 rgba(255,255,255,0.18)` }}>
                        {selected.symbol.slice(0, 4)}
                      </span>
                      <div className="min-w-0">
                        <p className="font-display truncate text-lg font-bold leading-tight">{selected.name}</p>
                        <p className="text-xs tracking-[0.14em] text-[var(--dim)]">
                          {selected.symbol} · {assetClassOf(selected) === "meme" ? chainLabel(selected.chain).toUpperCase() : CLASS_LABEL[assetClassOf(selected)]} · {selected.dex.toUpperCase()}
                          {selected.boosts > 0 ? ` · ⚡${selected.boosts} BOOST` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="ml-auto text-right">
                      <p className={`price-flash font-mono2 text-2xl font-semibold leading-tight sm:text-3xl ${selectedLive.dir === "up" || flash === "up" ? "flash-up" : selectedLive.dir === "down" || flash === "down" ? "flash-down" : ""}`}>
                        {fmtTokPrice(selected, selectedLivePrice)}
                      </p>
                      <p className={`font-mono2 text-xs font-semibold ${selected.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                        {selected.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(selected.changeH24))} / 24H · LIVE PRICE HAR 3 SECOND
                      </p>
                    </div>
                  </div>

                  <div className="mt-3.5">
                    {assetClassOf(selected) === "meme"
                      ? <CopyCa address={selected.address} symbol={selected.symbol} full />
                      : <PairChip token={selected} />}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-[0.14em] shadow-[0_0_18px_rgba(240,185,11,0.14)] ${verdictStyle[selVerdict]}`}>
                      AI {selVerdict} · {aiScore(selected)}/100
                    </span>
                    <span className="rounded-full border hairline px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-[var(--dim)]">
                      RISK {selRisk}/100
                    </span>
                    {!selectedIsLive && (
                      <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-[11px] font-bold tracking-[0.12em] text-amber-300">
                        PRICE PURANI HO SAKTI HAI — SEARCH SE REFRESH KARO
                      </span>
                    )}
                    {staleMarketLabel(selected) && (
                      <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-[11px] font-bold tracking-[0.12em] text-amber-300">
                        {staleMarketLabel(selected)}
                      </span>
                    )}
                    <span className="font-mono2 ml-auto flex gap-3 text-[11px] font-semibold">
                      {(assetClassOf(selected) === "meme"
                        ? ([["5M", selected.changeM5], ["1H", selected.changeH1], ["6H", selected.changeH6]] as const)
                        : ([["1H", selected.changeH1], ["6H", selected.changeH6], ["24H", selected.changeH24]] as const)
                      ).map(([label, v]) => (
                        <span key={label} className={v >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {label} {fmtPct(v, true)}
                        </span>
                      ))}
                    </span>
                  </div>

                  {/* Chart upar nahi — RIGHT SIDE panel mein khulta hai */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-blue-400/40 bg-blue-400/[0.06] px-3.5 py-3 shadow-[0_0_28px_rgba(91,141,239,0.14)]">
                    <button type="button" onClick={() => setSideChartOpen(true)}
                      aria-label={`Open ${selected.symbol} chart in right side panel`}
                      className="btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide">
                      <ChartCandlestick size={15} /> RIGHT SIDE CHART KHOLO ▶
                    </button>
                    <p className="min-w-[200px] flex-1 text-[11px] leading-relaxed text-[var(--dim)]">
                      Sir, kisi bhi coin par click karo — uska real chart <strong className="text-[#5b8def]">right side panel</strong> mein
                      wahi khulega, timeframe (1M/5M/15M/1H/4H/1D) ke saath. Page upar nahi jayega,
                      coin list apni jagah rahegi — doosra coin click karte hi side chart badal jayega.
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-4 gap-2 border-t hairline pt-4 text-center">
                    {(assetClassOf(selected) === "meme"
                      ? [
                          ["LIQUIDITY", `$${fmtK(selected.liquidityUsd)}`],
                          ["VOLUME 24H", `$${fmtK(selected.volumeH24)}`],
                          ["MARKET CAP", selected.marketCap > 0 ? `$${fmtK(selected.marketCap)}` : `$${fmtK(selected.fdv)} FDV`],
                          ["PAIR AGE", fmtAge(selected)],
                        ]
                      : [
                          ["ASSET CLASS", CLASS_LABEL[assetClassOf(selected)]],
                          ["LIVE SOURCE", selected.dex],
                          ["24H CHANGE", fmtPct(selected.changeH24, true)],
                          ["AI PLAN", `SL −${planFor(selected.chain).stop}% · TP +${planFor(selected.chain).target}%`],
                        ]
                    ).map(([label, value]) => (
                      <div key={label}>
                        <p className="whitespace-nowrap text-[9px] font-bold tracking-[0.1em] text-[var(--dim)] sm:text-[10px] sm:tracking-[0.18em]">{label}</p>
                        <p className="font-mono2 mt-1 truncate text-sm font-semibold sm:text-base">{value}</p>
                      </div>
                    ))}
                  </div>
                  {assetClassOf(selected) !== "meme" ? (
                    <div className="mt-4">
                      <div className="font-mono2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[11px] text-[var(--dim)]">
                        <span className="font-bold tracking-[0.16em]">AI MOMENTUM · LIVE TREND</span>
                        <span>
                          <span className="font-semibold text-emerald-300">{momentum(selected)}/100</span>
                          <span className="text-[var(--dim)]"> · 1H {fmtPct(selected.changeH1, true)} · 6H {fmtPct(selected.changeH6, true)} · 24H {fmtPct(selected.changeH24, true)}</span>
                        </span>
                      </div>
                      <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-rose-400/25"
                        role="img" aria-label={`AI momentum ${momentum(selected)} out of 100`}>
                        <div className="shimmer-sweep h-full bg-[#0ecb81] shadow-[0_0_16px_rgba(14,203,129,0.21)] transition-all duration-1000"
                          style={{ width: `${momentum(selected)}%` }} />
                      </div>
                    </div>
                  ) : (
                  <div className="mt-4">
                    <div className="font-mono2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[11px] text-[var(--dim)]">
                      <span className="font-bold tracking-[0.16em]">BUY / SELL PRESSURE · 1H</span>
                      <span>
                        <span className="font-semibold text-emerald-300">{selected.buysH1} buys</span>
                        {" · "}
                        <span className="font-semibold text-rose-300">{selected.sellsH1} sells</span>
                        <span className="text-[var(--dim)]"> · 24H {selected.buysH24}/{selected.sellsH24}</span>
                      </span>
                    </div>
                    <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-rose-400/25"
                      role="img"
                      aria-label={`Last hour ${selected.buysH1} buys versus ${selected.sellsH1} sells`}>
                      <div className="shimmer-sweep h-full bg-[#0ecb81] shadow-[0_0_16px_rgba(14,203,129,0.21)] transition-all duration-1000"
                        style={{ width: `${selected.buysH1 + selected.sellsH1 > 0 ? (selected.buysH1 / (selected.buysH1 + selected.sellsH1)) * 100 : 50}%` }} />
                    </div>
                  </div>
                  )}

                  {/* Real trading connect */}
                  <div className="mt-4 border-t hairline pt-4">
                    <p className="text-[10px] font-bold tracking-[0.22em] text-[#f0b90b]">
                      REAL TRADE CONNECT — APNA WALLET, APNA RISK
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button type="button" onClick={() => setChartToken(selected)}
                        aria-label={`See full ${selected.symbol} coin chart`}
                        className="btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide">
                        <ChartCandlestick size={15} /> FULL CHART DEKHO
                      </button>
                      {assetClassOf(selected) === "meme" && !savedAddrs.has(tokenKey(selected)) && (
                        <button type="button" disabled={addCoin.isPending}
                          onClick={() => addCoin.mutate(selected.address)}
                          aria-label={`Add ${selected.symbol} contract to My Coins`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-3.5 py-2.5 text-xs font-extrabold tracking-wide text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50">
                          <Plus size={14} /> MY COINS MEIN ADD
                        </button>
                      )}
                      {tradeLinks(selected, { amountUsd: walletBudgetUsd > 0 ? walletBudgetUsd : undefined, ethPrice, walletKind: wallet?.kind ?? null }).map((l) => (
                        <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer"
                          aria-label={`${l.label} for ${selected.symbol} (opens in new tab)`}
                          className={l.primary
                            ? "btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide"
                            : "inline-flex items-center gap-1.5 rounded-xl border border-[#f0b90b]/40 px-3.5 py-2.5 text-xs font-bold tracking-wide text-[#5b8def] transition hover:bg-[#f0b90b]/10"}>
                          {l.label}{l.primary && wallet?.connected && walletBudgetUsd > 0 ? ` · $${walletBudgetUsd.toFixed(2)}` : ""} <ExternalLink size={13} />
                        </a>
                      ))}
                    </div>
                    <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--dim)]">
                      {assetClassOf(selected) === "meme"
                        ? "Trade dabane se pehle CA upar wale address se match karo — same naam ke fake coins bahut hote hain. Wallet connect hai to amount tumhare balance ke % se ready hai; final sign wallet mein tum karoge."
                        : assetClassOf(selected) === "crypto"
                          ? "Crypto ka real order Kraken/Binance exchange par ya apne wallet se hoga, Sir. Terminal keys ya paisa kabhi nahi rakhta."
                          : `${CLASS_LABEL[assetClassOf(selected)]} ka real order broker account se hota hai, Sir — wallet se nahi. Chart aur broker link upar hai.`}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {notice && (
          <p role="status" className="event-in mt-3 flex items-start gap-3 rounded-2xl border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-4 py-3 text-sm font-semibold text-[#fcd535]">
            <span className="min-w-0 flex-1">{notice}</span>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"
              className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5b8def] transition hover:bg-[#f0b90b]/15">
              <X size={15} />
            </button>
          </p>
        )}
        {market.data?.error && tokens.length === 0 && mode === "search" && (
          <p role="alert" className="mt-3 rounded-2xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
            {market.data.error}
          </p>
        )}
        {state.isError && (
          <p role="alert" className="mt-3 rounded-2xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
            {state.error instanceof Error ? state.error.message : "Trading account could not load."}{" "}
            <button type="button" className="underline" onClick={() => state.refetch()}>Retry</button>
          </p>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          {/* Scanner */}
          <section className="panel panel-cyan rise rise-3 order-2 p-4 sm:p-5 lg:order-1 lg:col-span-5" aria-label="Live token scanner">
            <div className="flex items-center gap-2.5">
              <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                <Radar size={17} />
              </span>
              <div>
                <h2 className="font-display text-base font-bold leading-tight"><span className="section-index mr-2">01</span>Live Market Scanner</h2>
                <p className="text-[11px] tracking-[0.16em] text-[var(--dim)]">
                  {tabMine
                    ? `${watchTokens.length} MY COINS · CA SE ADDED`
                    : `${universeTokens.length} LIVE ASSETS · ${universe === "all" ? "MEME+CRYPTO+FOREX+COMMODITY" : CLASS_LABEL[universe]} · AUTO-REFRESH`}
                </p>
              </div>
              {market.isFetching && <RefreshCw size={15} className="ml-auto animate-spin text-[#f0b90b]" aria-label="Refreshing" />}
            </div>

            <div className="mt-4">
              <ClassChips universe={universe} onChange={handleUniverse} labelPrefix="Scanner" />
            </div>

            {(universe === "all" || universe === "meme") && (
            <div className="mt-3 grid grid-cols-4 gap-1.5" role="group" aria-label="Coin list choose karo">
              {([
                ["trending", "TRENDING", Flame],
                ["new", "NEW PAIRS", Sparkles],
                ["hot", "HOT", Zap],
              ] as const).map(([m, label, Icon]) => (
                <button key={m} type="button" onClick={() => switchMode(m)}
                  aria-pressed={!tabMine && mode === m} aria-label={`${label} coin list`}
                  className={`inline-flex items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-[10px] font-extrabold tracking-[0.08em] transition sm:gap-1.5 sm:text-xs sm:tracking-[0.12em] ${
                    !tabMine && mode === m ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_18px_rgba(240,185,11,0.15)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                  <Icon size={13} className="shrink-0" /> {label}
                </button>
              ))}
              <button type="button" onClick={() => { setTabMine(true); setFilter("ALL"); }}
                aria-pressed={tabMine} aria-label="My Coins list, contract address se added coins"
                className={`inline-flex items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-[10px] font-extrabold tracking-[0.08em] transition sm:gap-1.5 sm:text-xs sm:tracking-[0.12em] ${
                  tabMine ? "bg-emerald-400 text-emerald-950" : "border border-emerald-400/40 text-emerald-200 hover:bg-emerald-400/10"}`}>
                <Wallet size={13} className="shrink-0" /> MY COINS{watchTokens.length > 0 ? ` ${watchTokens.length}` : ""}
              </button>
            </div>
            )}
            {!tabMine && mode === "search" && (universe === "all" || universe === "meme") && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-3 py-1 text-[11px] font-extrabold tracking-[0.12em] text-emerald-300">
                <Search size={12} /> SEARCH RESULT — {tokens.length} COIN MILE
              </p>
            )}

            {/* Contract address add karo -> My Coins + chart (meme coins) */}
            {(universe === "all" || universe === "meme") ? (
            <form onSubmit={submitAddCoin} className="mt-3 rounded-2xl border border-emerald-400/35 bg-emerald-400/[0.05] p-3">
              <label htmlFor="add-ca" className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.16em] text-emerald-200">
                <Plus size={13} /> CONTRACT ADDRESS (CA) ADD KARO — COIN + CHART
              </label>
              <div className="mt-2 flex gap-1.5">
                <input id="add-ca" {...FIELDS.addWatchCoin.address} value={caInput}
                  onChange={(e) => setCaInput(e.target.value)}
                  placeholder="Coin ka CA paste karo…"
                  autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  aria-label="Contract address add karo My Coins mein"
                  className="font-mono2 min-w-0 flex-1 rounded-xl border hairline bg-[#0e1219]/40 px-3 py-2.5 text-xs outline-none placeholder:font-sans placeholder:text-[var(--dim)] focus:border-emerald-400/70 focus:shadow-[0_0_0_3px_rgba(14,203,129,0.14)]" />
                <button type="submit" disabled={addCoin.isPending}
                  aria-label="Add coin by contract address and see chart"
                  className="font-display flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-extrabold tracking-wide text-emerald-950 transition hover:bg-emerald-300 disabled:opacity-50">
                  {addCoin.isPending ? <RefreshCw size={14} className="animate-spin" /> : <Plus size={14} />}
                  {addCoin.isPending ? "CHECK…" : "ADD + CHART"}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                CA add karte hi coin verify hoke MY COINS mein save hoga aur uska real chart right side mein timeframe ke saath dikh jayega, Sir.
              </p>
            </form>
            ) : (
              <p className="mt-3 rounded-2xl border border-blue-400/30 bg-blue-400/[0.05] px-3.5 py-3 text-xs leading-relaxed text-[var(--dim)]">
                {universe === "crypto"
                  ? "CRYPTO COIN live Kraken price par hain, Sir — BTC, ETH, SOL jaise bade coins. Kisi par click karo, chart right side mein khulega; AI inmein bhi trade lega."
                  : universe === "forex"
                    ? "FOREX PAIR live Yahoo Finance price par hain, Sir — EUR/USD, USD/JPY, USD/INR. Kisi par click karo, chart right side mein khulega; real order broker se hota hai."
                    : "COMMODITY live Yahoo Finance price par hain, Sir — Gold, Silver, Crude Oil, Natural Gas, Copper. Kisi par click karo, chart right side mein khulega; real order broker/CFD se hota hai."}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by AI signal">
                {(["ALL", "BUY", "WATCH", "AVOID", "STARRED"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold tracking-[0.1em] transition sm:px-3 sm:text-[11px] sm:tracking-[0.14em] ${
                      filter === f ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_14px_rgba(240,185,11,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                    {f === "STARRED" && <Star size={11} />} {f}
                  </button>
                ))}
              </div>
              <label className="ml-auto text-sm">
                <span className="sr-only">Sort scanner</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort scanner"
                  className="rounded-xl border hairline bg-[#161b26] px-2.5 py-2 text-sm font-semibold">
                  <option value="score">AI score</option>
                  <option value="change">24h change</option>
                  <option value="volume">Volume 24h</option>
                  <option value="liquidity">Liquidity</option>
                  <option value="risk">Lowest risk</option>
                  <option value="newest">Newest pair</option>
                </select>
              </label>
            </div>

            {market.isPending ? (
              <ul className="mt-3 space-y-1.5" aria-label="Loading live tokens">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <li key={i} className="skeleton h-[68px] rounded-2xl" />
                ))}
              </ul>
            ) : (
              <ul className="thin-scroll mt-3 max-h-[760px] space-y-1.5 overflow-y-auto pr-1">
                {visible.map((t, idx) => {
                  const v = verdict(t);
                  const active = !!selected && tokenKey(selected) === tokenKey(t);
                  const isStarred = starred.includes(tokenKey(t));
                  const hue = hueOf(t);
                  return (
                    <li key={`${t.chain}-${t.address}`}
                      style={{ animationDelay: `${Math.min(idx, 14) * 0.045}s`, borderLeft: `3px solid ${hue}` }}
                      className={`token-row row-in rounded-2xl border px-2.5 py-2.5 sm:px-3 ${
                        active ? "token-row-active border-blue-400/60 bg-white/[0.04]" : "border-white/[0.04] bg-[#11161f]/60"}`}>
                      {/* Line 1: rank + avatar + POORA COIN NAME (cut nahi hoga) + change */}
                      <div className="flex items-start gap-2.5">
                        <span className={`font-mono2 w-6 shrink-0 pt-2 text-center text-xs ${idx < 3 ? "font-bold text-amber-300" : "text-[var(--dim)]"}`}>{idx + 1}</span>
                        <span className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-[9px] font-extrabold"
                          style={{ color: hue, borderColor: `${hue}88`, background: `radial-gradient(circle at 32% 28%, ${hue}38, ${hue}0f 65%)`, boxShadow: `0 0 16px ${hue}33` }}
                          aria-hidden="true">
                          {t.symbol.slice(0, 4)}
                        </span>
                        <button type="button" onClick={() => showChartRight(t)}
                          aria-label={`Inspect ${t.name} ${t.symbol} on ${chainLabel(t.chain)}, AI signal ${v}, chart right side panel mein dekho`}
                          className="min-w-0 flex-1 text-left">
                          <span className="block break-words font-bold leading-tight">
                            {t.name}
                            <span className="ml-1.5 text-xs font-semibold text-[var(--dim)]">({t.symbol})</span>
                          </span>
                          <span className="mt-0.5 block text-[11px] font-semibold tracking-wide text-[var(--dim)]">
                            {assetClassOf(t) === "meme" ? chainLabel(t.chain).toUpperCase() : CLASS_LABEL[assetClassOf(t)]}
                            {" · "}
                            <span className={`font-mono2 price-flash font-bold ${tokenFlash[tokenKey(t)] === "up" ? "flash-up" : tokenFlash[tokenKey(t)] === "down" ? "flash-down" : "text-[#cbd5e1]"}`}>
                              {tokenFlash[tokenKey(t)] === "up" ? "▲ " : tokenFlash[tokenKey(t)] === "down" ? "▼ " : ""}{fmtTokPrice(t)}
                            </span>
                          </span>
                        </button>
                        <span className="shrink-0 text-right">
                          <span className={`font-mono2 block text-sm font-extrabold ${t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {fmtPct(t.changeH24, true)}
                          </span>
                          <span className={`mt-1 inline-block rounded-full border px-1.5 py-px text-[10px] font-bold tracking-[0.12em] ${verdictStyle[v]}`}>{v}</span>
                        </span>
                      </div>
                      {/* Line 2: stats + spark + score + verify + CA + chart — sab apni jagah, naam ko dabate nahi */}
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-8 sm:pl-[52px]">
                        <span className="font-mono2 text-[11px] font-semibold text-[var(--dim)] sm:text-xs">
                          {assetClassOf(t) === "meme"
                            ? <>Liq ${fmtK(t.liquidityUsd)} · Vol ${fmtK(t.volumeH24)} · {fmtAge(t)} old</>
                            : assetClassOf(t) === "crypto"
                              ? <>Vol ${fmtK(t.volumeH24)} · Kraken live</>
                              : <>{fmtPct(t.changeH1, true)} 1h · Yahoo live</>}
                        </span>
                        <MiniSpark t={t} />
                        <ScoreRing score={aiScore(t)} color={hue} />
                        <VerifyBadge v={verifyOf(t)} />
                        <span className="ml-auto flex items-center gap-1">
                          {assetClassOf(t) === "meme"
                            ? <CopyCa address={t.address} symbol={t.symbol} />
                            : (
                              <span className="rounded-md border border-blue-400/40 bg-blue-400/10 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.1em] text-blue-200">
                                {CLASS_LABEL[assetClassOf(t)]}
                              </span>
                            )}
                          <ChartButton symbol={t.symbol} compact onClick={() => showChartRight(t)} />
                          {tabMine ? (
                            <button type="button" disabled={removeCoin.isPending}
                              onClick={() => removeCoin.mutate(t.address)}
                              aria-label={`Remove ${t.symbol} from My Coins`}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--dim)] transition hover:text-rose-300 disabled:opacity-40">
                              <Trash2 size={14} />
                            </button>
                          ) : (
                            <button type="button" onClick={() => toggleStar(tokenKey(t))} aria-pressed={isStarred}
                              aria-label={isStarred ? `Remove ${t.symbol} from watchlist` : `Star ${t.symbol} for watchlist`}
                              className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                                isStarred ? "text-[#5b8def]" : "text-[var(--dim)] hover:text-[#5b8def]"}`}>
                              <Star size={15} fill={isStarred ? "currentColor" : "none"} />
                            </button>
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
                {visible.length === 0 && (
                  <li className="py-10 text-center text-sm leading-relaxed text-[var(--dim)]">
                    {tabMine
                      ? "MY COINS khaali hai, Sir — upar coin ka contract address (CA) paste karke ADD + CHART dabao, coin yahan save hoga aur chart right side mein dikh jayega."
                      : filter === "STARRED"
                        ? "Watchlist khaali hai, Sir — kisi coin par star dabao, yahan dikhega."
                        : (universe === "crypto" ? cryptoMarket.data?.error : universe === "forex" ? forexMarket.data?.error : universe === "commodity" ? commodityMarket.data?.error : market.data?.error)
                          || "Is filter mein koi live asset nahi. Filter ya class badlo, ya refresh karo."}
                  </li>
                )}
              </ul>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
              Sources live hain, Sir: meme coin DexScreener, crypto coin Kraken, forex pair +
              commodity Yahoo Finance. Kisi asset par click karo ya CHART dabao: real candle chart
              RIGHT SIDE panel mein wahi khulega, timeframe choose (1M/5M/15M/1H/4H/1D) ke saath —
              page upar scroll nahi hoga. Meme coin ka CA copy karke DexScreener / Jupiter par verify karo.
            </p>
          </section>

          {/* Risk engine */}
          <section className="panel panel-magenta rise rise-3 order-3 p-4 sm:p-5 lg:order-2 lg:col-span-4" aria-label="Risk engine">
            <div className="flex items-center gap-2.5">
              <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                <BrainCircuit size={17} />
              </span>
              <div>
                <h2 className="font-display text-base font-bold leading-tight"><span className="section-index mr-2">02</span>Risk Engine</h2>
                <p className="text-[11px] tracking-[0.16em] text-[var(--dim)]">
                  {selected ? `${selected.symbol} · LIVE METRICS SE` : "COIN CHUNO"}
                </p>
              </div>
              {selected && (
                <span className={`ml-auto rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-[0.14em] ${verdictStyle[selVerdict]}`}>
                  {selVerdict}
                </span>
              )}
            </div>

            {!selected ? (
              <p className="mt-5 text-sm leading-relaxed text-[var(--dim)]">
                Live coin load hote hi risk check yahan dikhega, Sir.
              </p>
            ) : (
              <>
                <div className="mt-5 flex items-center gap-5">
                  <div className="relative h-28 w-28 shrink-0" role="img" aria-label={`Overall risk score ${selRisk} out of 100`}>
                    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                      <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(199,210,254,.07)" strokeWidth="7" />
                      <circle cx="50" cy="50" r="42" fill="none" strokeWidth="7" strokeLinecap="round"
                        stroke={selRisk < 30 ? "#0ecb81" : selRisk < 55 ? "#f0b90b" : "#f6465d"}
                        strokeDasharray={`${(selRisk / 100) * 264} 264`}
                        className="transition-all duration-700" />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-display text-3xl font-extrabold tabular-nums"><TweenInt value={selRisk} /></span>
                      <span className="text-[9px] font-bold tracking-[0.2em] text-[var(--dim)]">RISK / 100</span>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-3.5">
                    {assetClassOf(selected) === "meme" ? (
                      <>
                        <RiskBar label={`LIQUIDITY $${fmtK(selected.liquidityUsd)}`} value={liqRisk(selected)} />
                        <RiskBar label={`PAIR AGE ${fmtAge(selected)}`} value={ageRisk(selected)} />
                        <RiskBar label={`SELL PRESSURE 1H`} value={flowRisk(selected)} />
                        <RiskBar label="VOLATILITY / CHURN" value={volRisk(selected)} />
                      </>
                    ) : (
                      <>
                        <RiskBar label={`${CLASS_LABEL[assetClassOf(selected)]} BASE RISK`} value={CLASS_BASE_RISK[assetClassOf(selected) as Exclude<AssetClass, "meme">]} />
                        <RiskBar label={`VOLATILITY 24H ${fmtPct(selected.changeH24, true)}`} value={Math.round(clamp(Math.abs(selected.changeH24) * CLASS_VOL_SCALE[assetClassOf(selected) as Exclude<AssetClass, "meme">], 2, 98))} />
                        <RiskBar label="TREND STRENGTH" value={momentum(selected)} />
                        <RiskBar label="MARKET DEPTH RISK" value={assetClassOf(selected) === "forex" ? 8 : assetClassOf(selected) === "crypto" ? 14 : 18} />
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-[#f0b90b]/30 bg-[#f0b90b]/[0.06] p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.2em] text-[#5b8def]">
                    {selVerdict === "AVOID" ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
                    AI VERDICT — {selVerdict} · MOMENTUM {momentum(selected)}/100
                  </p>
                  <p className="mt-2 break-words text-sm leading-relaxed text-[#c9d1d9]">{reasonFor(selected)}</p>
                  <button type="button" onClick={() => logIt.mutate()} disabled={logIt.isPending || !ownerView}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#f0b90b]/50 px-3.5 py-1.5 text-xs font-bold tracking-wider text-[#5b8def] transition hover:bg-[#f0b90b]/10 disabled:opacity-50">
                    <History size={13} /> SAVE VERDICT TO LOG
                  </button>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-[var(--dim)]">
                  {assetClassOf(selected) === "meme"
                    ? "Score live liquidity, pair age, buy/sell flow aur volatility se banta hai. Ye financial advice nahi hai — real trade se pehle CA, liquidity aur contract khud verify karo."
                    : `Score ${CLASS_LABEL[assetClassOf(selected)]} class risk + live volatility/trend se banta hai (${selected.dex} data). Ye financial advice nahi hai, Sir.`}
                </p>
              </>
            )}
          </section>

          {/* Order ticket + portfolio */}
          <div className="order-1 space-y-4 lg:order-3 lg:col-span-3">
            <section className="panel panel-gold panel-green rise rise-3 p-4 sm:p-5 lg:sticky lg:top-4" aria-label="Real trade panel">
              <div className="flex items-center gap-2.5">
                <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                  <Crosshair size={17} />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold leading-tight"><span className="section-index mr-2">03</span>Order Ticket</h2>
                  <p className="text-[11px] tracking-[0.16em] text-[var(--dim)]">
                    LIVE TRADE{selected ? ` · ${selected.symbol} @ REAL PRICE` : ""}
                  </p>
                </div>
              </div>
              <p className="mt-3 rounded-xl border border-[#f0b90b]/30 bg-[#f0b90b]/[0.07] px-3 py-2 text-[11px] font-bold tracking-[0.14em] text-[#5b8def]">
                {ownerView ? "REAL ASSET · REAL PRICE · LIVE FILL — WALLET ORDER WALLET SE SIGN" : "OWNER ONLY — GUEST VIEW MEIN LIVE TRADE BAND HAI"}
              </p>
              <fieldset disabled={!ownerView} className="min-w-0 disabled:opacity-50">

              <label htmlFor="amount" className="mt-4 block text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">
                AMOUNT ($) · REAL COIN
              </label>
              <div className="relative mt-1.5">
                <span className="font-mono2 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-semibold text-[#f0b90b]" aria-hidden="true">$</span>
                <input {...FIELDS.liveBuy.amountUsd} id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)}
                  aria-label="Trade amount in dollars at real price"
                  className="font-mono2 w-full rounded-xl border hairline bg-[#0e1219]/40 py-3 pl-8 pr-3.5 text-lg font-semibold outline-none focus:border-[#f0b90b]/70 focus:shadow-[0_0_0_3px_rgba(240,185,11,0.14)]" />
              </div>
              <p className="mt-2 text-[10px] font-bold tracking-[0.16em] text-[var(--dim)]">
                BALANCE ${sizingEquity.toFixed(2)} KE % SE — BALANCE BADHA TO AMOUNT BHI BADHA
              </p>
              <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                {[10, 25, 50, 75].map((v) => {
                  const amt = Math.round(Math.min(sizingCash, (sizingEquity * v) / 100) * 100) / 100;
                  return (
                    <button key={v} type="button" onClick={() => setAmount(String(amt))}
                      aria-label={`Set amount balance ka ${v} percent, ${amt.toFixed(2)} dollars`}
                      className={`font-mono2 rounded-lg px-0.5 py-1.5 text-xs font-semibold transition ${
                        Math.abs(amountNum - amt) < 0.005 && amt > 0 ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_16px_rgba(14,203,129,0.17)]" : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}>
                      {v}%
                      <span className="block text-[10px] font-semibold opacity-80">${amt.toFixed(2)}</span>
                    </button>
                  );
                })}
                <button type="button" onClick={() => setAmount(String(Math.max(Math.floor(sizingCash * 100) / 100, 1)))}
                  aria-label="Use full cash balance"
                  className="font-mono2 rounded-lg border border-[#f0b90b]/40 px-0.5 py-1.5 text-xs font-bold text-[#5b8def] transition hover:bg-[#f0b90b]/10">
                  MAX
                  <span className="block text-[10px] font-semibold opacity-80">${sizingCash.toFixed(2)}</span>
                </button>
              </div>
              {ownerView && amountNum > balance && <p className="mt-2 text-xs font-semibold text-rose-300">Cash se zyada hai (${balance.toFixed(0)} available).</p>}
              {ownerView && amountNum <= 0 && <p className="mt-2 text-xs font-semibold text-rose-300">Amount $0 se upar daalo.</p>}

              <label htmlFor="riskpct" className="mt-5 flex justify-between text-[11px] font-bold tracking-[0.2em] text-[var(--dim)]">
                <span className="inline-flex items-center gap-1.5"><Gauge size={13} /> RISK PER TRADE</span>
                <span className="font-mono2 text-sm tracking-normal text-[#5b8def]">{riskPct}%</span>
              </label>
              <input id="riskpct" type="range" min={1} max={10} step={1} value={riskPct}
                onChange={(e) => setRiskPct(Number(e.target.value))} aria-label="Risk per trade percent"
                className="mt-2.5 w-full" />
              <div className="font-mono2 -mt-0.5 flex justify-between text-[10px] text-[var(--dim)]" aria-hidden="true">
                <span>1% SAFE</span><span>5%</span><span>10% AGGRESSIVE</span>
              </div>

              {selected && (
                <dl className="font-mono2 mt-4 space-y-2 border-t hairline pt-4 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--dim)]">Est. quantity</dt>
                    <dd className="truncate font-semibold">{amountNum > 0 ? (amountNum / selected.priceUsd).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "0"} {selected.symbol}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--dim)]">Entry (live)</dt>
                    <dd className="font-semibold">{fmtTokPrice(selected)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--dim)]">Stop-loss (−{stopPct}%)</dt>
                    <dd className="font-semibold text-rose-300">{fmtTokPrice(selected, selected.priceUsd * (1 - stopPct / 100))}</dd>
                  </div>
                  {ownerView && (<>
                  <div className="flex justify-between">
                    <dt className="text-[var(--dim)]">Max risk amount</dt>
                    <dd className="font-semibold">${(equity * (riskPct / 100)).toFixed(0)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[var(--dim)]">Suggested size</dt>
                    <dd>
                      <button type="button" onClick={() => setAmount(String(Math.max(suggested, 1)))}
                        className="font-semibold text-[#5b8def] underline decoration-[#f0b90b]/50 underline-offset-2"
                        aria-label={`Use suggested size ${suggested} dollars`}>
                        ${suggested.toLocaleString()}
                      </button>
                    </dd>
                  </div>
                  </>)}
                </dl>
              )}

              <button type="button" disabled={!selected || buy.isPending || amountNum <= 0 || amountNum > balance}
                onClick={() => buy.mutate()} aria-label={selected ? `Buy ${selected.symbol} at real live price` : "Buy at real price"}
                className="btn-gold font-display mt-5 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-[15px] font-extrabold tracking-wide disabled:opacity-40">
                <Zap size={17} /> BUY {selected?.symbol ?? ""}{amountNum > 0 ? ` · $${amountNum.toLocaleString()}` : ""} · REAL PRICE
              </button>
              {selected && held && (
                <>
                  <button type="button" disabled={sell.isPending}
                    onClick={() => sell.mutate({ address: held.address, chain: held.chain, symbol: held.symbol, avgPrice: held.avgPrice })}
                    aria-label={`Sell all ${selected.symbol} at real price`}
                    className="font-display mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-400/50 bg-rose-400/10 px-4 py-3 font-extrabold tracking-wide text-rose-200 transition hover:bg-rose-400/15 disabled:opacity-40">
                    SELL ALL {selected.symbol} · REAL PRICE
                  </button>
                  <p className="font-mono2 mt-2.5 text-center text-xs text-[var(--dim)]">
                    Holding {held.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })} @ avg {fmtPosPrice(held.chain, held.avgPrice)}
                  </p>
                </>
              )}
              </fieldset>
              {selected && wallet?.connected && walletBudgetUsd > 0 && (() => {
                const link = tradeLinks(selected, { amountUsd: walletBudgetUsd, ethPrice, walletKind: wallet.kind })[0];
                return link ? (
                  <a href={link.href} target="_blank" rel="noopener noreferrer"
                    aria-label={`Wallet balance se ${selected.symbol} trade karo ${walletBudgetUsd.toFixed(2)} dollars (opens in new tab)`}
                    className="font-display mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0ecb81] px-4 py-3.5 text-[15px] font-extrabold tracking-wide text-emerald-950 shadow-[0_0_24px_rgba(14,203,129,0.15)] transition hover:brightness-110">
                    <Wallet size={17} /> WALLET SE TRADE · ${walletBudgetUsd.toFixed(2)} ({walletPct}%)
                  </a>
                ) : null;
              })()}
              {selected && !wallet && (
                <button type="button"
                  onClick={() => document.getElementById("wallet-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  aria-label="Real wallet connect karo balance se trade ke liye"
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-400/50 bg-emerald-400/10 px-4 py-3 text-sm font-extrabold tracking-wide text-emerald-200 transition hover:bg-emerald-400/20">
                  <Wallet size={16} /> WALLET CONNECT KARO — BALANCE SE TRADE
                </button>
              )}
            </section>

            <section className="panel panel-amber rise rise-4 p-4 sm:p-5" aria-label="Live portfolio">
              <div className="flex items-center gap-2.5">
                <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                  <Wallet size={17} />
                </span>
                <h2 className="font-display text-base font-bold"><span className="section-index mr-2">04</span>Real-Time Portfolio</h2>
                <span className="font-mono2 ml-auto text-xs text-[var(--dim)]">
                  {ownerView ? `${positions.length} open${positions.some((p) => p.address) ? " · live value" : ""}` : "owner only"}
                </span>
              </div>
              {!ownerView ? (
                <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                  Live portfolio sirf owner ko dikhta hai. Guest view mein live scanner, CA copy
                  aur Jupiter / Uniswap links use karo.
                </p>
              ) : state.isPending ? (
                <p className="mt-3 text-sm text-[var(--dim)]">Trading account load ho raha hai…</p>
              ) : positions.length === 0 ? (
                <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                  Koi open position nahi, Sir. Scanner se real coin chuno, CA verify karo,
                  phir real price par buy karo — $20 real challenge se start hai, ya upar AI ko trade lene do.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {positions.map((p) => {
                    const now = priceOfPos(p.chain, p.address, p.avgPrice);
                    const value = p.quantity * now;
                    const diff = value - p.costUsd;
                    const diffPct = p.costUsd > 0 ? (diff / p.costUsd) * 100 : 0;
                    return (
                      <li key={`${p.chain}-${p.address}-${p.symbol}`} className="rounded-2xl border hairline bg-[#0e1219]/25 p-3">
                        <div className="flex items-center gap-2">
                          <span className="font-display font-bold text-[#fcd535]">{p.symbol}</span>
                          {p.address ? (
                            <span className="text-[10px] font-semibold tracking-[0.14em] text-[var(--dim)]">{chainLabel(p.chain).toUpperCase()}</span>
                          ) : (
                            <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-px text-[9px] font-bold tracking-[0.12em] text-amber-300">
                              PURANA ENTRY · CA NAHI
                            </span>
                          )}
                          <span className="font-mono2 ml-auto text-sm font-semibold"><TweenMoney value={value} /></span>
                          <span className={`font-mono2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            diff >= 0 ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300"}`}>
                            <TweenMoney value={diff} signed /> (<TweenPct value={diffPct} />)
                          </span>
                        </div>
                        {p.address && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            {isMemeChain(p.chain)
                              ? <CopyCa address={p.address} symbol={p.symbol} />
                              : (
                                <span className="rounded-md border border-blue-400/40 bg-blue-400/10 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.1em] text-blue-200">
                                  {CLASS_LABEL[classOfChain(p.chain)]}
                                </span>
                              )}
                            <ChartButton symbol={p.symbol} compact
                              onClick={() => void openChartByAddress(p.address, p.symbol, p.chain)} />
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="font-mono2 text-[11px] text-[var(--dim)]">
                            {p.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })} @ avg {fmtPosPrice(p.chain, p.avgPrice)}
                            {p.address
                              ? (priceMap.has(keyOf(p.chain, p.address))
                                  ? ` · live ${fmtPosPrice(p.chain, now)}`
                                  : " · live price nahi mila — avg par valued")
                              : " · entry price par valued (live nahi)"}
                          </span>
                          <button type="button" disabled={sell.isPending}
                            onClick={() => sell.mutate({ address: p.address, chain: p.chain, symbol: p.symbol, avgPrice: p.avgPrice })}
                            aria-label={`Sell position ${p.symbol} at real price`}
                            className="ml-auto shrink-0 whitespace-nowrap rounded-full border border-rose-400/50 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-rose-200 transition hover:bg-rose-400/10 disabled:opacity-40">
                            SELL
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {ownerView && (<div className="mt-4 border-t hairline pt-3.5">
                {confirmReset ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#5b8def]">Account $20 par reset aur log clear?</span>
                    <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending}
                      className="rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">YES, RESET</button>
                    <button type="button" onClick={() => setConfirmReset(false)}
                      className="rounded-full border hairline px-3.5 py-1.5 text-xs font-bold">Cancel</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[var(--dim)] transition hover:text-[#5b8def]">
                    <RotateCcw size={13} /> RESET $20 ACCOUNT
                  </button>
                )}
              </div>)}
            </section>
          </div>
        </div>

        {/* Decision log + trades */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <section className="panel panel-violet rise rise-4 p-4 sm:p-5" aria-label="AI decision log">
            <div className="flex items-center gap-2.5">
              <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                <Sparkles size={17} />
              </span>
              <h2 className="font-display text-base font-bold"><span className="section-index mr-2">05</span>AI Decision Log</h2>
              <span className="ml-auto text-xs font-semibold text-[var(--dim)]">{ownerView ? `${state.data?.decisions.length ?? 0} entries` : "owner only"}</span>
            </div>
            {!ownerView ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                Decision log sirf owner ko dikhta hai, Sir.
              </p>
            ) : (state.data?.decisions.length ?? 0) === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                Abhi kuch log nahi. Risk engine se AI verdict save karo ya live trade karo —
                har decision CA ke saath yahan record hoga.
              </p>
            ) : (
              <ul className="thin-scroll mt-4 max-h-80 space-y-2 overflow-y-auto pr-1.5">
                {state.data!.decisions.map((d) => (
                  <li key={d.id} className="log-in rounded-2xl border hairline bg-[#0e1219]/25 p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold">{d.symbol}</span>
                      <span className={`rounded-full border px-2 py-px text-[10px] font-bold tracking-[0.12em] ${
                        d.verdict.includes("BUY") ? verdictStyle.BUY
                        : d.verdict.includes("SELL") || d.verdict === "AVOID" ? verdictStyle.AVOID
                        : verdictStyle.WATCH}`}>{realWording(d.verdict)}</span>
                      <span className="font-mono2 text-[11px] text-[var(--dim)]">risk {d.riskScore}/100</span>
                      <span className="ml-auto text-[11px] text-[var(--dim)]">
                        {new Date(d.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="mt-1.5 break-words text-sm leading-relaxed text-[#cbd5e1]">{realWording(d.reason)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel panel-blue rise rise-4 p-4 sm:p-5" aria-label="Live trade history">
            <div className="flex items-center gap-2.5">
              <span className="icon-medal flex h-9 w-9 items-center justify-center rounded-full border border-[#f0b90b]/40 text-[#5b8def]">
                <Activity size={17} />
              </span>
              <h2 className="font-display text-base font-bold"><span className="section-index mr-2">06</span>Live Trade History</h2>
              <span className="ml-auto text-xs font-semibold text-[var(--dim)]">real price fills · CA ke saath</span>
            </div>
            {!ownerView ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                Live trade history sirf owner ko dikhti hai, Sir.
              </p>
            ) : (state.data?.trades.length ?? 0) === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
                Abhi koi trade nahi. Tumhare real-price fills CA ke saath yahan dikhenge.
              </p>
            ) : (
              <ul className="thin-scroll mt-4 max-h-80 space-y-1.5 overflow-y-auto pr-1.5">
                {state.data!.trades.map((t) => (
                  <li key={t.id} className="log-in rounded-xl border hairline bg-[#0e1219]/25 px-3.5 py-2.5">
                    <div className="font-mono2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                      <span className={`rounded-full px-2 py-px text-[10px] font-bold tracking-[0.12em] ${
                        t.side === "BUY" ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300"}`}>{t.side}</span>
                      <span className="font-semibold text-[#eaecef]">{t.symbol}</span>
                      <span>${t.amountUsd.toFixed(2)}</span>
                      <span className="text-[var(--dim)]">@ {fmtPosPrice(t.chain, t.price)}</span>
                      <span className="ml-auto text-[var(--dim)]">
                        {new Date(t.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    {t.address && isMemeChain(t.chain) && <div className="mt-1.5"><CopyCa address={t.address} symbol={t.symbol} /></div>}
                    {t.address && !isMemeChain(t.chain) && (
                      <div className="mt-1.5">
                        <span className="rounded-md border border-blue-400/40 bg-blue-400/10 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.1em] text-blue-200">
                          {CLASS_LABEL[classOfChain(t.chain)]}
                        </span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <footer className="rainbow-frame mt-6 rounded-[var(--radius)] px-5 py-4 text-center text-xs leading-relaxed text-[#98a2b3]">
          <strong className="tracking-[0.14em]">REAL DATA · MEME · CRYPTO · FOREX · COMMODITY · REAL WALLET.</strong>{" "}
          Meme prices + CA DexScreener se, crypto coins Kraken se, forex pairs + commodities
          (gold, silver, oil) Yahoo Finance se live aate hain
          {updatedAt ? ` (last update ${updatedAt})` : ""}. Wallet connect (Phantom/MetaMask) se balance
          live dikhta hai aur AI usi balance ke % se trade size banata hai — par final sign hamesha
          tum wallet mein karoge, terminal keys ya paisa kabhi nahi rakhta. $20 challenge fills real
          live price par ledger mein record hote hain. Ye financial advice nahi hai — meme coins mein
          poora paisa doob sakta hai, utna hi lagao jitna khone ki taakat ho.
        </footer>
        {/* RIGHT SIDE CHART PANEL — coin click karte hi yahi khulta hai,
            page upar scroll nahi hota. Doosra coin click = chart yahi badlega. */}
        {sideChartOpen && selected && (
          <aside role="complementary" aria-label={`${selected.symbol} chart right side panel`}
            className="side-chart-in fixed inset-y-0 right-0 z-[60] flex w-[min(560px,100vw)] flex-col border-l border-blue-400/50 bg-[#0b0e13]/[0.98] shadow-[-28px_0_70px_rgba(0,0,0,0.25),-2px_0_32px_rgba(91,141,239,0.22)] backdrop-blur">
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3.5 pb-safe pt-[max(0.875rem,env(safe-area-inset-top))] sm:px-5">
              <div className="flex items-center gap-2">
                <p className="inline-flex items-center gap-1.5 text-[10px] font-extrabold tracking-[0.18em] text-[#5b8def] sm:text-[11px]">
                  <ChartCandlestick size={14} /> RIGHT SIDE CHART · PAGE UPAR NAHI JAYEGA
                </p>
                <button type="button" onClick={() => setSideChartOpen(false)}
                  aria-label="Close right side chart panel"
                  className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rose-400/50 bg-rose-400/10 text-rose-200 transition hover:bg-rose-400/25">
                  <X size={17} />
                </button>
              </div>
              {tradedTokens.length > 0 && (
                <div className="mt-3">
                  <AutoChartStatus
                    on={autoSpotlight}
                    secsLeft={autoSecsLeft}
                    total={tradedTokens.length}
                    index={Math.max(autoChartIndex, 0)}
                    currentSymbol={selected.symbol}
                    nextSymbol={autoNextToken?.symbol ?? "—"}
                    waitSecs={autoWaitSecs}
                  />
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-[10px] font-extrabold tracking-wide"
                    style={{ color: selHue, borderColor: `${selHue}99`, background: `radial-gradient(circle at 32% 28%, ${selHue}40, ${selHue}10 65%)`, boxShadow: `0 0 22px ${selHue}44` }}>
                    {selected.symbol.slice(0, 4)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-display truncate text-lg font-bold leading-tight">{selected.name}</p>
                    <p className="text-xs tracking-[0.14em] text-[var(--dim)]">
                      {selected.symbol} · {assetClassOf(selected) === "meme" ? chainLabel(selected.chain).toUpperCase() : CLASS_LABEL[assetClassOf(selected)]} · {selected.dex.toUpperCase()}
                    </p>
                  </div>
                </div>
                <div className="ml-auto text-right">
                  <p className={`price-flash font-mono2 text-2xl font-semibold leading-tight ${selectedLive.dir === "up" ? "flash-up" : selectedLive.dir === "down" ? "flash-down" : ""}`}>{fmtTokPrice(selected, selectedLivePrice)}</p>
                  <p className={`font-mono2 text-xs font-semibold ${selected.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {selected.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(selected.changeH24))} / 24H · LIVE HAR 3s{selectedLive.ticks > 0 ? ` · ${selectedLive.ticks} TICKS` : ""}
                  </p>
                  {staleMarketLabel(selected) && (
                    <p className="mt-1 inline-block rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[10px] font-bold tracking-[0.1em] text-amber-300">
                      {staleMarketLabel(selected)}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3">
                {assetClassOf(selected) === "meme"
                  ? <CopyCa address={selected.address} symbol={selected.symbol} full />
                  : <PairChip token={selected} />}
              </div>

              <div className="mt-3">
                <InlineCoinChart token={selected} trade={chartTrade} />
              </div>

              {/* Chart ke saath live trade box — entry/SL/TP/P&L details */}
              <div className="mt-3">
                <ChartTradeBox
                  token={selected}
                  pos={chartPos}
                  livePrice={chartPos ? chartPosLive : selectedLivePrice}
                  hasLive={!!chartPos && priceMap.has(keyOf(chartPos.chain, chartPos.address))}
                  buyTime={chartBuyTime}
                  closing={sell.isPending}
                  onCloseTrade={chartPos ? () => sell.mutate({
                    address: chartPos.address, chain: chartPos.chain,
                    symbol: chartPos.symbol, avgPrice: chartPos.avgPrice,
                  }) : undefined}
                />
              </div>

              {universeTokens.length > 1 && (
                <div className="mt-4">
                  <p className="text-[10px] font-extrabold tracking-[0.18em] text-[#f0b90b]">
                    DOOSRA ASSET CHUNO — CHART YAHI RIGHT SIDE MEIN BADLEGA
                  </p>
                  <div className="thin-scroll mt-2 flex gap-1.5 overflow-x-auto pb-1.5" role="group" aria-label="Asset choose karo right side chart ke liye">
                    {universeTokens.slice(0, 24).map((t) => {
                      const active = tokenKey(t) === tokenKey(selected);
                      return (
                        <button key={`${t.chain}-${t.address}`} type="button" onClick={() => pick(t)}
                          aria-pressed={active}
                          aria-label={`Show ${t.symbol} chart in right side panel`}
                          className={`font-mono2 shrink-0 rounded-full px-3 py-2 text-[11px] font-extrabold tracking-wide transition ${
                            active
                              ? "bg-[#f0b90b] text-[#1a1405] shadow-[0_0_16px_rgba(91,141,239,0.19)]"
                              : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}
                          style={active ? undefined : { borderLeft: `3px solid ${hueOf(t)}` }}>
                          {t.symbol}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-3 grid grid-cols-4 gap-2 border-t hairline pt-3.5 text-center">
                {(assetClassOf(selected) === "meme"
                  ? [
                      ["LIQUIDITY", `$${fmtK(selected.liquidityUsd)}`],
                      ["VOLUME 24H", `$${fmtK(selected.volumeH24)}`],
                      ["MARKET CAP", selected.marketCap > 0 ? `$${fmtK(selected.marketCap)}` : `$${fmtK(selected.fdv)} FDV`],
                      ["PAIR AGE", fmtAge(selected)],
                    ]
                  : [
                      ["ASSET CLASS", CLASS_LABEL[assetClassOf(selected)]],
                      ["LIVE SOURCE", selected.dex],
                      ["24H CHANGE", fmtPct(selected.changeH24, true)],
                      ["AI PLAN", `SL −${planFor(selected.chain).stop}% · TP +${planFor(selected.chain).target}%`],
                    ]
                ).map(([label, value]) => (
                  <div key={label}>
                    <p className="whitespace-nowrap text-[9px] font-bold tracking-[0.1em] text-[var(--dim)] sm:text-[10px]">{label}</p>
                    <p className="font-mono2 mt-1 truncate text-sm font-semibold">{value}</p>
                  </div>
                ))}
              </div>

              <div className="mb-5 mt-4 flex flex-wrap gap-2 border-t hairline pt-4">
                <button type="button" onClick={() => setChartToken(selected)}
                  aria-label={`See full ${selected.symbol} coin chart`}
                  className="btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide">
                  <ChartCandlestick size={15} /> FULL CHART DEKHO
                </button>
                {assetClassOf(selected) === "meme" && !savedAddrs.has(tokenKey(selected)) && (
                  <button type="button" disabled={addCoin.isPending}
                    onClick={() => addCoin.mutate(selected.address)}
                    aria-label={`Add ${selected.symbol} contract to My Coins from chart panel`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-3.5 py-2.5 text-xs font-extrabold tracking-wide text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50">
                    <Plus size={14} /> MY COINS MEIN ADD
                  </button>
                )}
                {tradeLinks(selected, { amountUsd: walletBudgetUsd > 0 ? walletBudgetUsd : undefined, ethPrice, walletKind: wallet?.kind ?? null }).map((l) => (
                  <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer"
                    aria-label={`${l.label} for ${selected.symbol} from chart panel (opens in new tab)`}
                    className={l.primary
                      ? "btn-gold font-display inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold tracking-wide"
                      : "inline-flex items-center gap-1.5 rounded-xl border border-[#f0b90b]/40 px-3.5 py-2.5 text-xs font-bold tracking-wide text-[#5b8def] transition hover:bg-[#f0b90b]/10"}>
                    {l.label} <ExternalLink size={13} />
                  </a>
                ))}
              </div>
            </div>
          </aside>
        )}
        {chartToken && (
          <ChartSheet
            token={chartToken}
            saved={savedAddrs.has(tokenKey(chartToken))}
            pos={positions.find((p) => keyOf(p.chain, p.address) === tokenKey(chartToken))}
            closing={sell.isPending}
            onClose={() => setChartToken(null)}
            onSelect={(t) => pick(t)}
            onAdd={(t) => addCoin.mutate(t.address)}
            onCloseTrade={(() => {
              const p = positions.find((x) => keyOf(x.chain, x.address) === tokenKey(chartToken));
              return p ? () => {
                sell.mutate({ address: p.address, chain: p.chain, symbol: p.symbol, avgPrice: p.avgPrice });
                setChartToken(null);
              } : undefined;
            })()}
          />
        )}
        {/* ===== YOUTUBE STREAM MODE =====
            Streamer ke hisaab se check karke banaya: bada chart (1M default)
            jo set wait (10-30s, upar fixed bar se) par agle TRADED coin par khud badalta hai, side mein
            trending coins, bada equity/P&L jo phone par bhi padha jaye, AI
            picks + open trades ek screen par, audience hook banner, aur
            wallet address/CA bilkul hidden — stream par private cheez nahi. */}
        {streamMode && (
          <div role="dialog" aria-modal="true" aria-label="YouTube live stream mode"
            className="fixed inset-0 z-[80] overflow-y-auto bg-[#0b0e13] lg:overflow-hidden"
            style={{ backgroundImage: "radial-gradient(1100px 540px at 88% -12%, rgba(240,185,11,0.22), transparent 62%), radial-gradient(900px 500px at -12% 24%, rgba(91,141,239,0.18), transparent 60%), radial-gradient(900px 560px at 55% 112%, rgba(14,203,129,0.13), transparent 62%), linear-gradient(180deg,#11161f 0%,#0b0e13 380px)" }}>
            {/* FULL PAGE stream: poori screen width, side khaali nahi */}
            <div className="w-full px-2 pb-safe pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-3 xl:px-4 lg:flex lg:h-dvh lg:flex-col lg:pb-3">
              {/* Broadcast top bar — phone par scroll mein bhi upar chipka
                  rehta hai, taaki AUTO CHART ON/OFF hamesha haath mein ho */}
              <div className="sticky top-[max(0.5rem,env(safe-area-inset-top))] z-20 -mx-2 flex flex-wrap items-center gap-x-3 gap-y-2 bg-[#0b0e13]/85 px-2 py-2 backdrop-blur sm:-mx-3 sm:px-3 xl:-mx-4 xl:px-4 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
                <span className="live-badge inline-flex items-center gap-2 rounded-full bg-[#f6465d] px-4 py-2 text-sm font-extrabold tracking-[0.2em] text-white shadow-[0_0_28px_rgba(246,70,93,0.21)]">
                  <span className="heartbeat inline-block h-2.5 w-2.5 rounded-full bg-white" aria-hidden="true" />
                  LIVE
                </span>
                <div className="min-w-0">
                  <h2 className="font-display whitespace-nowrap text-xl font-extrabold leading-none min-[460px]:text-2xl sm:text-3xl">
                    AI TRADING <span className="gold-text">LIVE</span>
                  </h2>
                  <p className="mt-1 hidden text-[11px] font-extrabold tracking-[0.22em] text-[var(--dim)] 2xl:block">
                    {`AAJ $${dailyStart.toFixed(2)} SE TARGET $${dailyTarget}? ROZ 12AM NAYA TARGET UNLOCK — AI KHUD TRADE KAR RAHA HAI`}
                  </p>
                </div>
                <StreamSessionTimer />
                <span className="hidden 2xl:inline-flex"><LiveClock /></span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-extrabold tracking-[0.12em] text-emerald-300 sm:text-xs lg:hidden"
                  aria-label="Wallet address stream par hidden hai">
                  <EyeOff size={14} /> WALLET HIDDEN · STREAM SAFE
                  {wallet ? ` · ${wallet.network.toUpperCase()}${wallet.balance !== null ? ` ${wallet.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${wallet.nativeSymbol}` : ""}` : ""}
                </span>
                {/* Stream par bhi wahi EK fixed control — top bar mein,
                    scroll kiye bina AUTO CHART ON/OFF + 10-30s wait */}
                <AutoChartControl
                  on={autoSpotlight}
                  waitSecs={autoWaitSecs}
                  secsLeft={autoSecsLeft}
                  total={tradedTokens.length}
                  nextSymbol={autoNextToken?.symbol ?? "—"}
                  onToggle={toggleAutoChart}
                  onWaitChange={changeAutoWait}
                />
                {/* Stream par bhi wahi music control — interesting
                    copyright-free tracks, audience ko naam bhi dikhta hai */}
                <MusicControl
                  on={musicOn}
                  volume={musicVolume}
                  mode={musicMode}
                  nowPlaying={musicTrackById(nowPlayingId)}
                  onToggle={toggleMusic}
                  onVolume={changeMusicVolume}
                  onModeChange={selectMusicMode}
                  onTestTone={() => playTradeTone(musicVolume)}
                />
                {/* RE-CLICKABLE alert stream par bhi: band ho gaya alert
                    yahan se baar-baar phir khulta hai (CA hidden rehta hai) */}
                {lastAlert && !alertToast && (
                  <button type="button" onClick={() => reopenAlert(lastAlert)}
                    aria-label={`Stream par last alert ${lastAlert.name} ${lastAlert.symbol} phir kholo — baar-baar click kar sakte ho`}
                    className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-amber-400/70 bg-amber-400/15 px-3.5 py-2 text-xs font-extrabold tracking-[0.1em] text-amber-100 transition hover:bg-amber-400/25">
                    <BellRing size={14} className="shrink-0" />
                    <span className="max-w-[220px] truncate">↻ LAST ALERT PHIR KHOLO: {lastAlert.symbol}</span>
                  </button>
                )}
                <button type="button" onClick={() => { setStreamMode(false); setStreamConfirm(false); }}
                  aria-label="Stream mode band karo"
                  className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-400/10 px-4 py-2 text-xs font-extrabold tracking-[0.14em] text-rose-200 transition hover:bg-rose-400/25">
                  <X size={15} /> EXIT STREAM
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2 lg:hidden">
                <ClassChips universe={universe} onChange={handleUniverse} labelPrefix="Stream" />
                <div className="min-w-[280px] flex-1">
                <AutoChartStatus
                  on={autoSpotlight}
                  secsLeft={autoSecsLeft}
                  total={tradedTokens.length}
                  index={Math.max(autoChartIndex, 0)}
                  currentSymbol={selected?.symbol ?? "—"}
                  nextSymbol={autoNextToken?.symbol ?? "—"}
                  waitSecs={autoWaitSecs}
                />
                </div>
              </div>

              {tradeEvent && (
                <TradeEventBanner key={`stream-${tradeEvent.id}`} event={tradeEvent} onClose={() => setTradeEvent(null)} onOpen={tradeEvent.coin || tradeEvent.address ? () => reopenTradeEvent(tradeEvent) : undefined} />
              )}

              {/* STEP 1 — 1 BOX: balance + live traded coin ek jagah */}
              <OneBox
                stream
                ownerView={ownerView}
                equity={equity}
                pnl={dayPnl}
                balance={balance}
                invested={investedTotal}
                positionsValue={positionsValue}
                targetPct={targetPct}
                daily={daily}
                walletLabel={wallet
                  ? `WALLET ${wallet.network.toUpperCase()}${wallet.balance !== null ? ` · ${wallet.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${wallet.nativeSymbol}` : ""}${walletUsd !== null ? ` ≈ $${walletUsd.toFixed(2)}` : ""} · ADDRESS HIDDEN`
                  : "WALLET CONNECT NAHI — $20 CHALLENGE LIVE HAI · STREAM SAFE"}
                recordLabel={`RECORD: ${closedStats.buys} BUY · ${closedStats.sells} SELL${closedStats.sells > 0 ? ` · ${closedStats.wins} WIN / ${closedStats.losses} LOSS · CLOSED P&L ${closedStats.realized >= 0 ? "+" : "−"}$${Math.abs(closedStats.realized).toFixed(2)}` : ""} · MOOD ${moodLabel} ${moodPct}%`}
          sizingLabel={sizeMode === "auto"
            ? `NEXT TRADE SIZE: BALANCE $${sizingEquity.toFixed(2)} KA ${balancePct}% = $${challengeBudget.toFixed(2)} ($${(challengeBudget / coinCount).toFixed(2)}/COIN)${challengeBudget < challengeBudgetRaw ? ` · CASH CAP (SIZE $${challengeBudgetRaw.toFixed(2)})` : ""} — BALANCE BADHEGA, TRADE AMOUNT BHI BADHEGA`
            : `NEXT TRADE SIZE: FIXED $${aiAmount} ($${perCoinBudget.toFixed(2)}/COIN)`}
          items={oneBoxItems}
                nextPicks={nextWaitingPicks}
                status={streamStatus}
                chartKey={selected ? tokenKey(selected) : ""}
                closing={sell.isPending}
                onPickCoin={(t) => pick(t)}
                onExitRotate={exitAndRotate}
              />

              <div className="mt-3 lg:min-h-0 lg:flex-1 lg:overflow-hidden grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
                {/* Left: bada LIVE BALANCE (sticky — right trades scroll
                    karne par bhi left blank nahi hoga, balance dikhta
                    rahega) + uske neeche bada chart */}
                <div className="flex min-w-0 flex-col lg:col-span-8 lg:min-h-0">
                  <p className="mb-2 shrink-0 text-xs font-extrabold tracking-[0.2em] text-emerald-300 sm:text-sm">
                    STEP 2 · LIVE CHART — TRADED COIN AUTO GHUMTA HAI · ENTRY / SL / TP LINES CHART PAR
                  </p>
                  {selected ? (
                    <>
                      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                        <div className="min-w-0">
                          <p className="font-display break-words text-3xl font-extrabold leading-tight sm:text-4xl" style={{ color: selHue }}>
                            {selected.name}
                            <span className="ml-2 align-middle text-base font-bold text-[var(--dim)] sm:text-lg">({selected.symbol})</span>
                          </p>
                          <p className="text-[11px] font-extrabold tracking-[0.18em] text-[var(--dim)] sm:text-xs">
                            {assetClassOf(selected) === "meme" ? chainLabel(selected.chain).toUpperCase() : CLASS_LABEL[assetClassOf(selected)]} · {selected.dex.toUpperCase()} LIVE
                            {chartPos
                              ? ` · AI NE $${chartPos.costUsd.toFixed(2)} LAGAYA · ENTRY ${fmtPosPrice(chartPos.chain, chartPos.avgPrice)}`
                              : tradedTokens.length > 0 ? " · MANUAL COIN — AUTO ON KARNE PAR TRADED COIN GHUMEGA" : ` · TRADE HOTE HI YE CHART AUTO ${autoWaitSecs}s CHALEGA`}
                          </p>
                        </div>
                        <div className="ml-auto text-right">
                          <p className={`price-flash font-mono2 text-3xl font-extrabold leading-none sm:text-4xl ${selectedLive.dir === "up" ? "flash-up" : selectedLive.dir === "down" ? "flash-down" : ""}`}>
                            {fmtTokPrice(selected, selectedLivePrice)}
                          </p>
                          {chartPos ? (
                            <p className={`font-mono2 mt-1 text-base font-extrabold sm:text-2xl ${chartPosDiff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                              {chartPosDiff >= 0 ? "▲" : "▼"} LIVE P&amp;L <TweenMoney value={chartPosDiff} signed /> (<TweenPct value={chartPosDiffPct} />)
                              <span className="ml-2 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-0.5 text-xs text-emerald-200 sm:text-sm">
                                TRADED COIN {Math.max(autoChartIndex, 0) + 1}/{tradedTokens.length}
                              </span>
                            </p>
                          ) : (
                            <p className={`font-mono2 mt-1 text-sm font-extrabold sm:text-lg ${selected.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                              {selected.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(selected.changeH24))} / 24H
                              <span className="ml-2 rounded-full border border-amber-400/50 bg-amber-400/10 px-2.5 py-0.5 text-xs text-amber-200 sm:text-sm">
                                AI SCORE {aiScore(selected)}/100 · {verdict(selected)}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 lg:min-h-0 lg:flex-1">
                        <InlineCoinChart token={selected} defaultTf="1m" big fill trade={chartTrade} />
                      </div>
                      {spotlightTokens.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Stream traded coin choose karo, click par auto chart rukega">
                          <span className="text-[11px] font-extrabold tracking-[0.16em] text-emerald-300 sm:text-xs">
                            TRADED COIN ROTATION:
                          </span>
                          {spotlightTokens.map((t, i) => {
                            const active = tokenKey(t) === tokenKey(selected);
                            const pos = positions.find((p) => keyOf(p.chain, p.address) === tokenKey(t));
                            const diffPct = pos && pos.avgPrice > 0
                              ? ((priceOfPos(pos.chain, pos.address, pos.avgPrice) - pos.avgPrice) / pos.avgPrice) * 100 : 0;
                            return (
                              <button key={`stream-${t.chain}-${t.address}`} type="button"
                                onClick={() => pick(t)}
                                aria-pressed={active}
                                aria-label={`Stream chart par traded coin ${i + 1} ${t.symbol} dikhao, live profit loss ${diffPct.toFixed(1)} percent`}
                                className={`font-mono2 rounded-full px-4 py-2.5 text-sm font-extrabold tracking-wide transition sm:text-base ${
                                  active
                                    ? "bg-[#0ecb81] text-emerald-950 shadow-[0_0_22px_rgba(14,203,129,0.21)]"
                                    : "border hairline text-[var(--dim)] hover:text-[#eaecef]"}`}
                                style={active ? undefined : { borderLeft: `4px solid ${hueOf(t)}` }}>
                                {i + 1}. {t.symbol}
                                <span className={active ? "ml-1.5" : diffPct >= 0 ? "ml-1.5 text-emerald-300" : "ml-1.5 text-rose-300"}>
                                  {fmtPct(diffPct, true)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="rounded-2xl border hairline p-6 text-center text-lg font-bold">
                      Live market load ho raha hai, Sir…
                    </p>
                  )}
                  <p role="status" className="font-mono2 mt-2.5 shrink-0 rounded-xl border border-amber-400/35 bg-amber-400/[0.06] px-3 py-2.5 text-center text-xs font-extrabold tracking-[0.1em] text-amber-200 sm:text-sm">
                    {positions.length > 0
                      ? autoSpotlight && tradedTokens.length > 1
                        ? `⏳ AUDIENCE WAIT KARO — NEXT TRADED COIN CHART PAR: ${autoNextToken?.name ?? "—"} (${autoNextToken?.symbol ?? "—"}) · ${autoSecsLeft}s MEIN`
                        : `⏳ AUDIENCE WAIT & WATCH — ${positions.map((pos) => `${pos.name} (${pos.symbol})`).join(" + ")} LIVE HAI, TP/SL/TIME EXIT PAR AI KHUD ACTION LEGA`
                      : nextWaitingPicks.length > 0
                        ? `⏳ NEXT VERIFIED TRADE WAITING: ${nextWaitingPicks.map(({ t }) => `${t.name} (${t.symbol})`).join(" + ")} — COMMENT MEIN BATAO, YES YA NO?`
                        : "⏳ AI RESEARCH + POST VERIFY CHAL RAHA HAI — REAL POST MILTE HI TRADE LIVE HOGA, WAIT KARO"}
                  </p>
                </div>

                {/* Right: chart side live trade box, equity, AI picks, open trades */}
                <div className="thin-scroll space-y-4 lg:col-span-4 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1.5">
                  {selected && (
                    <ChartTradeBox
                      token={selected}
                      pos={chartPos}
                      livePrice={chartPos ? chartPosLive : selectedLivePrice}
                      hasLive={!!chartPos && priceMap.has(keyOf(chartPos.chain, chartPos.address))}
                      buyTime={chartBuyTime}
                      big
                      streamSafe
                    />
                  )}
                  <section className="panel panel-cyan p-4 sm:p-5" aria-label="Stream AI research top live candidates auto pick">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold tracking-[0.2em] text-[#5b8def] sm:text-sm">
                      <BrainCircuit size={16} /> STEP 3 · AI RESEARCH — TOP LIVE CANDIDATES · AUTO PICK {coinCount}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[var(--dim)] sm:text-xs">
                      Har coin pehle POST VERIFY hota hai — REAL post / verified source par hi AI trade lega,
                      FAKE RISK wala block. Audience: comment mein batao, kaunsa coin next?
                    </p>
                    {aiCandidates.length === 0 ? (
                      <p className="mt-3 text-sm font-semibold text-[var(--dim)] sm:text-base">
                        AI scan + post verify chal raha hai — verified pick milte hi yahan dikhega.
                      </p>
                    ) : (
                      <ol className="mt-3 space-y-2.5">
                        {aiCandidates.map((t, i) => {
                          const pickIdx = aiPicks.findIndex((x) => tokenKey(x) === tokenKey(t));
                          return (
                            <li key={`stream-pick-${t.chain}-${t.address}`}>
                              <button type="button" onClick={() => { pick(t); setAutoSpotlight(false); }}
                                aria-label={`Stream par AI candidate ${t.name} ${t.symbol} ka chart dikhao, ${verifyOf(t).label}`}
                                className={`w-full rounded-2xl border p-3 text-left transition ${pickIdx >= 0 ? "border-amber-400/60 bg-amber-400/[0.06]" : "hairline bg-[#11161f]/60"}`}
                                style={{ borderLeft: `4px solid ${hueOf(t)}` }}>
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono2 text-sm font-extrabold text-[#5b8def]">#{i + 1}</span>
                                  <span className="font-display min-w-[140px] flex-1 break-words text-lg font-extrabold leading-tight sm:text-xl">
                                    {t.name}
                                    <span className="ml-2 text-xs font-bold text-[var(--dim)]">
                                      ({t.symbol}) · {assetClassOf(t) === "meme" ? chainLabel(t.chain).toUpperCase() : CLASS_LABEL[assetClassOf(t)]}
                                    </span>
                                  </span>
                                  {pickIdx >= 0 && (
                                    <span className="shrink-0 rounded-full bg-[#f0b90b] px-2.5 py-1 text-[10px] font-extrabold tracking-[0.1em] text-[#1a1405] sm:text-[11px]">
                                      AI PICK · ${perCoin.toFixed(2)}
                                    </span>
                                  )}
                                  <span className={`font-mono2 shrink-0 text-base font-extrabold sm:text-lg ${t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                    {fmtPct(t.changeH24, true)}
                                  </span>
                                </span>
                                <span className="mt-2 block"><VerifyBadge v={verifyOf(t)} /></span>
                                <span className="mt-2 flex items-center gap-2">
                                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
                                    <span className="score-fill block h-full rounded-full bg-[#f0b90b]" style={{ width: `${aiScore(t)}%` }} />
                                  </span>
                                  <span className="font-mono2 text-sm font-extrabold text-[#fcd535]">AI {aiScore(t)}/100</span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </section>

                  <section className="panel panel-amber p-4 sm:p-5" aria-label="Stream side trending coins live">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold tracking-[0.22em] text-amber-300 sm:text-sm">
                      <Flame size={16} className="arrow-bounce" /> SIDE TRENDING COINS LIVE
                      <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] tracking-[0.12em] text-[var(--dim)] sm:text-[11px]">
                        <Equalizer className="text-amber-300" /> HAR 15s UPDATE
                        {trendingMarket.isFetching && <RefreshCw size={12} className="animate-spin" aria-label="Stream trending update ho raha hai" />}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[var(--dim)] sm:text-xs">
                      Audience: comment mein batao — in trending coins mein se next kaunsa AI trade kare?
                    </p>
                    <TrendingSideList
                      coins={trendingSideCoins.slice(0, 6)}
                      selectedKey={selected ? tokenKey(selected) : ""}
                      heldKeys={heldAddrs}
                      verifyFor={verifyOf}
                      onPick={(t) => pick(t)}
                      big
                    />
                  </section>

                  <section className="panel panel-magenta p-4 sm:p-5" aria-label="Stream naye meme coin post alerts account research">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold tracking-[0.2em] text-amber-200 sm:text-sm">
                      <Rocket size={16} className="arrow-bounce" /> STEP 5 · NEW MEME COIN POST — REAL YA FAKE VERIFY
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2 py-0.5 text-[10px] tracking-[0.12em] text-emerald-300">
                        <BellRing size={11} className={unread > 0 ? "bell-shake" : ""} /> NOTIFICATION ON{unread > 0 ? ` · ${unread} NAYE` : ""}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[var(--dim)] sm:text-xs">
                      Naya post aate hi AI verify karta hai — REAL post pass ho aur slot khaali ho to AI usi
                      coin mein trade lega, FAKE RISK par kabhi nahi. Audience: comment mein batao, kaunsa coin check karein?
                      <span className="font-extrabold text-amber-200"> Har alert RE-CLICKABLE hai — baar-baar click karo, chart har baar usi coin par aayega.</span>
                    </p>
                    {memeAlertTokens.length === 0 ? (
                      <p className="mt-3 text-sm font-semibold text-[var(--dim)] sm:text-base">
                        Naye meme coin posts ka wait hai — feed har 15 second check hoti hai.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2.5">
                        {memeAlertTokens.slice(0, 3).map((t) => {
                          const { verifiedCount, checks } = alertResearch(t);
                          return (
                            <li key={`stream-alert-${tokenKey(t)}`}>
                              <button type="button" onClick={() => { pick(t); setAutoSpotlight(false); }}
                                aria-label={`Stream chart par naya meme coin ${t.name} ${t.symbol} dikhao, ${verifyToken(t, t).label} — baar-baar click kar sakte ho`}
                                className={`w-full cursor-pointer rounded-2xl border p-3 text-left transition hover:bg-amber-400/[0.1] active:scale-[0.995] ${
                                  selected && tokenKey(selected) === tokenKey(t)
                                    ? "border-amber-300/90 bg-amber-400/[0.12] shadow-[0_0_24px_rgba(240,185,11,0.22)]"
                                    : "border-amber-400/40 bg-amber-400/[0.05]"}`}
                                style={{ borderLeft: `4px solid ${hueOf(t)}` }}>
                                <span className="flex items-center gap-2">
                                  <span className="font-display min-w-[140px] flex-1 break-words text-lg font-extrabold leading-tight sm:text-xl" style={{ color: hueOf(t) }}>
                                    {t.name}
                                    <span className="ml-2 text-xs font-bold text-[var(--dim)]">
                                      ({t.symbol}) · {chainLabel(t.chain).toUpperCase()} · AGE {fmtAge(t)}
                                    </span>
                                  </span>
                                  <span className={`font-mono2 shrink-0 text-base font-extrabold sm:text-lg ${t.changeH1 >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                    {fmtPct(t.changeH1, true)} 1H
                                  </span>
                                </span>
                                <span className="mt-2 block"><VerifyBadge v={verifyToken(t, t)} /></span>
                                <span className="font-mono2 mt-1.5 block text-xs font-semibold text-[var(--dim)] sm:text-sm">
                                  {fmtPrice(t.priceUsd)} · LIQ ${fmtK(t.liquidityUsd)} · BUY/SELL {t.buysH1}/{t.sellsH1} · AI SCORE {aiScore(t)}/100 · {verdict(t)} · {verifiedCount}/{checks.length} CHECK
                                  {t.profileLinks.length > 0 ? ` · ${t.profileLinks.map((l) => l.label).join(" + ")} ✓` : " · KOI OFFICIAL LINK NAHI ✗"}
                                </span>
                                <span className="mt-1.5 block text-[10px] font-extrabold tracking-[0.16em] text-amber-200/90">
                                  {selected && tokenKey(selected) === tokenKey(t)
                                    ? "✓ YE COIN CHART PAR HAI — PHIR CLICK KARNE PAR BHI YAHI RAHEGA ↻"
                                    : "↻ CLICK KARO — CHART IS COIN PAR AAYEGA · BAAR-BAAR CLICK KAR SAKTE HO"}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                  <section className="panel panel-violet p-4 sm:p-5" aria-label="Stream equity aur P and L">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold tracking-[0.22em] text-[#fcd535] sm:text-sm">
                      <BrainCircuit size={16} className="text-amber-300" /> AI CONTROL · NEXT TRADE
                      <span className="ml-auto rounded-full border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-1 text-[10px] tracking-[0.12em] text-emerald-300">
                        BALANCE UPAR LIVE
                      </span>
                    </p>
                    <p role="status" className="mt-2 text-sm font-bold leading-relaxed text-[var(--dim)] sm:text-base">
                      {streamStatus}
                    </p>
                    {researchStep >= 0 ? (
                      <div className="event-in mt-4 rounded-2xl border border-[#f0b90b]/50 bg-[#0e1219]/40 p-3.5" role="status" aria-label="AI research stream par chal raha hai">
                        <p className="flex items-center gap-2 text-sm font-extrabold tracking-[0.14em] text-[#5b8def] sm:text-base">
                          <RefreshCw size={16} className="animate-spin" /> AI RESEARCH CHAL RAHA HAI…
                        </p>
                        <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
                          <div className="shimmer-sweep h-full rounded-full bg-[#0ecb81] transition-all duration-700"
                            style={{ width: `${(Math.min(researchStep + 1, RESEARCH_STEPS.length) / RESEARCH_STEPS.length) * 100}%` }} />
                        </div>
                        <p className="mt-2 text-sm font-semibold sm:text-base">
                          {RESEARCH_STEPS[Math.min(researchStep, RESEARCH_STEPS.length - 1)]}
                        </p>
                      </div>
                    ) : streamConfirm ? (
                      <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-400/[0.06] p-3.5">
                        <p className="text-sm font-semibold leading-relaxed sm:text-base">
                          Fresh $20 se start hoga, Sir — AI top {coinCount} asset auto-choose karke
                          ${freshBudget.toFixed(2)} budget ({sizeMode === "auto" ? `fresh $20 ka ${balancePct}%` : "fixed"}) real price par lagayega. Balance badhne par trade amount bhi khud badhega. Confirm?
                        </p>
                        <div className="mt-3 flex gap-2">
                          <button type="button" onClick={() => { setStreamConfirm(false); beginResearch(true); }}
                            aria-label="Stream se fresh 20 dollar AI trade start confirm karo"
                            className="btn-gold font-display flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold sm:text-base">
                            <Play size={16} /> YES, START $20
                          </button>
                          <button type="button" onClick={() => setStreamConfirm(false)}
                            aria-label="Stream AI trade start cancel karo"
                            className="rounded-xl border hairline px-4 py-3 text-sm font-bold">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button"
                        disabled={aiPicks.length < 2 || startAi.isPending || (budgetMode === "challenge"
                          ? !ownerView || (challengeStarted && challengeBudget < 2)
                          : !wallet?.connected || walletBudgetUsd < 1)}
                        onClick={() => (budgetMode === "wallet" || challengeStarted ? beginResearch(false) : setStreamConfirm(true))}
                        aria-label="Stream se AI auto trade start karo"
                        className="btn-gold btn-pulse font-display mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 text-base font-extrabold tracking-wide disabled:opacity-40 sm:text-lg">
                        <Play size={19} />
                        {aiPicks.length < 2
                          ? "AI SCANNING — SAFE PICK KA WAIT"
                          : budgetMode === "wallet"
                            ? `AI PICKS READY ${aiPicks.length} · $${walletBudgetUsd.toFixed(2)}`
                            : challengeStarted
                              ? `AI AUTO TRADE ${aiPicks.length} ASSET · $${challengeBudget.toFixed(2)}`
                              : `START $20 · AI AUTO ${aiPicks.length} ASSET`}
                      </button>
                    )}
                    <p className="font-mono2 mt-2.5 rounded-xl border border-emerald-400/50 bg-emerald-400/[0.1] px-3 py-2 text-center text-xs font-extrabold leading-snug text-emerald-200 sm:text-sm">
                      {sizeMode === "auto"
                        ? <>📈 TRADE SIZE: BALANCE ${sizingEquity.toFixed(2)} KA {balancePct}% = ${challengeBudget.toFixed(2)}{challengeBudget < challengeBudgetRaw ? ` (CASH CAP, SIZE $${challengeBudgetRaw.toFixed(2)})` : ""} · BALANCE BADHEGA, TRADE AMOUNT BHI BADHEGA</>
                        : <>TRADE SIZE: FIXED ${aiAmount} HAR TRADE</>}
                    </p>
                    <p className="mt-2 text-center text-[11px] font-bold tracking-[0.14em] text-[var(--dim)] sm:text-xs">
                      AUTO MODE {autoMode ? "ON — SLOT KHAALI = AI KHUD NAYA VERIFIED TRADE" : "OFF"} · TP/SL + TIME AUTO-EXIT LIVE
                    </p>
                  </section>

                  {/* STEP 6 — LIVE ACTION BOX: khaali kaala box nahi,
                      audience ke liye TP/SL race + agla move + trending coin list % */}
                  <LiveActionBox
                    stream
                    items={oneBoxItems}
                    tokens={universeTokens}
                    trending={trendingBoxCoins}
                    heldKeys={heldAddrs}
                    moodPct={moodPct}
                    moodLabel={moodLabel}
                    wins={closedStats.wins}
                    losses={closedStats.losses}
                    sells={closedStats.sells}
                    realized={closedStats.realized}
                    livePnl={livePnlTotal}
                    nextChartName={autoNextToken ? `${autoNextToken.name} (${autoNextToken.symbol})` : null}
                    nextChartSecs={autoSecsLeft}
                    autoOn={autoSpotlight}
                    nextPickNames={nextWaitingPicks.map(({ t }) => `${t.name} (${t.symbol})`)}
                    dailyHook={`AAJ $${dailyStart.toFixed(2)} SE $${dailyTarget} HOGA? YES YA NO COMMENT KARO`}
                    chartKey={selected ? tokenKey(selected) : ""}
                    onPickCoin={(t) => { pick(t); setAutoSpotlight(false); }}
                  />
                </div>
              </div>

              <div className="mt-3 grid shrink-0 gap-2.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-stretch">
                <StreamAudienceBanner dailyStart={dailyStart} dailyTarget={dailyTarget} />
                <StreamPollStrip dailyStart={dailyStart} dailyTarget={dailyTarget} />
              </div>

              {/* Bottom live ticker */}
              <div className="ticker-mask mt-2.5 shrink-0 overflow-hidden border-y hairline py-2" aria-label="Stream live market ticker">
                <div className="ticker-track flex w-max gap-8">
                  {[...universeTokens.slice(0, 18), ...universeTokens.slice(0, 18)].map((t, i) => (
                    <span key={`stream-tick-${t.chain}-${t.address}-${i}`} className="font-mono2 whitespace-nowrap text-base font-bold sm:text-lg">
                      <span style={{ color: hueOf(t) }}>{t.symbol}</span>{" "}
                      <span className="text-[#c9d1d9]">{fmtTokPrice(t)}</span>{" "}
                      <span className={t.changeH24 >= 0 ? "text-emerald-300" : "text-rose-300"}>
                        {t.changeH24 >= 0 ? "▲" : "▼"} {fmtPct(Math.abs(t.changeH24))}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <p className="shrink-0 py-2 text-center text-[11px] font-semibold leading-relaxed text-[var(--dim)] sm:text-xs">
                Real live price — meme DexScreener, crypto Kraken, forex/gold Yahoo Finance.
                Ye financial advice nahi hai; crypto/forex mein poora paisa doob sakta hai — apna research karke hi trade karo.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
