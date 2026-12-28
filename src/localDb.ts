// Browser-local stand-in for the Muse runtime DB (standalone GitHub/Vercel build).
// Ledger lives in this browser's localStorage only — no server, no shared account.
type Row = Record<string, any>;
const KEY = "ai-trading-terminal-ledger-v1";
function load(): Record<string, Row[]> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      for (const rows of Object.values(data) as Row[][])
        for (const r of rows) if (r.createdAt) r.createdAt = new Date(r.createdAt);
      return data;
    }
  } catch {}
  return { account: [], trades: [], decisions: [], watchCoins: [], dailyCycles: [] };
}
let store = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} }
function table(name: string, fields: string[]) {
  const t: any = { __name: name };
  for (const f of fields) t[f] = { __table: name, __field: f };
  return t;
}
export const schema = {
  account: table("account", ["id", "balance"]),
  trades: table("trades", ["id", "symbol", "name", "address", "chain", "side", "amountUsd", "price", "quantity", "createdAt"]),
  decisions: table("decisions", ["id", "symbol", "verdict", "reason", "riskScore", "createdAt"]),
  watchCoins: table("watchCoins", ["id", "address", "chain", "symbol", "name", "createdAt"]),
  dailyCycles: table("dailyCycles", ["id", "dayKey", "startBalance", "targetBalance", "prevDayKey", "prevStartBalance", "prevEndBalance", "prevTargetBalance", "prevTargetHit", "createdAt"]),
};
export const eq = (col: any, val: any) => ({ col, val });
export const asc = (col: any) => ({ col, dir: 1 });
export const desc = (col: any) => ({ col, dir: -1 });

class Query {
  rows: Row[];
  constructor(private name: string) { this.rows = [...(store[name] ?? [])]; }
  where(cond: any) { this.rows = this.rows.filter((r) => r[cond.col.__field] === cond.val); return this; }
  orderBy(o: any) { this.rows.sort((a, b) => (a[o.col.__field] > b[o.col.__field] ? 1 : -1) * o.dir); return this; }
  limit(n: number) { this.rows = this.rows.slice(0, n); return this; }
  then(res: any, rej: any) { return Promise.resolve(this.rows).then(res, rej); }
}
function insertOp(name: string, values: Row) {
  const run = () => {
    const rows = (store[name] ??= []);
    const row = { ...values };
    if (row.id == null) row.id = rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0) + 1;
    if (!row.createdAt && name !== "account") row.createdAt = new Date();
    rows.push(row); save();
    return [row];
  };
  return { returning: async () => run(), then: (res: any, rej: any) => Promise.resolve().then(run).then(res, rej), __run: run };
}
function updateOp(name: string, values: Row) {
  let cond: any = null;
  const run = () => {
    const updated: Row[] = [];
    for (const r of store[name] ?? []) if (!cond || r[cond.col.__field] === cond.val) { Object.assign(r, values); updated.push(r); }
    save(); return updated;
  };
  const op: any = { where(c: any) { cond = c; return op; }, returning: async () => run(), then: (res: any, rej: any) => Promise.resolve().then(run).then(res, rej), __run: run };
  return op;
}
function deleteOp(name: string) {
  let cond: any = null;
  const run = () => {
    store[name] = cond ? (store[name] ?? []).filter((r) => r[cond.col.__field] !== cond.val) : [];
    save(); return [];
  };
  const op: any = { where(c: any) { cond = c; return op; }, then: (res: any, rej: any) => Promise.resolve().then(run).then(res, rej), __run: run };
  return op;
}
export const localDb = {
  select: () => ({ from: (t: any) => new Query(t.__name) }),
  insert: (t: any) => ({ values: (v: Row) => insertOp(t.__name, v) }),
  update: (t: any) => ({ set: (v: Row) => updateOp(t.__name, v) }),
  delete: (t: any) => deleteOp(t.__name),
  batch: async (ops: any[]) => { for (const op of ops) { if (op?.__run) op.__run(); else await op; } },
};
export const fakeCtx: any = {
  viewer: { isOwner: true },
  db: () => localDb,
  invalidateQueries: () => {},
};
export function defineAction(def: any) {
  return async (args: any) => def.handler(fakeCtx, args ?? {});
}
export type Ctx = any;
export type ActionsModule = any;
