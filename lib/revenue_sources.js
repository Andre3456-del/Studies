// Revenue part three: real income sources. AdSense earnings come in from the AdSense report file; sponsors and telecom partners are tracked as agreements
// and only become earnings when the owner marks the money as received. Sponsored-post payments made on the site are added automatically (see revenue.js).
const crypto = require('crypto');

function init(db) {
  db.exec("CREATE TABLE IF NOT EXISTS revenue_agreements(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, expected_kobo INTEGER NOT NULL, due_day TEXT, status TEXT NOT NULL DEFAULT 'expected', received_kobo INTEGER, received_day TEXT, note TEXT)");
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Reads an AdSense report (CSV or tab separated). Returns { rows:[{day, kobo}], error }.
function parseAdsense(text, rate) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return { rows: [], error: 'The file has no rows.' };
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const split = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };
  let hi = lines.findIndex(l => /date|day|month/i.test(l) && /earning|revenue/i.test(l));
  if (hi < 0) return { rows: [], error: 'Could not find the columns. The file needs a Date (or Day or Month) column and an Estimated earnings column.' };
  const head = split(lines[hi]), di = head.findIndex(h => /^(date|day|month)/i.test(h)), ei = head.findIndex(h => /earning|revenue/i.test(h));
  const byDay = new Map();
  for (const l of lines.slice(hi + 1)) {
    const c = split(l); if (!c[di] || /^total/i.test(c[di])) continue;
    let d = c[di], day = null, m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d))) day = m[0];
    else if ((m = /^(\d{4})-(\d{2})$/.exec(d))) day = m[1] + '-' + m[2] + '-01';
    else if ((m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(d))) day = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    else if ((m = /^([A-Za-z]{3})[A-Za-z]*\.?,?\s+(\d{4})$/.exec(d)) && MONTHS.indexOf(m[1].toLowerCase()) >= 0) day = m[2] + '-' + String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0') + '-01';
    else if ((m = /^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(d)) && MONTHS.indexOf(m[1].toLowerCase()) >= 0) day = m[3] + '-' + String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0') + '-' + m[2].padStart(2, '0');
    const num = Number(String(c[ei] || '').replace(/[^0-9.\-]/g, ''));
    if (!day || !(num > 0)) continue;
    byDay.set(day, (byDay.get(day) || 0) + Math.round(num * rate * 100));
  }
  return { rows: [...byDay].map(([day, kobo]) => ({ day, kobo })).sort((a, b) => a.day < b.day ? -1 : 1) };
}

