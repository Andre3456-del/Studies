// Studies Hub Activity Revenue Engine.
// Measures what people do on the site and how much data the server sends, and keeps an append-only money ledger.
// Rules: activity and data are measurements, never money. Only recorded payments (material sales, lecturer-sale fees) and amounts the owner enters
// from real statements (AdSense, sponsors...) go into the ledger. Nothing is estimated into earnings. Payouts are not built here.
const crypto = require('crypto');

const DAY = () => new Date().toISOString().slice(0, 10);
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|uptime|curl|wget|python-requests/i;
const naira = k => (Number(k || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mb = b => b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(1) + ' MB';

let dbRef = null;
const queue = [];                 // activity events waiting to be saved (saved in batches, never one by one)
const usage = new Map();          // 'day|category' -> { bytes, reqs }
const seen = new Map();           // dedupe: same person + same thing within 10 minutes counts once

function init(db) {
  dbRef = db;
  db.exec(`CREATE TABLE IF NOT EXISTS activity_events(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, type TEXT NOT NULL, user_id INTEGER, who TEXT, resource TEXT, bytes INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_act_day ON activity_events(day, type);
CREATE TABLE IF NOT EXISTS data_usage_daily(day TEXT NOT NULL, category TEXT NOT NULL, bytes INTEGER DEFAULT 0, reqs INTEGER DEFAULT 0, PRIMARY KEY(day, category));
CREATE TABLE IF NOT EXISTS revenue_ledger(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('revenue','expense')), channel TEXT NOT NULL, amount_kobo INTEGER NOT NULL, ref TEXT UNIQUE NOT NULL, source TEXT NOT NULL, user_id INTEGER, note TEXT, test INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_led_day ON revenue_ledger(day);
CREATE TABLE IF NOT EXISTS revenue_settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON revenue_ledger BEGIN SELECT RAISE(ABORT, 'The ledger cannot be changed. Add a correcting entry instead.'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON revenue_ledger BEGIN SELECT RAISE(ABORT, 'The ledger cannot be changed. Add a correcting entry instead.'); END;`);
}

function flush() {
  if (!dbRef) return;
  try {
    dbRef.exec('BEGIN');
    const ie = dbRef.prepare('INSERT INTO activity_events(ts,day,type,user_id,who,resource,bytes) VALUES(?,?,?,?,?,?,?)');
    for (const e of queue.splice(0)) ie.run(e.ts, e.day, e.type, e.user_id, e.who, e.resource, e.bytes);
    const iu = dbRef.prepare('INSERT INTO data_usage_daily(day,category,bytes,reqs) VALUES(?,?,?,?) ON CONFLICT(day,category) DO UPDATE SET bytes=bytes+excluded.bytes, reqs=reqs+excluded.reqs');
    for (const [k, v] of usage) { const [d, c] = k.split('|'); iu.run(d, c, v.bytes, v.reqs); }
    usage.clear();
    dbRef.exec('COMMIT');
  } catch (e) { try { dbRef.exec('ROLLBACK'); } catch (x) { /* nothing open */ } }
  const cut = Date.now() - 10 * 60e3;
  for (const [k, t] of seen) if (t < cut) seen.delete(k);
}

function bytesOf(c, enc) { return Buffer.isBuffer(c) ? c.length : typeof c === 'string' ? Buffer.byteLength(c, typeof enc === 'string' ? enc : 'utf8') : 0; }

function record(req, res, out) {
  const ua = String(req.headers['user-agent'] || '');
  if (BOT.test(ua)) return;
  const p = req.path || '', day = DAY(), m = req.method;
  const ct = String(res.getHeader('content-type') || '');
  let cat = 'other';
  if (/^\/p\/[^/]+\/raw/.test(p) || /pdf|video|audio|image|octet/.test(ct)) cat = 'files';
  else if (/^\/api\/chat(\/|$)/.test(p)) cat = 'ai';
  else if (p.indexOf('/api/') === 0) cat = 'api';
  else if (/html/.test(ct)) cat = 'pages';
  const add = (c, b) => { const k = day + '|' + c, v = usage.get(k) || { bytes: 0, reqs: 0 }; v.bytes += b; v.reqs++; usage.set(k, v); };
  add(cat, out);
  const inb = Number(req.headers['content-length']) || 0;
  if (inb > 0 && m !== 'GET') add('uploads', inb);
  if (res.statusCode >= 400) return;
  const uid = req.user && req.user.id || null;
  const who = uid ? null : crypto.createHash('sha1').update((req.ip || '') + day).digest('hex').slice(0, 10);
  const ev = (type, resource, bytes, dedupe) => {
    if (dedupe) { const k = type + '|' + (uid || who) + '|' + resource; if (seen.has(k)) return; seen.set(k, Date.now()); }
    if (queue.length < 5000) queue.push({ ts: Date.now(), day, type, user_id: uid, who, resource: String(resource || '').slice(0, 120), bytes: bytes || 0 });
  };
  if (m === 'GET') {
    let mm;
    if ((mm = /^\/p\/([^/]+)\/raw/.exec(p))) ev('document_download', mm[1], out, true);
    else if ((mm = /^\/p\/([^/]+)\/?$/.exec(p))) ev('document_open', mm[1], out, true);
    else if (/html/.test(ct)) ev('page_view', p.slice(0, 100), out, true);
    else if (/video/.test(ct)) ev('video_play', p.slice(0, 100), out, true);
  } else if (m === 'POST') {
    if (p === '/api/chat') ev('ai_request', '', out, false);
    else if (p === '/api/chat/voice') ev('ai_request', 'voice', out, false);
    else if (p === '/api/messages/send') ev('chat_message', '', 0, false);
    else if (/upload/.test(p) && inb > 0) ev('material_upload', p.slice(0, 100), inb, false);
  }
}

// Express middleware: counts what the server sends. Saves nothing during the request.
function tracker(db) {
  init(db);
  const t = setInterval(flush, 30000); if (t.unref) t.unref();
  const clean = setInterval(() => { try { db.prepare('DELETE FROM activity_events WHERE ts < ?').run(Date.now() - 120 * 86400e3); } catch (e) { /* retry later */ } }, 6 * 3600e3); if (clean.unref) clean.unref();
  return (req, res, next) => {
    let out = 0; const w = res.write, e = res.end;
    res.write = function (c, enc) { out += bytesOf(c, enc); return w.apply(this, arguments); };
    res.end = function (c, enc) { if (c && typeof c !== 'function') out += bytesOf(c, enc); return e.apply(this, arguments); };
    res.on('finish', () => { try { record(req, res, out); } catch (x) { /* measuring must never break the site */ } });
    next();
  };
}

// Real recorded payments become ledger rows, once each (the ref is unique, so running this again changes nothing).
function sync(db) {
  try {
    const add = db.prepare("INSERT OR IGNORE INTO revenue_ledger(ts,day,kind,channel,amount_kobo,ref,source,user_id,note) VALUES(?,?,?,?,?,?,?,?,?)");
    const sales = db.prepare("SELECT pu.id, pu.user_id, pu.amount, pu.created_at, pg.title FROM purchases pu JOIN pages pg ON pg.id=pu.page_id WHERE pu.status='approved' AND pu.amount > 0 AND (pg.author_id IS NULL OR pg.author_id IN (SELECT id FROM users WHERE role='admin'))").all();
    for (const s of sales) { const t = Date.parse(String(s.created_at).replace(' ', 'T') + 'Z') || Date.now(); add.run(t, new Date(t).toISOString().slice(0, 10), 'revenue', 'materials', s.amount, 'purchase:' + s.id, 'auto', s.user_id, 'Sale: ' + String(s.title || '').slice(0, 80)); }
    let sp = []; try { sp = db.prepare("SELECT tx_ref, user_id, amount_kobo, created_at FROM flw_payments WHERE kind='sponsor' AND status='paid' AND amount_kobo > 0").all(); } catch (e) { sp = []; }
    for (const x of sp) { const t = Number(x.created_at) || Date.now(); add.run(t, new Date(t).toISOString().slice(0, 10), 'revenue', 'sponsorship', x.amount_kobo, 'sponsor:' + x.tx_ref, 'auto', x.user_id, 'Sponsored post payment'); }
    let fees = []; try { fees = db.prepare('SELECT tx_ref, buyer_id, fee_kobo, created_at, page_id FROM seller_sales WHERE fee_kobo > 0').all(); } catch (e) { fees = []; }
    for (const f of fees) { const t = Number(f.created_at) || Date.now(); add.run(t, new Date(t).toISOString().slice(0, 10), 'revenue', 'commissions', f.fee_kobo, 'fee:' + f.tx_ref, 'auto', f.buyer_id, 'Fee on a lecturer sale'); }
  } catch (e) { console.error('Revenue sync failed:', e.message); }
}

const CHANNELS = { advertising: 'Advertising (AdSense and others)', subscriptions: 'Subscriptions', materials: 'Material sales', commissions: 'Lecturer-sale fees', sponsorship: 'Sponsorship', telecom: 'Telecom partnership', other_revenue: 'Other revenue' };
const EXPENSES = { ai: 'AI services', hosting: 'Hosting and servers', payment_fees: 'Payment fees', data: 'Data and bandwidth', other_expense: 'Other expense' };

function register(app, ctx) {
  const { db, layout, esc, isCentral } = ctx;
  init(db);
  sync(db);
  const t = setInterval(() => sync(db), 10 * 60e3); if (t.unref) t.unref();
  const owner = (req, res) => { if (!req.user || !isCentral(req.user)) { res.status(403).send('Only the owner can open this.'); return false; } return true; };
  const since = r => r === 'all' ? '0000-00-00' : new Date(Date.now() - ({ '7': 7, '30': 30, '90': 90 }[r] || 30) * 86400e3).toISOString().slice(0, 10);

  require('./revenue_more').register(app, ctx, { naira, mb, DAY, CHANNELS, EXPENSES, owner, flush, sync });
  app.get('/admin/revenue', (req, res) => {
    if (!owner(req, res)) return;
    flush(); sync(db);
    const range = ['7', '30', '90', 'all'].includes(req.query.range) ? req.query.range : '30', from = since(range);
    const g = (sql, ...a) => db.prepare(sql).all(...a);
    const one = (sql, ...a) => Object.values(db.prepare(sql).get(...a) || { v: 0 })[0] || 0;
    const rev = one("SELECT COALESCE(SUM(amount_kobo),0) v FROM revenue_ledger WHERE kind='revenue' AND test=0 AND day>=?", from);
    const exp = one("SELECT COALESCE(SUM(amount_kobo),0) v FROM revenue_ledger WHERE kind='expense' AND test=0 AND day>=?", from);
    const acts = one('SELECT COUNT(*) v FROM activity_events WHERE day>=?', from);
    const bytes = one('SELECT COALESCE(SUM(bytes),0) v FROM data_usage_daily WHERE day>=?', from);
    const perCh = g("SELECT kind, channel, SUM(amount_kobo) s, COUNT(*) n FROM revenue_ledger WHERE test=0 AND day>=? GROUP BY kind, channel ORDER BY kind DESC, s DESC", from);
    const perAct = g('SELECT type, COUNT(*) n, COALESCE(SUM(bytes),0) b FROM activity_events WHERE day>=? GROUP BY type ORDER BY n DESC', from);
    const perCat = g('SELECT category, SUM(bytes) b, SUM(reqs) r FROM data_usage_daily WHERE day>=? GROUP BY category ORDER BY b DESC', from);
    const daily = g('SELECT d.day, (SELECT COUNT(*) FROM activity_events a WHERE a.day=d.day) acts, d.b, (SELECT COALESCE(SUM(CASE kind WHEN \'revenue\' THEN amount_kobo ELSE -amount_kobo END),0) FROM revenue_ledger l WHERE l.day=d.day AND l.test=0) net FROM (SELECT day, SUM(bytes) b FROM data_usage_daily WHERE day>=? GROUP BY day) d ORDER BY d.day DESC LIMIT 14', from);
    const perUser = g("SELECT u.name, SUM(l.amount_kobo) s, COUNT(*) n FROM revenue_ledger l JOIN users u ON u.id=l.user_id WHERE l.kind='revenue' AND l.test=0 AND l.day>=? GROUP BY l.user_id ORDER BY s DESC LIMIT 10", from);
    const tx = g('SELECT * FROM revenue_ledger WHERE test=0 ORDER BY id DESC LIMIT 40');
    const perGb = Number((db.prepare("SELECT v FROM revenue_settings WHERE k='data_cost_per_gb'").get() || {}).v) || 0;
    const est = perGb ? Math.round(bytes / 1073741824 * perGb * 100) : 0;
    const nm = (o, k) => o[k] || k;
    const tile = (l, v, s) => `<div class="card" style="flex:1 1 170px;margin:0"><div class="mut" style="font-size:12px">${l}</div><div style="font-size:22px;font-weight:700;margin:4px 0">${v}</div><div class="mut" style="font-size:12px">${s || ''}</div></div>`;
    const tbl = (head, rows) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>${head.map(h => `<th style="text-align:left;padding:6px;font-size:12px" class="mut">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td style="padding:7px 6px;border-top:1px solid var(--line,#2a3040)">${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="mut" style="padding:8px 6px">Nothing recorded yet.</td></tr>`}</tbody></table></div>`;
    const sel = (name, o) => `<select name="${name}" required>${Object.keys(o).map(k => `<option value="${k}">${esc(o[k])}</option>`).join('')}</select>`;
    res.send(layout('Platform Revenue Analytics', `<p class="mut"><a href="/admin">&larr; Admin</a></p><h1>Platform Revenue Analytics</h1><p style="display:flex;flex-wrap:wrap;gap:6px">${[['/admin/revenue', 'Overview'], ['/admin/revenue/charts', 'Charts'], ['/admin/revenue/report', 'Monthly report'], ['/admin/revenue/ai', 'AI usage'], ['/admin/revenue/partners', 'Sponsors'], ['/admin/revenue/import', 'AdSense import'], ['/admin/revenue/payouts', 'Withdrawals'], ['/admin/revenue/check', 'Checks']].map(([u, t]) => `<a class="btn${u === '/admin/revenue' ? '' : ' ghost'}" href="${u}">${t}</a>`).join('')}</p>
<p class="mut">Only recorded money is counted as earnings: material sales and lecturer-sale fees are added automatically; AdSense, sponsors, subscriptions and expenses are entered by you from real statements. Activity and data are measurements, never money. Payouts are not switched on.</p>
<p>${['7', '30', '90', 'all'].map(r => `<a class="btn${r === range ? '' : ' ghost'}" href="/admin/revenue?range=${r}" style="margin-right:6px">${r === 'all' ? 'All time' : 'Last ' + r + ' days'}</a>`).join('')} <a class="btn ghost" href="/admin/revenue.csv">Download ledger (CSV)</a></p>
<div style="display:flex;flex-wrap:wrap;gap:10px;margin:12px 0">${tile('Net earnings', '₦' + naira(rev - exp), 'Revenue minus expenses in the ledger')}${tile('Gross revenue', '₦' + naira(rev), 'Recorded money in')}${tile('Expenses', '₦' + naira(exp), 'Recorded money out')}${tile('Activities', acts.toLocaleString(), 'Counted once per person per 10 minutes')}${tile('Data sent', mb(bytes), 'Measured at the server' + (perGb ? ' &middot; about ₦' + naira(est) + ' at ₦' + perGb + '/GB (estimate, not in earnings)' : ''))}</div>
<div class="card"><h3>Money by channel</h3>${tbl(['Channel', 'Entries', 'Amount'], perCh.map(r => [esc(nm(r.kind === 'revenue' ? CHANNELS : EXPENSES, r.channel)) + (r.kind === 'expense' ? ' <small class="mut">(expense)</small>' : ''), r.n, (r.kind === 'expense' ? '−' : '') + '₦' + naira(r.s)]))}</div>
<div class="card"><h3>Activity</h3>${tbl(['Activity', 'Count', 'Data'], perAct.map(r => [esc(r.type.replace(/_/g, ' ')), r.n.toLocaleString(), mb(r.b)]))}<p class="mut" style="font-size:12px">Search engines and other robots are left out. Messages are only counted, never read.</p></div>
<div class="card"><h3>Data sent by type</h3>${tbl(['Type', 'Requests', 'Data'], perCat.map(r => [esc(r.category), r.r.toLocaleString(), mb(r.b)]))}</div>
<div class="card"><h3>Last days</h3>${tbl(['Day', 'Activities', 'Data', 'Net money'], daily.map(r => [r.day, r.acts.toLocaleString(), mb(r.b), '₦' + naira(r.net)]))}</div>
<div class="card"><h3>Revenue per user (top 10)</h3>${tbl(['Person', 'Payments', 'Amount'], perUser.map(r => [esc(r.name), r.n, '₦' + naira(r.s)]))}</div>
<div class="card"><h3>Add an entry from a real statement</h3><form method="post" action="/admin/revenue/entry" style="display:flex;flex-wrap:wrap;gap:8px;align-items:end"><input type="hidden" name="nonce" value="${crypto.randomBytes(8).toString('hex')}"><label>Money in${'<br>'}${sel('channel', CHANNELS)}</label><label>or money out${'<br>'}<select name="expense"><option value="">—</option>${Object.keys(EXPENSES).map(k => `<option value="${k}">${esc(EXPENSES[k])}</option>`).join('')}</select></label><label>Amount (₦)<br><input name="amount" inputmode="decimal" required style="width:130px"></label><label>Date<br><input type="date" name="day" value="${DAY()}" required></label><label style="flex:1 1 200px">Note<br><input name="note" maxlength="120" style="width:100%" placeholder="e.g. AdSense payment, Nov 2026"></label><button class="btn">Add</button></form><p class="mut" style="font-size:12px">If you choose something under "money out" it is recorded as an expense. Entries can never be edited or deleted; to fix a mistake add the same amount as the opposite kind.</p></div>
<div class="card"><h3>Estimate of data cost</h3><form method="post" action="/admin/revenue/setting" style="display:flex;gap:8px;align-items:end"><label>Cost of 1 GB of data (₦)<br><input name="v" inputmode="decimal" value="${perGb || ''}" style="width:140px"></label><button class="btn">Save</button></form><p class="mut" style="font-size:12px">Only used for the estimate under "Data sent". It is never added to earnings.</p></div>
<div class="card"><h3>Latest ledger entries</h3>${tbl(['Date', 'Channel', 'Amount', 'Note'], tx.map(r => [r.day, esc(nm(r.kind === 'revenue' ? CHANNELS : EXPENSES, r.channel)), (r.kind === 'expense' ? '−' : '') + '₦' + naira(Math.abs(r.amount_kobo)), esc(r.note || '') + (r.source === 'auto' ? ' <small class="mut">(automatic)</small>' : '')]))}</div>`, req.user));
  });

  app.post('/admin/revenue/entry', (req, res) => {
    if (!owner(req, res)) return;
    const b = req.body || {}, amt = Math.round(Number(String(b.amount || '').replace(/,/g, '')) * 100), day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') ? b.day : DAY();
    const nonce = String(b.nonce || '').replace(/[^a-f0-9]/g, '').slice(0, 32);
    const expense = EXPENSES[b.expense] ? b.expense : '', channel = expense || (CHANNELS[b.channel] ? b.channel : '');
    if (!nonce || !channel || !(amt > 0) || amt > 1e13) return res.status(400).send(layout('Platform Revenue Analytics', '<p class="mut"><a href="/admin/revenue">&larr; Back</a></p><h1>Not saved</h1><p>Choose a channel and type a positive amount.</p>', req.user));
    db.prepare('INSERT OR IGNORE INTO revenue_ledger(ts,day,kind,channel,amount_kobo,ref,source,user_id,note) VALUES(?,?,?,?,?,?,?,?,?)').run(Date.now(), day, expense ? 'expense' : 'revenue', channel, amt, 'manual:' + nonce, 'manual', req.user.id, String(b.note || '').slice(0, 120));
    res.redirect('/admin/revenue');
  });
  app.post('/admin/revenue/setting', (req, res) => {
    if (!owner(req, res)) return;
    const v = Number(String((req.body || {}).v || '').replace(/,/g, ''));
    if (v >= 0 && v < 1e7) db.prepare("INSERT INTO revenue_settings(k,v) VALUES('data_cost_per_gb',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(v));
    res.redirect('/admin/revenue');
  });
  app.get('/admin/revenue.csv', (req, res) => {
    if (!owner(req, res)) return;
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const mo = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : '';
    const rows = (mo ? db.prepare('SELECT * FROM revenue_ledger WHERE test=0 AND day>=? AND day<=? ORDER BY id').all(mo + '-01', mo + '-31') : db.prepare('SELECT * FROM revenue_ledger WHERE test=0 ORDER BY id').all());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="studies-hub-ledger.csv"');
    res.send('Date,Type,Channel,Amount (NGN),Source,Reference,Note\n' + rows.map(r => [r.day, r.kind, r.channel, (r.amount_kobo / 100).toFixed(2), r.source, r.ref, r.note].map(q).join(',')).join('\n'));
  });
}

module.exports = { tracker, register, flush, sync, init };
