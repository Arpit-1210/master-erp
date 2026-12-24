import './style.css';
import { supabase } from './supabase.js';
import { APPS, overall, range, custom, inr, inrShort, qty, fmtDay, num } from './data.js';

const ALLOWED = ['admin@gfpl.com', 'owner@gfpl.com'];
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let user = null, period = (() => { try { return localStorage.getItem('erp_period') || 'today'; } catch { return 'today'; } })();
const cache = new Map();   // appId|period -> result promise
const setPeriod = p => { period = p; try { localStorage.setItem('erp_period', p); } catch { /* ignore */ } render(); };

function loginScreen(msg = '') {
  app.innerHTML = `<div class="login"><div class="logo">🏢</div><h1>Master ERP</h1><p class="sub">Owner &amp; admin sign in</p>
    <div class="card"><label>Email</label><input id="em" type="email" autocomplete="username" placeholder="owner@gfpl.com" />
    <label>Password</label><div class="row"><input id="pw" type="password" autocomplete="current-password" /><button class="btn ghost" id="sh" type="button">Show</button></div>
    <div class="err">${esc(msg)}</div><button class="btn big" id="go">Sign in</button></div></div>`;
  const go = async () => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: document.getElementById('em').value.trim(), password: document.getElementById('pw').value });
    if (error) return loginScreen(error.message);
    enter(data.session);
  };
  document.getElementById('go').onclick = go;
  document.getElementById('pw').onkeydown = e => { if (e.key === 'Enter') go(); };
  document.getElementById('sh').onclick = e => { const p = document.getElementById('pw'); p.type = p.type === 'password' ? 'text' : 'password'; e.target.textContent = p.type === 'password' ? 'Show' : 'Hide'; };
}
async function logout() { try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* ignore */ } user = null; cache.clear(); loginScreen(); }
async function enter(session) {
  const email = (session?.user?.email || '').toLowerCase();
  if (!ALLOWED.includes(email)) { try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* ignore */ } return loginScreen('This page is only for the owner and admin logins.'); }
  user = email; render();
}

// ---------- data (cached per app+period) ----------
function load(a) {
  const key = a.id + '|' + period + (period === 'custom' ? custom.from + custom.to : '');
  if (!cache.has(key)) cache.set(key, a.load(range(period)).then(v => ({ ok: true, v }), e => ({ ok: false, e: e.message || String(e) })));
  return cache.get(key);
}