function register(app, ctx, h, page, tbl) {
  const { db, esc } = ctx;
  const { naira, owner, DAY } = h;
  init(db);

  app.get('/admin/revenue/import', (req, res) => {
    if (!owner(req, res)) return;
    const done = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount_kobo),0) s FROM revenue_ledger WHERE ref LIKE 'adsense:%'").get();
    res.send(page('Import AdSense earnings', '/admin/revenue/import', `<div class="card"><p>In AdSense open <b>Reports</b>, choose the dates, and download the report as <b>CSV</b>. It needs a Date (or Month) column and an Estimated earnings column. Choose the file below (or paste its text), then check the preview before anything is saved.</p>
<form method="post" action="/admin/revenue/import/preview" style="display:grid;gap:10px;max-width:640px"><input type="file" id="f" accept=".csv,.tsv,.txt"><textarea name="csv" id="t" rows="7" required placeholder="Date,Estimated earnings (NGN)&#10;2026-11-01,1250.40" style="width:100%"></textarea>
<label>The amounts are in <select name="cur"><option value="NGN">Naira (₦)</option><option value="USD">US dollars ($)</option></select> &nbsp; Rate if dollars: ₦ <input name="rate" inputmode="decimal" placeholder="e.g. 1500" style="width:110px"> per $1</label><button class="btn" style="width:150px">Preview</button></form>
<script>document.getElementById('f').onchange=function(){var r=new FileReader();r.onload=function(){document.getElementById('t').value=r.result};if(this.files[0])r.readAsText(this.files[0])}</script>
<p class="mut" style="font-size:12px">AdSense calls recent days "estimated" until the month is finalised, so the safest time to import is after the month closes. Running the same import again never adds anything twice. So far ${done.n} AdSense day(s) imported, ₦${naira(done.s)}.</p></div>`, req));
  });
  app.post('/admin/revenue/import/preview', (req, res) => {
    if (!owner(req, res)) return;
    const b = req.body || {}, rate = b.cur === 'USD' ? Number(b.rate) : 1;
    if (!(rate > 0)) return res.status(400).send(page('Import AdSense earnings', '/admin/revenue/import', '<div class="card"><p>Type the naira rate for one dollar.</p><a class="btn" href="/admin/revenue/import">Back</a></div>', req));
    const r = parseAdsense(String(b.csv || '').slice(0, 400000), rate);
    if (r.error || !r.rows.length) return res.status(400).send(page('Import AdSense earnings', '/admin/revenue/import', `<div class="card"><p>${esc(r.error || 'No earnings rows were found.')}</p><a class="btn" href="/admin/revenue/import">Back</a></div>`, req));
    const have = new Set(db.prepare("SELECT ref FROM revenue_ledger WHERE ref LIKE 'adsense:%'").all().map(x => x.ref));
    const fresh = r.rows.filter(x => !have.has('adsense:' + x.day)), total = fresh.reduce((t, x) => t + x.kobo, 0);
    res.send(page('Import AdSense earnings', '/admin/revenue/import', `<div class="card"><h3>Preview</h3><p><b>${fresh.length}</b> new day(s) worth <b>₦${naira(total)}</b>${r.rows.length > fresh.length ? ` (${r.rows.length - fresh.length} already imported, left alone)` : ''}.</p>${tbl(['Date', 'Amount'], r.rows.map(x => [x.day, '₦' + naira(x.kobo) + (have.has('adsense:' + x.day) ? ' <small class="mut">already imported</small>' : '')]))}
<form method="post" action="/admin/revenue/import/save" style="margin-top:10px"><input type="hidden" name="csv" value="${esc(String(b.csv || '').slice(0, 400000))}"><input type="hidden" name="cur" value="${esc(b.cur === 'USD' ? 'USD' : 'NGN')}"><input type="hidden" name="rate" value="${rate}"><button class="btn"${fresh.length ? '' : ' disabled'}>Add to the ledger</button> <a class="btn ghost" href="/admin/revenue/import">Cancel</a></form><p class="mut" style="font-size:12px">Saved entries can never be edited or deleted.</p></div>`, req));
  });
  app.post('/admin/revenue/import/save', (req, res) => {
    if (!owner(req, res)) return;
    const b = req.body || {}, rate = b.cur === 'USD' ? Number(b.rate) : 1;
    const r = parseAdsense(String(b.csv || '').slice(0, 400000), rate > 0 ? rate : 1);
    const add = db.prepare("INSERT OR IGNORE INTO revenue_ledger(ts,day,kind,channel,amount_kobo,ref,source,user_id,note) VALUES(?,?,'revenue','advertising',?,?,'import',?,?)");
    let n = 0; try { db.exec('BEGIN'); for (const x of r.rows) n += Number(add.run(Date.now(), x.day, x.kobo, 'adsense:' + x.day, req.user.id, 'AdSense report' + (b.cur === 'USD' ? ' (converted at ₦' + rate + ' per $1)' : '')).changes); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* none */ } }
    res.send(page('Import AdSense earnings', '/admin/revenue/import', `<div class="card"><p>Added <b>${n}</b> day(s) to the ledger.</p><a class="btn" href="/admin/revenue">See the overview</a></div>`, req));
  });

  const KINDS = { sponsorship: 'Sponsorship', telecom: 'Telecom partnership', subscriptions: 'Subscription deal', other_revenue: 'Other' };
  app.get('/admin/revenue/partners', (req, res) => {
    if (!owner(req, res)) return;
    const rows = db.prepare('SELECT * FROM revenue_agreements ORDER BY (status=\'expected\') DESC, id DESC LIMIT 100').all();
    const pend = rows.filter(r => r.status === 'expected').reduce((t, r) => t + r.expected_kobo, 0);
    res.send(page('Sponsors and partners', '/admin/revenue/partners', `<div class="card"><div class="mut" style="font-size:12px">Agreed but not yet received</div><div style="font-size:24px;font-weight:700">₦${naira(pend)}</div><p class="mut" style="font-size:12px">This is NOT in your earnings. An agreement only becomes earnings when you mark the money as received.</p></div>
<div class="card"><h3>New agreement</h3><form method="post" action="/admin/revenue/partners/add" style="display:flex;flex-wrap:wrap;gap:8px;align-items:end"><label>Who<br><input name="name" required maxlength="80" placeholder="e.g. MTN campus plan"></label><label>Type<br><select name="kind">${Object.keys(KINDS).map(k => `<option value="${k}">${esc(KINDS[k])}</option>`).join('')}</select></label><label>Agreed amount (₦)<br><input name="amount" inputmode="decimal" required style="width:130px"></label><label>Due date<br><input type="date" name="due"></label><label style="flex:1 1 200px">Note<br><input name="note" maxlength="160" style="width:100%"></label><input type="hidden" name="nonce" value="${crypto.randomBytes(8).toString('hex')}"><button class="btn">Add</button></form></div>
<div class="card"><h3>Agreements</h3>${tbl(['Who', 'Type', 'Agreed', 'Due', 'Status', ''], rows.map(r => [esc(r.name) + (r.note ? `<br><small class="mut">${esc(r.note)}</small>` : ''), esc(KINDS[r.kind] || r.kind), '₦' + naira(r.expected_kobo), esc(r.due_day || ''), r.status === 'received' ? 'Received ₦' + naira(r.received_kobo) + ' on ' + esc(r.received_day) : r.status === 'cancelled' ? 'Cancelled' : 'Waiting for money', r.status === 'expected' ? `<form method="post" action="/admin/revenue/partners/received/${r.id}" style="display:flex;gap:4px;flex-wrap:wrap"><input name="amount" inputmode="decimal" value="${(r.expected_kobo / 100).toFixed(2)}" style="width:100px"><input type="date" name="day" value="${DAY()}"><button class="btn">Money received</button></form><form method="post" action="/admin/revenue/partners/cancel/${r.id}" style="margin-top:4px"><button class="btn ghost">Cancel</button></form>` : '']))}</div>`, req));
  });
  app.post('/admin/revenue/partners/add', (req, res) => {
    if (!owner(req, res)) return;
    const b = req.body || {}, amt = Math.round(Number(String(b.amount || '').replace(/,/g, '')) * 100);
    if (String(b.name || '').trim() && amt > 0 && amt < 1e13 && KINDS[b.kind]) {
      const dup = db.prepare("SELECT 1 FROM revenue_agreements WHERE note LIKE ?").get('%[' + String(b.nonce || '').replace(/[^a-f0-9]/g, '') + ']');
      if (!dup) db.prepare('INSERT INTO revenue_agreements(ts,kind,name,expected_kobo,due_day,note) VALUES(?,?,?,?,?,?)').run(Date.now(), b.kind, String(b.name).trim().slice(0, 80), amt, /^\d{4}-\d{2}-\d{2}$/.test(b.due || '') ? b.due : null, String(b.note || '').slice(0, 140) + ' [' + String(b.nonce || '').replace(/[^a-f0-9]/g, '') + ']');
    }
    res.redirect('/admin/revenue/partners');
  });
  app.post('/admin/revenue/partners/received/:id(\\d+)', (req, res) => {
    if (!owner(req, res)) return;
    const a = db.prepare("SELECT * FROM revenue_agreements WHERE id=? AND status='expected'").get(Number(req.params.id)), b = req.body || {};
    const amt = Math.round(Number(String(b.amount || '').replace(/,/g, '')) * 100), day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') ? b.day : DAY();
    if (a && amt > 0 && amt < 1e13) {
      const ch = a.kind === 'telecom' ? 'telecom' : a.kind === 'subscriptions' ? 'subscriptions' : a.kind === 'other_revenue' ? 'other_revenue' : 'sponsorship';
      try {
        db.exec('BEGIN');
        db.prepare("INSERT OR IGNORE INTO revenue_ledger(ts,day,kind,channel,amount_kobo,ref,source,user_id,note) VALUES(?,?,'revenue',?,?,?,'manual',?,?)").run(Date.now(), day, ch, amt, 'agreement:' + a.id, req.user.id, a.name.slice(0, 80));
        db.prepare("UPDATE revenue_agreements SET status='received', received_kobo=?, received_day=? WHERE id=?").run(amt, day, a.id);
        db.exec('COMMIT');
      } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* none */ } }
    }
    res.redirect('/admin/revenue/partners');
  });
  app.post('/admin/revenue/partners/cancel/:id(\\d+)', (req, res) => {
    if (!owner(req, res)) return;
    db.prepare("UPDATE revenue_agreements SET status='cancelled' WHERE id=? AND status='expected'").run(Number(req.params.id));
    res.redirect('/admin/revenue/partners');
  });
}
module.exports = { register, parseAdsense };
