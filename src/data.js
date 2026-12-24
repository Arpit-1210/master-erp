import { supabase } from './supabase.js';

// ---------- helpers ----------
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const custom = { from: ymd(new Date()), to: ymd(new Date()) };
export function range(kind) {
  const t = new Date(), to = ymd(t);
  if (kind === 'yday') { const y = new Date(t); y.setDate(y.getDate() - 1); const s = ymd(y); return { from: s, to: s, label: 'Yesterday' }; }
  if (kind === 'custom') {
    const f = custom.from <= custom.to ? custom.from : custom.to, e = custom.from <= custom.to ? custom.to : custom.from;
    return { from: f, to: e, label: f === e ? fmtLong(f) : `${fmtLong(f)} – ${fmtLong(e)}` };
  }
  if (kind === 'today') return { from: to, to, label: 'Today' };
  if (kind === '7d') { const f = new Date(t); f.setDate(f.getDate() - 6); return { from: ymd(f), to, label: 'Last 7 days' }; }
  return { from: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-01`, to, label: 'This month' };
}
export const fmtLong = s => { const [y, m, dd] = s.split('-'); return `${+dd} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m - 1]} ${y}`; };
export const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const inr = n => '₹' + Math.round(num(n)).toLocaleString('en-IN');
export const inrShort = n => { n = num(n); if (n >= 1e7) return '₹' + (n / 1e7).toFixed(2) + ' Cr'; if (n >= 1e5) return '₹' + (n / 1e5).toFixed(2) + ' L'; return inr(n); };
export const qty = n => num(n).toLocaleString('en-IN', { maximumFractionDigits: 1 });
export const fmtDay = s => { const [, m, d] = s.split('-'); return `${+d}/${+m}`; };

async function fetchAll(make, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await make().range(from, from + page - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < page) break;
  }
  return out;
}
const entryValue = (q, w, p) => {
  const price = num(p?.selling_price);
  if (p?.pricing_unit === 'kg') return num(w) * price;
  if (p?.pricing_unit === 'set') return (num(q) / Math.max(num(p?.set_size) || 1, 1)) * price;
  return num(q) * price;
};
const teamName = t => t?.name || 'Team ' + (t?.team_number ?? '—');
const sortTeam = (a, b) => (num(String(a).match(/(\d+)\s*$/)?.[1]) - num(String(b).match(/(\d+)\s*$/)?.[1])) || String(a).localeCompare(String(b));

// ---------- factory production (Moulding & Finishing share the same shape) ----------
async function production({ logT, prodT, teamT, sumT }, { from, to }, withWeight) {
  const [logs, prods, teams, sums] = await Promise.all([
    fetchAll(() => supabase.from(logT).select('*').gte('production_date', from).lte('production_date', to).order('id')),
    fetchAll(() => supabase.from(prodT).select('*')),
    fetchAll(() => supabase.from(teamT).select('*')),
    fetchAll(() => supabase.from(sumT).select('*').gte('summary_date', from).lte('summary_date', to)).catch(() => []),
  ]);
  const P = new Map(prods.map(p => [p.id, p])), T = new Map(teams.map(t => [t.id, t]));
  const days = new Map(), byTeam = new Map(), byProd = new Map();
  const closed = new Set(sums.map(s => s.summary_date));
  let units = 0, weight = 0, value = 0;
  for (const l of logs) {
    const p = P.get(l.product_id), v = entryValue(l.quantity, l.weight, p);
    units += num(l.quantity); weight += num(l.weight); value += v;
    const d = days.get(l.production_date) || { date: l.production_date, units: 0, weight: 0, value: 0 }; d.units += num(l.quantity); d.weight += num(l.weight); d.value += v; days.set(l.production_date, d);
    const tn = teamName(T.get(l.team_id)), t = byTeam.get(tn) || { name: tn, ids: new Set(), units: 0, weight: 0, value: 0, wage: 0, cValue: 0, cWeight: 0 }; t.ids.add(String(l.team_id)); t.units += num(l.quantity); t.weight += num(l.weight); t.value += v; if (closed.has(l.production_date)) { t.cValue += v; t.cWeight += num(l.weight); } byTeam.set(tn, t);
    const pn = p?.name || '—', q = byProd.get(pn) || { name: pn, units: 0, value: 0 }; q.units += num(l.quantity); q.value += v; byProd.set(pn, q);
  }
  for (const s of sums) for (const tm of (Array.isArray(s.teams) ? s.teams : [])) for (const t of byTeam.values()) if (t.ids.has(String(tm.team_id))) { t.wage += num(tm.wage); break; }
  const wage = sums.reduce((s, x) => s + num(x.wage), 0), closedValue = sums.reduce((s, x) => s + num(x.value), 0);
  return { units, weight, value, wage, labourPct: closedValue > 0 ? (wage / closedValue) * 100 : 0, closedDays: sums.length,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    teams: [...byTeam.values()].sort((a, b) => sortTeam(a.name, b.name)), closedValue,
    products: [...byProd.values()].sort((a, b) => b.value - a.value).slice(0, 8), withWeight };
}
export const moulding = r => production({ logT: 'production_log', prodT: 'products', teamT: 'teams', sumT: 'daily_summary' }, r, true);
export const finishing = r => production({ logT: 'fin_production_log', prodT: 'fin_products', teamT: 'fin_teams', sumT: 'fin_daily_summary' }, r, false);

// ---------- overall production: moulded -> finished, each piece valued ONCE ----------
export async function overall({ from, to }) {
  const [mp, fp, ml, fl] = await Promise.all([
    fetchAll(() => supabase.from('products').select('*')),
    fetchAll(() => supabase.from('fin_products').select('*')),
    fetchAll(() => supabase.from('production_log').select('product_id,quantity,weight,production_date').lte('production_date', to).order('id')),
    fetchAll(() => supabase.from('fin_production_log').select('product_id,quantity,production_date').lte('production_date', to).order('id')),
  ]);
  const MP = new Map(mp.map(p => [p.id, p])), FP = new Map(fp.map(p => [p.id, p]));
  const key = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const R = new Map();
  const row = (k, name) => { if (!R.has(k)) R.set(k, { name, mBefore: 0, m: 0, mValue: 0, fCum: 0, fRange: 0 }); return R.get(k); };
  for (const l of ml) {
    const p = MP.get(l.product_id); if (!p) continue;
    const r = row(key(p.name), p.name);
    if (l.production_date < from) r.mBefore += num(l.quantity);
    else { r.m += num(l.quantity); r.mValue += entryValue(l.quantity, l.weight, p); }
  }
  for (const l of fl) {
    const p = FP.get(l.product_id); if (!p) continue;
    const r = row(key(p.name), p.name);
    r.fCum += num(l.quantity);
    if (l.production_date >= from) r.fRange += num(l.quantity);
  }
  const rows = [];
  const T = { m: 0, mValue: 0, done: 0, doneValue: 0, pend: 0, pendValue: 0, fRange: 0 };
  for (const r of R.values()) {
    T.fRange += r.fRange;
    if (r.m <= 0) continue;
    const done = Math.min(r.m, Math.max(0, r.fCum - r.mBefore));   // oldest moulded pieces get finished first
    const avg = r.mValue / r.m, pend = r.m - done;
    rows.push({ name: r.name, m: r.m, done, pend, value: r.mValue, doneValue: done * avg, pendValue: pend * avg });
    T.m += r.m; T.mValue += r.mValue; T.done += done; T.doneValue += done * avg; T.pend += pend; T.pendValue += pend * avg;
  }
  rows.sort((a, b) => b.value - a.value);
  return { ...T, rows };
}

// ---------- unit transfer ----------
export async function transfers({ from, to }) {
  const rows = await fetchAll(() => supabase.from('ut_transfers').select('*').gte('transfer_date', from).lte('transfer_date', to).order('created_at', { ascending: false }));
  const dir = new Map(), days = new Map();
  let q = 0;
  for (const t of rows) {
    q += num(t.total_qty);
    const k = `${t.from_unit} → ${t.to_unit}`, d = dir.get(k) || { name: k, count: 0, qty: 0 }; d.count++; d.qty += num(t.total_qty); dir.set(k, d);
    const x = days.get(t.transfer_date) || { date: t.transfer_date, units: 0, value: 0 }; x.units += num(t.total_qty); days.set(t.transfer_date, x);
  }
  return { count: rows.length, qty: q, dirs: [...dir.values()], days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), recent: rows.slice(0, 8) };
}

// ---------- parda ----------
export async function parda({ from, to }) {
  const a = new Date(from + 'T00:00:00').toISOString(), b = new Date(to + 'T23:59:59.999').toISOString();
  const rows = await fetchAll(() => supabase.from('parda_jobs').select('*').gte('created_at', a).lte('created_at', b).order('created_at'));
  const by = new Map(), days = new Map();
  let total = 0;
  for (const j of rows) {
    total += num(j.total);
    const t = by.get(j.tailor_name) || { name: j.tailor_name, count: 0, total: 0 }; t.count++; t.total += num(j.total); by.set(j.tailor_name, t);
    const d = ymd(new Date(j.created_at)), x = days.get(d) || { date: d, units: 0, value: 0 }; x.units++; x.value += num(j.total); days.set(d, x);
  }
  return { count: rows.length, total, tailors: [...by.values()].sort((x, y) => y.total - x.total), days: [...days.values()].sort((x, y) => x.date.localeCompare(y.date)) };
}

// ---------- registry ----------
export const APPS = [
  { id: 'moulding', name: 'Moulding', icon: '🏭', url: 'https://moulding-lite.onrender.com', load: moulding, color: '#2563eb', blurb: 'Units, weight & value made' },
  { id: 'finishing', name: 'Finishing', icon: '🎨', url: 'https://finishing-lite.onrender.com', load: finishing, color: '#7c3aed', blurb: 'Units & value finished' },
  { id: 'transfer', name: 'Unit Transfer', icon: '🚚', url: 'https://unit-transfer.onrender.com', load: transfers, color: '#0d9488', blurb: 'Goods moved between units' },
  { id: 'parda', name: 'Parda Costing', icon: '🪟', url: 'https://parda-app-l2ir.onrender.com', load: parda, color: '#db2777', blurb: 'Curtain bills by tailors' },
  { id: 'showroom', name: 'Showroom', icon: '🛍️', url: 'https://showroom-fzhf.onrender.com', load: showroom, color: '#ea580c', blurb: 'Counter billing & stock' },
  { id: 'fabric', name: 'Fabric Catalogue', icon: '🧵', url: 'https://fabric-catalogue.onrender.com', link: true, color: '#ca8a04', blurb: 'Designs, shades & stock' },
];

// ---------- showroom ----------
export async function showroom({ from, to }) {
  const sales = (await fetchAll(() => supabase.from('sr_sales').select('*').gte('sale_date', from).lte('sale_date', to).order('created_at'))).filter(s => !s.voided);
  const net = s => num(s.total) - num(s.refunded);
  const mode = new Map(), days = new Map();
  let total = 0, due = 0;
  for (const s of sales) {
    total += net(s);
    const m = mode.get(s.pay_mode) || { name: s.pay_mode, count: 0, total: 0 }; m.count++; m.total += net(s); mode.set(s.pay_mode, m);
    if (s.pay_mode === 'Credit') due += Math.max(net(s) - num(s.paid), 0);
    const x = days.get(s.sale_date) || { date: s.sale_date, units: 0, value: 0 }; x.units++; x.value += net(s); days.set(s.sale_date, x);
  }
  const ids = sales.map(s => s.id), items = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('sr_sale_items').select('name,qty,amount').in('sale_id', ids.slice(i, i + 100));
    if (error) throw error; items.push(...(data || []));
  }
  const top = new Map();
  for (const it of items) { const t = top.get(it.name) || { name: it.name, units: 0, value: 0 }; t.units += num(it.qty); t.value += num(it.amount); top.set(it.name, t); }
  return { count: sales.length, total, due, avg: sales.length ? total / sales.length : 0, modes: [...mode.values()].sort((a, b) => b.total - a.total),
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), products: [...top.values()].sort((a, b) => b.value - a.value).slice(0, 8) };
}

// ---------- product history across Moulding + Finishing ----------
const nkey = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
export async function productNames() {
  const [a, b] = await Promise.all([fetchAll(() => supabase.from('products').select('id,name')), fetchAll(() => supabase.from('fin_products').select('id,name')).catch(() => [])]);
  const names = new Map();
  for (const p of [...a, ...b]) if (!names.has(nkey(p.name))) names.set(nkey(p.name), p.name);
  return { names: [...names.values()].sort((x, y) => x.localeCompare(y)), mIds: new Map(a.map(p => [p.id, nkey(p.name)])), fIds: new Map(b.map(p => [p.id, nkey(p.name)])), a, b };
}
export async function productHistory(pn, name) {
  const k = nkey(name), mi = pn.a.filter(p => nkey(p.name) === k).map(p => p.id), fi = pn.b.filter(p => nkey(p.name) === k).map(p => p.id);
  const [mt, ft] = await Promise.all([fetchAll(() => supabase.from('teams').select('*')), fetchAll(() => supabase.from('fin_teams').select('*')).catch(() => [])]);
  const MT = new Map(mt.map(t => [t.id, teamName(t)])), FT = new Map(ft.map(t => [t.id, teamName(t)]));
  const get = async (table, ids, sel) => ids.length ? fetchAll(() => supabase.from(table).select(sel).in('product_id', ids).order('production_date', { ascending: false }).order('id')) : [];
  const [ml, fl] = await Promise.all([get('production_log', mi, 'team_id,quantity,weight,production_date'), get('fin_production_log', fi, 'team_id,quantity,production_date')]);
  const rows = [
    ...ml.map(l => ({ date: l.production_date, stage: 'Moulded', team: MT.get(l.team_id) || '—', qty: num(l.quantity), kg: num(l.weight) })),
    ...fl.map(l => ({ date: l.production_date, stage: 'Finished', team: FT.get(l.team_id) || '—', qty: num(l.quantity), kg: 0 })),
  ].sort((x, y) => y.date.localeCompare(x.date) || x.stage.localeCompare(y.stage));
  const m = ml.reduce((s, l) => s + num(l.quantity), 0), f = fl.reduce((s, l) => s + num(l.quantity), 0);
  return { rows, moulded: m, finished: f, waiting: Math.max(0, m - f) };
}
