// Revenue system, part two: AI usage and cost, charts and monthly reports, owner withdrawals (Flutterwave, switched off until enabled), and ledger checks.
const crypto = require('crypto');

function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_usage_daily(day TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER DEFAULT 0, in_tok INTEGER DEFAULT 0, out_tok INTEGER DEFAULT 0, fails INTEGER DEFAULT 0, limits INTEGER DEFAULT 0, PRIMARY KEY(day, provider, model));
CREATE TABLE IF NOT EXISTS payout_records(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, amount_kobo INTEGER NOT NULL, status TEXT NOT NULL, ref TEXT UNIQUE NOT NULL, tx_id TEXT, bank_code TEXT, account_no TEXT, account_name TEXT, note TEXT, user_id INTEGER);`);
}
// Called by the assistant after every AI call; a measurement only.
function aiUsage(db, r) {
  try {
    init(db);
    db.prepare('INSERT INTO ai_usage_daily(day,provider,model,calls,in_tok,out_tok,fails,limits) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(day,provider,model) DO UPDATE SET calls=calls+excluded.calls, in_tok=in_tok+excluded.in_tok, out_tok=out_tok+excluded.out_tok, fails=fails+excluded.fails, limits=limits+excluded.limits')
      .run(new Date().toISOString().slice(0, 10), r.provider, r.model, r.fail ? 0 : 1, Number(r.inTok) || 0, Number(r.outTok) || 0, r.fail ? 1 : 0, r.limit ? 1 : 0);
  } catch (e) { /* measuring only */ }
}

// What the AI has cost this month, as estimated from the tokens used and the prices the owner entered. Providers without a price count as free.
function aiMonthCostKobo(db) {
  init(db);
  const from = new Date().toISOString().slice(0, 7) + '-01';
  let t = 0;
  for (const r of db.prepare('SELECT provider, SUM(in_tok) i, SUM(out_tok) o FROM ai_usage_daily WHERE day>=? GROUP BY provider').all(from)) {
    const v = (db.prepare('SELECT v FROM revenue_settings WHERE k=?').get('ai_price_' + r.provider) || {}).v || '';
    const [pi, po] = v.split(',').map(Number); t += Math.round(((r.i * (pi || 0) + r.o * (po || 0)) / 1e6) * 100);
  }
  return t;
}
const FLW_KEY = () => process.env.FLUTTERWAVE_SECRET_KEY || process.env.FLW_SECRET_KEY || '';
const payoutsOn = () => process.env.REVENUE_PAYOUTS_ENABLED === 'true' && !!FLW_KEY();
async function flw(method, path, body) {
  const r = await fetch('https://api.flutterwave.com/v3/' + path, { method, headers: { Authorization: 'Bearer ' + FLW_KEY(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && j.status === 'success', j };
}
const balanceOf = db => {
  const n = sql => Object.values(db.prepare(sql).get() || { v: 0 })[0] || 0;
  const net = n("SELECT COALESCE(SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE -amount_kobo END),0) v FROM revenue_ledger WHERE test=0");
  const out = n("SELECT COALESCE(SUM(amount_kobo),0) v FROM payout_records WHERE status IN ('requested','processing','paid')");
  return { net, out, available: net - out };
};
// Flutterwave's own message that a transfer finished. The body is not trusted: the transfer is looked up again with Flutterwave.
async function transferEvent(db, d) {
  try {
    init(db);
    const row = db.prepare('SELECT * FROM payout_records WHERE ref=? OR tx_id=?').get(String(d.reference || ''), String(d.id || ''));
    if (!row || row.status === 'paid' || row.status === 'failed') return;
    const q = await flw('GET', 'transfers/' + encodeURIComponent(row.tx_id || d.id));
    const st = String(q.j && q.j.data && q.j.data.status || '').toUpperCase();
    if (st === 'SUCCESSFUL') db.prepare("UPDATE payout_records SET status='paid', note=? WHERE id=?").run('Paid out by Flutterwave.', row.id);
    else if (st === 'FAILED') db.prepare("UPDATE payout_records SET status='failed', note=? WHERE id=?").run('Flutterwave could not complete it: ' + String(q.j.data.complete_message || 'failed').slice(0, 120) + ' The money is back in your balance.', row.id);
  } catch (e) { console.error('Payout status check failed:', e.message); }
}

// Compares the ledger with the real payment records.
function reconcile(db) {
  const issues = [];
  const own = db.prepare("SELECT pu.id, pu.amount, pg.title FROM purchases pu JOIN pages pg ON pg.id=pu.page_id WHERE pu.status='approved' AND pu.amount > 0 AND (pg.author_id IS NULL OR pg.author_id IN (SELECT id FROM users WHERE role='admin'))").all();
  const led = new Map(db.prepare("SELECT ref, amount_kobo FROM revenue_ledger WHERE source='auto' AND ref NOT LIKE 'reversal:%'").all().map(r => [r.ref, r.amount_kobo]));
  const want = new Set();
  for (const s of own) { const ref = 'purchase:' + s.id; want.add(ref); if (!led.has(ref)) issues.push({ kind: 'missing', text: 'Sale "' + s.title + '" (' + (s.amount / 100).toFixed(2) + ') is not in the ledger yet.' }); else if (led.get(ref) !== s.amount) issues.push({ kind: 'mismatch', text: 'Sale "' + s.title + '": the ledger has ₦' + (led.get(ref) / 100).toFixed(2) + ' but the payment record says ₦' + (s.amount / 100).toFixed(2) + '.' }); }
  let fees = []; try { fees = db.prepare('SELECT tx_ref, fee_kobo FROM seller_sales WHERE fee_kobo > 0').all(); } catch (e) { fees = []; }
  for (const f of fees) { const ref = 'fee:' + f.tx_ref; want.add(ref); if (!led.has(ref)) issues.push({ kind: 'missing', text: 'A lecturer-sale fee (₦' + (f.fee_kobo / 100).toFixed(2) + ') is not in the ledger yet.' }); else if (led.get(ref) !== f.fee_kobo) issues.push({ kind: 'mismatch', text: 'A lecturer-sale fee differs: ledger ₦' + (led.get(ref) / 100).toFixed(2) + ', record ₦' + (f.fee_kobo / 100).toFixed(2) + '.' }); }
  let sp = []; try { sp = db.prepare("SELECT tx_ref, amount_kobo FROM flw_payments WHERE kind='sponsor' AND status='paid' AND amount_kobo > 0").all(); } catch (e) { sp = []; }
  for (const x of sp) { const ref = 'sponsor:' + x.tx_ref; want.add(ref); if (!led.has(ref)) issues.push({ kind: 'missing', text: 'A sponsored-post payment (₦' + (x.amount_kobo / 100).toFixed(2) + ') is not in the ledger yet.' }); }
  const reversed = new Set(db.prepare("SELECT ref FROM revenue_ledger WHERE ref LIKE 'reversal:%'").all().map(r => r.ref.slice(9)));
  for (const [ref, amt] of led) if (!want.has(ref) && !reversed.has(ref)) issues.push({ kind: 'orphan', ref, text: 'The ledger has ₦' + (amt / 100).toFixed(2) + ' (' + ref + ') but the payment record behind it no longer exists.' });
  const b = balanceOf(db);
  if (b.available < 0) issues.push({ kind: 'balance', text: 'Payouts are larger than earnings by ₦' + (-b.available / 100).toFixed(2) + '.' });
  for (const p of db.prepare("SELECT id, amount_kobo FROM payout_records WHERE status IN ('requested','processing') AND ts < ?").all(Date.now() - 86400e3)) issues.push({ kind: 'stuck', text: 'Payout #' + p.id + ' (₦' + (p.amount_kobo / 100).toFixed(2) + ') has been waiting for over a day. Press Check status on the Withdrawals page.' });
  return { issues, sales: own.length, fees: fees.length, balance: b };
}

function register(app, ctx, h) {
  const { db, layout, esc } = ctx;
  const { naira, mb, owner, CHANNELS, EXPENSES, DAY } = h;
  init(db);
  const nav = cur => `<p style="display:flex;flex-wrap:wrap;gap:6px">${[['/admin/revenue', 'Overview'], ['/admin/revenue/charts', 'Charts'], ['/admin/revenue/report', 'Monthly report'], ['/admin/revenue/ai', 'AI usage'], ['/admin/revenue/partners', 'Sponsors'], ['/admin/revenue/import', 'AdSense import'], ['/admin/revenue/payouts', 'Withdrawals'], ['/admin/revenue/check', 'Checks']].map(([u, t]) => `<a class="btn${u === cur ? '' : ' ghost'}" href="${u}">${t}</a>`).join('')}</p>`;
  const page = (title, cur, body, req) => layout(title, `<p class="mut"><a href="/admin">&larr; Admin</a></p><h1>${title}</h1>${nav(cur)}${body}`, req.user);
  const tbl = (head, rows) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>${head.map(x => `<th style="text-align:left;padding:6px;font-size:12px" class="mut">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td style="padding:7px 6px;border-top:1px solid var(--line,#2a3040)">${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="mut" style="padding:8px 6px">Nothing recorded yet.</td></tr>`}</tbody></table></div>`;
  const bars = (labels, vals, fmt) => {
    const W = 600, H = 150, max = Math.max(1, ...vals.map(Math.abs)), bw = W / Math.max(1, vals.length), mid = vals.some(v => v < 0) ? H / 2 : H - 18;
    const scale = (mid - 6) / max;
    const rects = vals.map((v, i) => { const hgt = Math.abs(v) * scale; const y = v >= 0 ? mid - hgt : mid; return `<rect x="${(i * bw + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${Math.max(v ? 1 : 0, hgt).toFixed(1)}" rx="2" fill="${v < 0 ? '#e5484d' : '#4aa3ff'}"><title>${esc(labels[i])}: ${esc(fmt(v))}</title></rect>`; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:190px" role="img"><line x1="0" y1="${mid}" x2="${W}" y2="${mid}" stroke="currentColor" opacity=".25"/>${rects}<text x="0" y="${H - 3}" font-size="10" fill="currentColor" opacity=".6">${esc(labels[0] || '')}</text><text x="${W}" y="${H - 3}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${esc(labels[labels.length - 1] || '')}</text></svg>`;
  };
  const days = n => Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400e3).toISOString().slice(0, 10));
  const map = (rows, k, v) => new Map(rows.map(r => [r[k], r[v]]));

  require('./revenue_sources').register(app, ctx, h, page, tbl);
  require('./revenue_payouts').register(app, ctx, h, { balanceOf, payoutsOn, flw, transferEvent, tbl, page });
  app.get('/admin/revenue/charts', (req, res) => {
    if (!owner(req, res)) return;
    h.flush(); h.sync(db);
    const n = { '7': 7, '30': 30, '90': 90 }[req.query.range] || 30, ds = days(n), from = ds[0];
    const net = map(db.prepare("SELECT day, SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE -amount_kobo END) v FROM revenue_ledger WHERE test=0 AND day>=? GROUP BY day").all(from), 'day', 'v');
    const act = map(db.prepare('SELECT day, COUNT(*) v FROM activity_events WHERE day>=? GROUP BY day').all(from), 'day', 'v');
    const dat = map(db.prepare('SELECT day, SUM(bytes) v FROM data_usage_daily WHERE day>=? GROUP BY day').all(from), 'day', 'v');
    const ai = map(db.prepare('SELECT day, SUM(calls) v FROM ai_usage_daily WHERE day>=? GROUP BY day').all(from), 'day', 'v');
    const wk = db.prepare("SELECT date(day,'weekday 0','-6 days') w, SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE 0 END) r, SUM(CASE kind WHEN 'expense' THEN amount_kobo ELSE 0 END) e FROM revenue_ledger WHERE test=0 GROUP BY w ORDER BY w DESC LIMIT 12").all();
    const mo = db.prepare("SELECT strftime('%Y-%m', day) m, SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE 0 END) r, SUM(CASE kind WHEN 'expense' THEN amount_kobo ELSE 0 END) e FROM revenue_ledger WHERE test=0 GROUP BY m ORDER BY m DESC LIMIT 12").all();
    const ch = (t, vals, f) => `<div class="card"><h3>${t}</h3>${bars(ds, ds.map(d => vals.get(d) || 0), f)}</div>`;
    res.send(page('Charts', '/admin/revenue/charts', `<p>${[7, 30, 90].map(r => `<a class="btn${r === n ? '' : ' ghost'}" href="/admin/revenue/charts?range=${r}" style="margin-right:6px">Last ${r} days</a>`).join('')}</p>
${ch('Net money per day (₦)', net, v => '₦' + naira(v))}${ch('Activities per day', act, v => String(v))}${ch('Data sent per day', dat, mb)}${ch('AI questions per day', ai, v => String(v))}
<div class="card"><h3>Weeks (Monday start)</h3>${tbl(['Week from', 'Revenue', 'Expenses', 'Net'], wk.map(r => [r.w, '₦' + naira(r.r), '₦' + naira(r.e), '₦' + naira(r.r - r.e)]))}</div>
<div class="card"><h3>Months</h3>${tbl(['Month', 'Revenue', 'Expenses', 'Net'], mo.map(r => [`<a href="/admin/revenue/report?month=${r.m}">${r.m}</a>`, '₦' + naira(r.r), '₦' + naira(r.e), '₦' + naira(r.r - r.e)]))}</div>`, req));
  });

  const priceOf = p => { const v = (db.prepare('SELECT v FROM revenue_settings WHERE k=?').get('ai_price_' + p) || {}).v || ''; const [a, b] = v.split(',').map(Number); return { i: a || 0, o: b || 0, set: !!v }; };
  const costOf = (r, pr) => Math.round(((r.in_tok * pr.i + r.out_tok * pr.o) / 1e6) * 100);
  app.get('/admin/revenue/ai', (req, res) => {
    if (!owner(req, res)) return;
    const n = { '7': 7, '30': 30, '90': 90 }[req.query.range] || 30, from = days(n)[0];
    const rows = db.prepare('SELECT provider, model, SUM(calls) calls, SUM(in_tok) in_tok, SUM(out_tok) out_tok, SUM(fails) fails, SUM(limits) limits FROM ai_usage_daily WHERE day>=? GROUP BY provider, model ORDER BY calls DESC').all(from);
    const provs = [...new Set(['groq', 'cerebras', 'nvidia', 'cloudflare', 'openrouter', 'github', 'gemini', 'mistral', 'deepseek', 'openai', 'claude', ...rows.map(r => r.provider)])];
    let total = 0;
    const body = rows.map(r => { const c = costOf(r, priceOf(r.provider)); total += c; return [esc(r.provider), esc(r.model), r.calls.toLocaleString(), r.in_tok.toLocaleString(), r.out_tok.toLocaleString(), r.fails + ' / ' + r.limits, priceOf(r.provider).set ? '₦' + naira(c) : '<span class="mut">no price set</span>']; });
    res.send(page('AI usage', '/admin/revenue/ai', `<p>${[7, 30, 90].map(r => `<a class="btn${r === n ? '' : ' ghost'}" href="/admin/revenue/ai?range=${r}" style="margin-right:6px">Last ${r} days</a>`).join('')}</p>
<div class="card"><h3>Every AI call, by provider and model</h3>${tbl(['Provider', 'Model', 'Answers', 'Tokens in', 'Tokens out', 'Failed / limit', 'Estimated cost'], body)}<p class="mut" style="font-size:12px">Estimated AI cost for this period: <b>₦${naira(total)}</b> (only providers with a price below). Free plans cost nothing, so leave their price empty. This is an estimate: put the real bill in the ledger as an AI expense.</p></div>
<div class="card"><h3>Spending limit</h3><p>This month so far (estimate): <b>₦${naira(aiMonthCostKobo(db))}</b>. ${Number(process.env.AI_MONTHLY_BUDGET_NGN) > 0 ? 'Monthly limit: <b>₦' + Number(process.env.AI_MONTHLY_BUDGET_NGN).toLocaleString() + '</b>. Paid providers (OpenAI, Claude, DeepSeek) are used only when the free ones cannot answer, and stop for the month at the limit.' : 'No limit set. Add the Railway variable <code>AI_MONTHLY_BUDGET_NGN</code> (for example 5000) to stop paid providers once that much is used. Free providers (Groq, OpenRouter) are always tried first.'}</p><p class="mut" style="font-size:12px">The limit only works for providers whose price you have entered below.</p></div>
<div class="card"><h3>Prices (₦ per one million tokens)</h3><form method="post" action="/admin/revenue/ai-price" style="display:grid;gap:8px;max-width:520px">${provs.map(p => { const x = priceOf(p); return `<label style="display:flex;gap:8px;align-items:center"><span style="width:110px">${esc(p)}</span><input name="in_${esc(p)}" placeholder="in" value="${x.set ? x.i : ''}" inputmode="decimal" style="width:100px"><input name="out_${esc(p)}" placeholder="out" value="${x.set ? x.o : ''}" inputmode="decimal" style="width:100px"></label>`; }).join('')}<button class="btn" style="width:120px">Save prices</button></form><p class="mut" style="font-size:12px">Look up each provider's price in its own dashboard.</p></div>`, req));
  });
  app.post('/admin/revenue/ai-price', (req, res) => {
    if (!owner(req, res)) return;
    const b = req.body || {};
    for (const p of ['groq', 'cerebras', 'nvidia', 'cloudflare', 'openrouter', 'github', 'gemini', 'mistral', 'deepseek', 'openai', 'claude']) {
      const i = String(b['in_' + p] || '').replace(/,/g, ''), o = String(b['out_' + p] || '').replace(/,/g, '');
      const v = i === '' && o === '' ? '' : (Number(i) >= 0 && Number(o) >= 0 ? Number(i) + ',' + Number(o) : null);
      if (v === null) continue;
      if (v === '') db.prepare('DELETE FROM revenue_settings WHERE k=?').run('ai_price_' + p);
      else db.prepare('INSERT INTO revenue_settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run('ai_price_' + p, v);
    }
    res.redirect('/admin/revenue/ai');
  });

  app.get('/admin/revenue/report', (req, res) => {
    if (!owner(req, res)) return;
    h.flush(); h.sync(db);
    const months = db.prepare("SELECT DISTINCT strftime('%Y-%m', day) m FROM revenue_ledger UNION SELECT strftime('%Y-%m','now') ORDER BY m DESC LIMIT 24").all().map(r => r.m);
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : months[0], a = m + '-01', z = m + '-31';
    const g = (sql, ...x) => db.prepare(sql).all(...x), one = (sql, ...x) => Object.values(db.prepare(sql).get(...x) || { v: 0 })[0] || 0;
    const money = g("SELECT kind, channel, SUM(amount_kobo) s, COUNT(*) n FROM revenue_ledger WHERE test=0 AND day>=? AND day<=? GROUP BY kind, channel ORDER BY kind DESC, s DESC", a, z);
    const rev = money.filter(r => r.kind === 'revenue').reduce((t, r) => t + r.s, 0), exp = money.filter(r => r.kind === 'expense').reduce((t, r) => t + r.s, 0);
    const acts = g('SELECT type, COUNT(*) n, COALESCE(SUM(bytes),0) b FROM activity_events WHERE day>=? AND day<=? GROUP BY type ORDER BY n DESC', a, z);
    const cats = g('SELECT category, SUM(bytes) b FROM data_usage_daily WHERE day>=? AND day<=? GROUP BY category ORDER BY b DESC', a, z);
    const ai = g('SELECT provider, model, SUM(calls) calls, SUM(in_tok) in_tok, SUM(out_tok) out_tok FROM ai_usage_daily WHERE day>=? AND day<=? GROUP BY provider, model ORDER BY calls DESC', a, z);
    const [yy, mm] = m.split('-').map(Number), paid = one("SELECT COALESCE(SUM(amount_kobo),0) v FROM payout_records WHERE status='paid' AND ts>=? AND ts<?", Date.UTC(yy, mm - 1, 1), Date.UTC(yy, mm, 1));
    const rc = reconcile(db);
    res.send(page('Monthly report', '/admin/revenue/report', `<style>@media print{.btn,nav,header,footer,form{display:none!important}}</style><p><form method="get" style="display:flex;gap:8px;align-items:center"><select name="month" onchange="this.form.submit()">${months.map(x => `<option${x === m ? ' selected' : ''}>${x}</option>`).join('')}</select> <button type="button" class="btn ghost" onclick="window.print()">Print or save as PDF</button> <a class="btn ghost" href="/admin/revenue.csv?month=${m}">Ledger CSV</a></form></p>
<div class="card"><h3>Studies Hub &middot; ${m}</h3>${tbl(['', 'Amount'], [['Gross revenue', '₦' + naira(rev)], ['Expenses', '₦' + naira(exp)], ['<b>Net earnings</b>', '<b>₦' + naira(rev - exp) + '</b>'], ['Paid out to owner', '₦' + naira(paid)]])}</div>
<div class="card"><h3>Money by channel</h3>${tbl(['Channel', 'Entries', 'Amount'], money.map(r => [esc((r.kind === 'revenue' ? CHANNELS : EXPENSES)[r.channel] || r.channel) + (r.kind === 'expense' ? ' (expense)' : ''), r.n, (r.kind === 'expense' ? '−' : '') + '₦' + naira(r.s)]))}</div>
<div class="card"><h3>Activity</h3>${tbl(['Activity', 'Count', 'Data'], acts.map(r => [esc(r.type.replace(/_/g, ' ')), r.n.toLocaleString(), mb(r.b)]))}</div>
<div class="card"><h3>Data sent</h3>${tbl(['Type', 'Data'], cats.map(r => [esc(r.category), mb(r.b)]))}</div>
<div class="card"><h3>AI</h3>${tbl(['Provider', 'Model', 'Answers', 'Tokens'], ai.map(r => [esc(r.provider), esc(r.model), r.calls.toLocaleString(), (r.in_tok + r.out_tok).toLocaleString()]))}</div>
<p class="mut">Ledger check: ${rc.issues.length ? rc.issues.length + ' item(s) need a look (see Checks).' : 'everything matches the payment records.'}</p>`, req));
  });

  app.get('/admin/revenue/check', (req, res) => {
    if (!owner(req, res)) return;
    h.flush();
    const rc = reconcile(db);
    res.send(page('Checks', '/admin/revenue/check', `<div class="card"><h3>${rc.issues.length ? rc.issues.length + ' thing(s) need a look' : 'Everything matches'}</h3><p class="mut">Checked ${rc.sales} material sale(s) and ${rc.fees} lecturer-sale fee(s) against the ledger. Balance: earnings ₦${naira(rc.balance.net)}, withdrawn or pending ₦${naira(rc.balance.out)}, available ₦${naira(rc.balance.available)}.</p>
${rc.issues.length ? '<ul>' + rc.issues.map(i => `<li>${esc(i.text)}</li>`).join('') + '</ul>' : ''}
<form method="post" action="/admin/revenue/check/fix"><button class="btn">${rc.issues.some(i => i.kind === 'missing' || i.kind === 'orphan') ? 'Fix what can be fixed' : 'Check again'}</button></form><p class="mut" style="font-size:12px">Fixing adds missing sales to the ledger and adds an opposite entry for any sale whose payment record has gone. Nothing is ever edited or deleted.</p></div>`, req));
  });
  app.post('/admin/revenue/check/fix', (req, res) => {
    if (!owner(req, res)) return;
    h.sync(db);
    const add = db.prepare("INSERT OR IGNORE INTO revenue_ledger(ts,day,kind,channel,amount_kobo,ref,source,user_id,note) SELECT ?,?,'expense','other_expense',amount_kobo,?,'auto',user_id,? FROM revenue_ledger WHERE ref=?");
    for (const i of reconcile(db).issues) if (i.kind === 'orphan') add.run(Date.now(), DAY(), 'reversal:' + i.ref, 'Reversal: the payment record for ' + i.ref + ' no longer exists.', i.ref);
    res.redirect('/admin/revenue/check');
  });
}
module.exports = { register, aiUsage, aiMonthCostKobo, transferEvent, reconcile, balanceOf, payoutsOn, flw, init };