function tabs() {
  return `<div class="tabs">${[['today', 'Today'], ['yday', 'Yesterday'], ['7d', 'Last 7 days'], ['month', 'This month'], ['custom', '📅 Pick dates']].map(([k, n]) => `<button data-p="${k}" class="${k === period ? 'on' : ''}">${n}</button>`).join('')}</div>`
    + (period === 'custom' ? `<div class="datebar"><div><label>From</label><input type="date" id="d-from" value="${custom.from}" max="${new Date().toLocaleDateString('en-CA')}"></div><div><label>To</label><input type="date" id="d-to" value="${custom.to}" max="${new Date().toLocaleDateString('en-CA')}"></div><button class="btn" id="d-go">Show</button></div>` : '');
}
function bindTabs() {
  document.querySelectorAll('.tabs [data-p]').forEach(b => { b.onclick = () => setPeriod(b.dataset.p); });
  const go = document.getElementById('d-go');
  if (go) go.onclick = () => {
    const f = document.getElementById('d-from').value, t = document.getElementById('d-to').value;
    if (!f || !t) return;
    custom.from = f; custom.to = t; render();
  };
}
const nav = cur => `<div class="nav"><button data-go="" class="${cur === '' ? 'on' : ''}">🏠 Dashboard</button><button data-go="overall" class="${cur === 'overall' ? 'on' : ''}">🏭 Overall Production</button></div>`;
const bindNav = () => document.querySelectorAll('.nav [data-go]').forEach(b => { b.onclick = () => { location.hash = b.dataset.go ? '#/' + b.dataset.go : '#/'; }; });
const kpi = (label, value, sub = '') => `<div class="kpi"><small>${esc(label)}</small><b>${value}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
const fail = e => `<div class="note bad">${/relation|does not exist|permission|denied|42501|PGRST/i.test(e) ? 'No access or not set up for this app yet' : esc(e)}</div>`;

// ---------- headline numbers for a card / overview ----------
function headline(a, r) {
  if (!r.ok) return null;
  const v = r.v;
  if (a.id === 'moulding') return { a: `${qty(v.units)} units`, b: `${qty(v.weight)} kg · ${inrShort(v.value)}`, units: v.units, value: v.value };
  if (a.id === 'finishing') return { a: `${qty(v.units)} units`, b: inrShort(v.value), units: v.units, value: v.value };
  if (a.id === 'transfer') return { a: `${v.count} transfer${v.count === 1 ? '' : 's'}`, b: `${qty(v.qty)} pcs moved`, units: v.qty, value: 0 };
  if (a.id === 'parda') return { a: `${v.count} bill${v.count === 1 ? '' : 's'}`, b: inrShort(v.total), units: v.count, value: v.total };
  return null;
}

// ---------- home ----------
async function home() {
  const live = APPS.filter(a => !a.link), rng = range(period);
  app.innerHTML = `${topbar('Master ERP', `Signed in as ${esc(user)}`)}
    <div class="wrap">${nav('')}${tabs()}
    <div class="card"><h2>Factory overview · ${rng.label}</h2><div class="kpis" id="ov"><div class="empty">Loading…</div></div></div>
    <div class="grid">${APPS.map(a => `<div class="appcard" data-id="${a.id}" style="--c:${a.color}">
        <div class="ic">${a.icon}</div><div class="nm">${a.name}</div><div class="bl">${a.blurb}</div>
        <div class="hl" id="hl-${a.id}">${a.link ? '' : '<span class="dim">Loading…</span>'}</div>
        <div class="acts"><button class="btn sm" data-view="${a.id}">${a.link ? 'Open' : 'Summary'}</button><a class="btn sm ghost" href="${a.url}" target="_blank" rel="noopener">Open app ↗</a></div></div>`).join('')}</div></div>`;
  bindTop(); bindTabs(); bindNav();
  document.querySelectorAll('[data-view]').forEach(b => { b.onclick = e => { e.stopPropagation(); const a = APPS.find(x => x.id === b.dataset.view); if (a.link) window.open(a.url, '_blank', 'noopener'); else location.hash = '#/' + a.id; }; });
  document.querySelectorAll('.appcard').forEach(c => { c.onclick = () => { const a = APPS.find(x => x.id === c.dataset.id); if (a.link) window.open(a.url, '_blank', 'noopener'); else location.hash = '#/' + a.id; }; });
  const res = await Promise.all(live.map(async a => [a, await load(a)]));
  if (!document.getElementById('ov')) return;
  let tiles = '';
  for (const [a, r] of res) {
    const h = headline(a, r), el = document.getElementById('hl-' + a.id);
    if (el) el.innerHTML = h ? `<b>${h.a}</b><span>${h.b}</span>` : fail(r.e || '');
    if (h) tiles += kpi(a.icon + ' ' + a.name, h.a, h.b);
  }
  const prodValue = res.filter(([a, r]) => r.ok && (a.id === 'moulding' || a.id === 'finishing')).reduce((s, [, r]) => s + r.v.value, 0);
  document.getElementById('ov').innerHTML = (tiles || '<div class="empty">No data yet</div>') + (prodValue ? kpi('Production value (Moulding + Finishing)', inrShort(prodValue), 'at selling prices') : '');
}

// ---------- detail ----------
const bars = (days, field, fmt) => {
  if (!days.length) return '<div class="empty">No entries in this period</div>';
  const max = Math.max(...days.map(d => d[field]), 1);
  return `<div class="bars">${days.map(d => `<div class="bar" title="${fmtDay(d.date)}: ${fmt(d[field])}"><i style="height:${Math.max(4, (d[field] / max) * 100)}%"></i><span>${fmtDay(d.date)}</span></div>`).join('')}</div>`;
};
const table = (head, rows) => `<div class="tbl"><table><thead><tr>${head.map((h, i) => `<th class="${i ? 'r' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map((c, i) => `<td class="${i ? 'r' : ''}">${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="empty">Nothing in this period</td></tr>`}</tbody></table></div>`;

async function overallPage() {
  const rng = range(period);
  app.innerHTML = `${topbar('🏭 Overall Production', rng.label)}<div class="wrap">${nav('overall')}${tabs()}<div id="body"><div class="empty">Loading…</div></div></div>`;
  bindTop(); bindTabs(); bindNav();
  const key = 'overall|' + period + (period === 'custom' ? custom.from + custom.to : '');
  if (!cache.has(key)) cache.set(key, overall(rng).then(v => ({ ok: true, v }), e => ({ ok: false, e: e.message || String(e) })));
  const r = await cache.get(key), body = document.getElementById('body');
  if (!body) return;
  if (!r.ok) { body.innerHTML = fail(r.e); return; }
  const v = r.v, pct = v.m ? Math.round((v.done / v.m) * 100) : 0;
  body.innerHTML = `<div class="kpis">${kpi('Total produced', inrShort(v.mValue), `${qty(v.m)} pcs moulded · counted once`)}${kpi('✅ Finished', inrShort(v.doneValue), `${qty(v.done)} pcs · ${pct}%`)}${kpi('⏳ Waiting in finishing', inrShort(v.pendValue), `${qty(v.pend)} pcs`)}</div>
    <div class="card"><h2>Progress</h2><div class="prog"><i style="width:${pct}%"></i></div><small class="dim">${pct}% of what was moulded in this period is finished. Finishing done in this period in total (any batch): ${qty(v.fRange)} pcs.</small></div>
    <div class="card"><h2>Product by product</h2>${table(['Product', 'Moulded', 'Finished', 'Waiting', 'Value (once)'], v.rows.map(x => [esc(x.name), qty(x.m), qty(x.done), x.pend ? `<b style="color:#b45309">${qty(x.pend)}</b>` : '0', inr(x.value)]))}
    <small class="dim">Products are matched by name. Each piece is priced once, at its moulding selling price, however many stages it has passed. Finished pieces are matched oldest moulding first.</small></div>`;
}

async function detail(id) {
  if (id === 'overall') return overallPage();
  const a = APPS.find(x => x.id === id);
  if (!a || a.link) { location.hash = '#/'; return; }
  const rng = range(period);
  app.innerHTML = `${topbar(a.icon + ' ' + a.name, rng.label)}<div class="wrap"><button class="btn ghost sm" id="back">← All apps</button>
    ${tabs()}<a class="btn big openapp" style="--c:${a.color}" href="${a.url}" target="_blank" rel="noopener">Open ${a.name} to update data ↗</a>
    <div id="body"><div class="empty">Loading…</div></div></div>`;
  bindTop(); bindTabs(); document.getElementById('back').onclick = () => { location.hash = '#/'; };
  const r = await load(a), body = document.getElementById('body');
  if (!body) return;
  if (!r.ok) { body.innerHTML = fail(r.e); return; }
  const v = r.v;
  if (a.id === 'moulding' || a.id === 'finishing') {
    const m = a.id === 'moulding';
    body.innerHTML = `<div class="kpis">${kpi('Units', qty(v.units))}${m ? kpi('Weight', qty(v.weight) + ' kg') : ''}${kpi('Value made', inrShort(v.value))}${v.closedDays ? kpi('Labour cost', inrShort(v.wage), `${v.closedDays} closed day(s)`) + kpi('Labour %', v.labourPct ? v.labourPct.toFixed(1) + '%' : '—', 'of value, closed days') : ''}</div>
      <div class="card"><h2>Value per day</h2>${bars(v.days, 'value', inr)}</div>
      <div class="card"><h2>By team</h2>${table(['Team', 'Units', ...(m ? ['Kg'] : []), 'Value'], v.teams.map(t => [esc(t.name), qty(t.units), ...(m ? [qty(t.weight)] : []), inr(t.value)]))}</div>
      <div class="card"><h2>Top products by value</h2>${table(['Product', 'Units', 'Value'], v.products.map(p => [esc(p.name), qty(p.units), inr(p.value)]))}</div>`;
  } else if (a.id === 'transfer') {
    body.innerHTML = `<div class="kpis">${kpi('Transfers', v.count)}${kpi('Pieces moved', qty(v.qty))}</div>
      <div class="card"><h2>Pieces moved per day</h2>${bars(v.days, 'units', qty)}</div>
      <div class="card"><h2>By direction</h2>${table(['Direction', 'Transfers', 'Pieces'], v.dirs.map(d => [esc(d.name), d.count, qty(d.qty)]))}</div>
      <div class="card"><h2>Latest transfers</h2>${table(['No.', 'Date', 'Route', 'Pcs'], v.recent.map(t => [esc(t.transfer_no), esc(t.transfer_date), esc(t.from_unit + ' → ' + t.to_unit), qty(t.total_qty)]))}</div>`;
  } else if (a.id === 'parda') {
    body.innerHTML = `<div class="kpis">${kpi('Bills', v.count)}${kpi('Total billed', inrShort(v.total))}</div>
      <div class="card"><h2>Billed per day</h2>${bars(v.days, 'value', inr)}</div>
      <div class="card"><h2>By tailor</h2>${table(['Tailor', 'Bills', 'Total'], v.tailors.map(t => [esc(t.name), t.count, inr(t.total)]))}</div>`;
  }
}

// ---------- chrome / routing ----------
function topbar(title, sub) { return `<header class="top"><div><h1>${title}</h1><small>${sub}</small></div><div class="r"><button class="btn ghost sm" id="refresh" title="Reload numbers">↻</button><button class="btn ghost sm" id="out">Log out</button></div></header>`; }
function bindTop() { document.getElementById('out').onclick = logout; document.getElementById('refresh').onclick = () => { cache.clear(); render(); }; }
function render() { if (!user) return; const id = location.hash.replace(/^#\/?/, ''); return id ? detail(id) : home(); }
window.addEventListener('hashchange', render);

(async () => {
  const { data } = await supabase.auth.getSession();
  if (data?.session) enter(data.session); else loginScreen();
})();
