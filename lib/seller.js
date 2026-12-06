'use strict';
// Lecturers sell their own materials. A lecturer adds a bank account once; the site checks the account name against the lecturer's
// profile name (no one approves anything by hand), then creates a Flutterwave "subaccount". When a student pays, Flutterwave itself
// splits the money: the lecturer's price goes to the lecturer, the rest (the system charge, set by the owner) stays with the site.
// The student pays: lecturer's price + system charge.
const cache = new WeakMap();
const KEY = () => process.env.FLUTTERWAVE_SECRET_KEY || process.env.FLW_SECRET_KEY || '';
const WAIT_MS = 24 * 3600 * 1000; // a changed bank account only starts taking money after this long

async function flw(method, path, body) {
  const r = await fetch('https://api.flutterwave.com/v3/' + path, { method, signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + KEY(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && j.status === 'success', j };
}

// Do the two names belong to the same person? Order, case, titles and punctuation do not matter.
const TITLES = /^(prof|dr|mr|mrs|ms|engr|rev|pastor|chief|hon|barr|alh|alhaji|mal|sir|miss)$/;
const tokens = s => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !TITLES.test(w));
function namesMatch(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return false;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common >= Math.min(2, A.size, B.size);
}

function seller(db) {
  if (cache.has(db)) return cache.get(db);
  db.exec(`CREATE TABLE IF NOT EXISTS seller_accounts(user_id INTEGER PRIMARY KEY, bank_code TEXT, bank_name TEXT, account_number TEXT, account_name TEXT, subaccount_id TEXT,
    p_bank_code TEXT, p_bank_name TEXT, p_account_number TEXT, p_account_name TEXT, p_at INTEGER, blocked INTEGER NOT NULL DEFAULT 0, created_at INTEGER)`);
  db.exec('CREATE TABLE IF NOT EXISTS seller_settings(key TEXT PRIMARY KEY, value REAL NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS seller_receipts(tx_ref TEXT PRIMARY KEY)');
  db.exec('CREATE TABLE IF NOT EXISTS seller_payouts(id TEXT PRIMARY KEY, lecturer_id INTEGER, amount REAL, created_at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS seller_log(k TEXT PRIMARY KEY, v TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS seller_sales(tx_ref TEXT PRIMARY KEY, page_id INTEGER, lecturer_id INTEGER, buyer_id INTEGER, lecturer_kobo INTEGER, fee_kobo INTEGER, created_at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS seller_tx(tx_ref TEXT PRIMARY KEY, page_id INTEGER, lecturer_id INTEGER, sub_id TEXT, total_kobo INTEGER, lecturer_kobo INTEGER, sent TEXT, flw_fee REAL, settled REAL, charged REAL, status TEXT, created_at INTEGER)');
  try { db.exec('ALTER TABLE seller_sales ADD COLUMN paid_out INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* already there */ }
  const setting = (k, d) => { const r = db.prepare('SELECT value FROM seller_settings WHERE key=?').get(k); return r ? r.value : d; };
  const api = {
    namesMatch,
    // The system charge: a flat amount in naira plus a percentage of the lecturer's price. Both set by the owner.
    feeSettings: () => ({ flat: setting('fee_flat', 0), pct: setting('fee_pct', 5) }),
    setFee(flat, pct) {
      flat = Number(flat); pct = Number(pct);
      if (!(flat >= 0 && flat <= 5000) || !(pct >= 0 && pct <= 50)) return false;
      for (const [k, v] of [['fee_flat', flat], ['fee_pct', pct]]) db.prepare('INSERT INTO seller_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
      return true;
    },
    // The system charge. It is never lower than a safety floor (5% + 50 naira stamp duty on big sales), because Flutterwave's own fee
    // (up to about 4.1% with VAT on foreign cards) is taken out of the site's share first. If the site's share cannot cover that, Flutterwave
    // does not split the payment at all and the lecturer is paid nothing.
    floorKobo(lecturerKobo) { return Math.round(lecturerKobo * 0.05) + (lecturerKobo > 950000 ? 5000 : 0); },
    feeKobo(lecturerKobo) { const s = api.feeSettings(); return Math.max(Math.round(s.flat * 100 + lecturerKobo * s.pct / 100), api.floorKobo(lecturerKobo)); },
    account: userId => db.prepare('SELECT * FROM seller_accounts WHERE user_id=?').get(userId) || null,
    active(userId) { const a = api.account(userId); return a && a.subaccount_id && !a.blocked ? a : null; },
    // What a student pays for a page: the lecturer's price plus the system charge (just the price when no lecturer is selling it).
    total(page, def) {
      const base = page.price_kobo || def;
      return page.author_id && api.active(page.author_id) ? base + api.feeKobo(base) : base;
    },
    // The Flutterwave split for a page, or null.
    split(page, def) {
      const a = page.author_id ? api.active(page.author_id) : null;
      return a ? { id: a.subaccount_id, lecturerKobo: page.price_kobo || def } : null;
    },
    // A lecturer sets (or clears) the price of one of their own uploads. Returns an error text, or '' when saved.
    setPrice(pageId, userId, ngn) {
      const p = db.prepare('SELECT id FROM pages WHERE id=? AND author_id=?').get(pageId, userId);
      if (!p) return 'That upload is not yours.';
      ngn = Math.round(Number(ngn) || 0);
      if (ngn === 0) { db.prepare('UPDATE pages SET paid=0, price_kobo=NULL WHERE id=?').run(pageId); return ''; }
      if (!api.active(userId)) return 'Add your bank account first (Sell your materials) before setting a price.';
      if (ngn < 100 || ngn > 100000) return 'Choose a price between ₦100 and ₦100,000, or 0 to make it free.';
      db.prepare('UPDATE pages SET paid=1, price_kobo=? WHERE id=?').run(ngn * 100, pageId);
      return '';
    },
    // Remember exactly what we asked Flutterwave to split (the check page shows it).
    logSent(txRef, page, split, totalKobo, sent) {
      try { db.prepare('INSERT OR REPLACE INTO seller_tx(tx_ref,page_id,lecturer_id,sub_id,total_kobo,lecturer_kobo,sent,created_at) VALUES(?,?,?,?,?,?,?,?)').run(txRef, page.id, page.author_id, split.id, totalKobo, split.lecturerKobo, JSON.stringify(sent), Date.now()); } catch (e) { console.error('Split log failed:', e.message); }
    },
    // What Flutterwave reported when the payment was verified.
    logVerified(txRef, data) {
      try { db.prepare('UPDATE seller_tx SET flw_fee=?, settled=?, charged=?, status=? WHERE tx_ref=?').run(Number(data.app_fee) || 0, Number(data.amount_settled) || 0, Number(data.charged_amount || data.amount) || 0, String(data.status || ''), txRef); } catch (e) { }
    },
    recentTx: () => db.prepare('SELECT t.*, p.title, u.name lecturer FROM seller_tx t LEFT JOIN pages p ON p.id=t.page_id LEFT JOIN users u ON u.id=t.lecturer_id ORDER BY t.created_at DESC LIMIT 25').all(),
    // The site's mailer (set once by routes/payments.js).
    setMail(m) { api.mail = m; },
    // Called when Flutterwave has confirmed a payment. Records the sale and sends the emails:
    //   the payer gets a receipt (always); the lecturer is told a sale happened (no claim about money arriving yet);
    //   the owner gets the full breakdown. The lecturer's "paid" receipt is sent later, only when Flutterwave reports the payout.
    onPaid(pageId, txRef, buyerId, amountKobo, notify, data) {
      try {
        const p = db.prepare('SELECT id,title,slug,author_id,price_kobo FROM pages WHERE id=?').get(pageId), m = api.mail || {};
        if (!p) return;
        const naira = k => '₦' + (k / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
        const when = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' }) + ' (Nigeria time)';
        const mail = (to, subject, title, rows, note) => {
          if (!m.deliver || !to) return;
          const text = title + '\n\n' + rows.map(r => r[0] + ': ' + r[1]).join('\n') + (note ? '\n\n' + note : '');
          const html = m.emailShell(`<h2 style="margin:0 0 14px;font-size:22px;color:#1b2430">${m.esc(title)}</h2><table style="width:100%;border-collapse:collapse">${rows.map(r => `<tr><td style="padding:7px 0;color:#5b6677;border-bottom:1px solid #e6e9ef">${m.esc(r[0])}</td><td style="padding:7px 0;text-align:right;border-bottom:1px solid #e6e9ef"><b>${m.esc(r[1])}</b></td></tr>`).join('')}</table>${note ? `<p style="margin:16px 0 0;color:#5b6677;line-height:1.5">${m.esc(note)}</p>` : ''}`);
          Promise.resolve(m.deliver(to, subject, text, html)).catch(e => console.error('Sale email failed:', e.message));
        };
        const buyer = db.prepare('SELECT name,email FROM users WHERE id=?').get(buyerId);
        // 1. the numbered Studies Hub receipt for the person who paid (created and emailed once per payment; see lib/receipts.js)
        require('./receipts')(db).issue({ txRef, userId: buyerId, pageId: p.id, title: p.title, amountKobo, method: data && data.payment_type, flwId: data && data.id, paidAt: Date.now() }, m);
        if (!p.author_id || !api.account(p.author_id)) return;
        const lec = p.price_kobo || 0, fee = Math.max(0, amountKobo - lec);
        const r = db.prepare('INSERT OR IGNORE INTO seller_sales(tx_ref,page_id,lecturer_id,buyer_id,lecturer_kobo,fee_kobo,created_at) VALUES(?,?,?,?,?,?,?)').run(txRef, p.id, p.author_id, buyerId, lec, fee, Date.now());
        if (!r.changes) return; // already handled
        const L = db.prepare('SELECT name,email FROM users WHERE id=?').get(p.author_id) || {};
        notify([p.author_id], { title: 'You made a sale', body: `Someone bought "${p.title}". Your share is ${naira(lec)}.`, url: '/lecturer/sell', tag: 'sale' });
        // 2. the lecturer: only their own share, and an honest "not paid yet"
        mail(L.email, 'Sold: ' + p.title, 'Someone bought your material', [['Material', p.title], ['Your share', naira(lec)], ['Date', when]], 'Flutterwave pays this into your bank account on its settlement schedule, usually the next working day. You will get a receipt by email once Flutterwave has paid it.');
        // 3. the owner: the full breakdown
        const flwFee = Math.round((Number(data && data.app_fee) || 0) * 100), net = amountKobo - lec - flwFee;
        for (const o of (m.owners || [])) {
          const ou = db.prepare('SELECT email FROM users WHERE id=?').get(o);
          mail(ou && ou.email, 'Lecturer sale: ' + p.title, 'A lecturer material was sold', [['Material', p.title], ['Lecturer', (L.name || '') + ' (subaccount ' + ((api.account(p.author_id) || {}).subaccount_id || '') + ')'], ['Paid by', (buyer && buyer.name || '') + (buyer && buyer.email ? ' <' + buyer.email + '>' : '')], ['Student paid', naira(amountKobo)], ['Lecturer subaccount gain', naira(lec)], ['System charge', naira(fee)], ['Flutterwave fee', flwFee ? naira(flwFee) : 'not reported yet'], ['Your gain (after Flutterwave fee)', naira(net)], ['Reference', txRef], ['Date', when]], 'Flutterwave settles the lecturer\'s share to their bank on its schedule. The lecturer is emailed a receipt only after Flutterwave reports that payout.');
        }
      } catch (e) { console.error('Seller sale record failed:', e.message); }
    },
    // Asks Flutterwave which payouts to each lecturer's subaccount are complete, and emails the lecturer a receipt for each,
    // only then. If Flutterwave says nothing (or says "pending"), nothing is sent.
    async payoutJob() {
      const m = api.mail; if (!m || !m.deliver || !KEY()) return;
      const lecturers = db.prepare('SELECT DISTINCT lecturer_id FROM seller_sales WHERE paid_out=0 AND page_id IS NOT NULL').all();
      for (const { lecturer_id } of lecturers) {
        const acc = api.account(lecturer_id); if (!acc || !acc.subaccount_id) continue;
        const first = db.prepare('SELECT MIN(created_at) t FROM seller_sales WHERE lecturer_id=? AND paid_out=0 AND page_id IS NOT NULL').get(lecturer_id).t;
        const day = t => new Date(t + 3600000).toISOString().slice(0, 10), q = `settlements?subaccount_id=${encodeURIComponent(acc.subaccount_id)}&from=${day(first - 86400000)}&to=${day(Date.now() + 86400000)}`;
        let r; try { r = await flw('GET', q); } catch (e) { continue; }
        try { db.prepare('INSERT OR REPLACE INTO seller_log(k,v) VALUES(?,?)').run('settlements_' + lecturer_id, JSON.stringify({ at: Date.now(), ok: r.ok, sample: Array.isArray(r.j.data) ? r.j.data.slice(0, 2) : r.j }).slice(0, 4000)); } catch (e) { }
        if (!r.ok || !Array.isArray(r.j.data)) continue;
        for (const st of r.j.data) {
          const status = String(st.status || ''), id = String(st.id || st.settlement_id || '');
          const done = /complete|success|paid|processed|settled/i.test(status) && !/pending|fail|reject|cancel|reverse/i.test(status);
          const at = Date.parse(st.processed_date || st.due_date || st.created_at || '');
          if (!id || !done || !Number.isFinite(at) || db.prepare('SELECT 1 FROM seller_payouts WHERE id=?').get(id)) continue;
          const sales = db.prepare('SELECT s.*, p.title FROM seller_sales s LEFT JOIN pages p ON p.id=s.page_id WHERE s.lecturer_id=? AND s.paid_out=0 AND s.page_id IS NOT NULL AND s.created_at<=? ORDER BY s.created_at').all(lecturer_id, at + 86400000);
          if (!sales.length) continue;
          const amt = [st.net_amount, st.amount, st.total_amount, st.settlement_amount].map(Number).find(n => Number.isFinite(n) && n > 0);
          db.prepare('INSERT OR IGNORE INTO seller_payouts(id,lecturer_id,amount,created_at) VALUES(?,?,?,?)').run(id, lecturer_id, amt || null, Date.now());
          db.prepare('UPDATE seller_sales SET paid_out=1 WHERE lecturer_id=? AND paid_out=0 AND page_id IS NOT NULL AND created_at<=?').run(lecturer_id, at + 86400000);
          const L = db.prepare('SELECT name,email FROM users WHERE id=?').get(lecturer_id) || {}, naira = k => '₦' + (k / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
          const rows = sales.map(x => [x.title || 'Material', naira(x.lecturer_kobo)]).concat([['Total of your shares', naira(sales.reduce((a, x) => a + x.lecturer_kobo, 0))]], amt ? [['Flutterwave settlement amount', '₦' + amt.toLocaleString()]] : [], [['Paid into', (acc.bank_name || '') + ' ' + mask(acc.account_number) + ' (' + (acc.account_name || '') + ')'], ['Flutterwave settlement reference', id], ['Date', new Date(at).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos' })]]);
          const text = 'Flutterwave has paid you\n\n' + rows.map(r => r[0] + ': ' + r[1]).join('\n');
          const html = m.emailShell(`<h2 style="margin:0 0 14px;font-size:22px;color:#1b2430">Flutterwave has paid you</h2><table style="width:100%;border-collapse:collapse">${rows.map(r => `<tr><td style="padding:7px 0;color:#5b6677;border-bottom:1px solid #e6e9ef">${m.esc(r[0])}</td><td style="padding:7px 0;text-align:right;border-bottom:1px solid #e6e9ef"><b>${m.esc(r[1])}</b></td></tr>`).join('')}</table><p style="margin:16px 0 0;color:#5b6677">Your bank may show the money a little later than this email.</p>`);
          try { await m.deliver(L.email, 'Payment received from Studies Hub sales', text, html); } catch (e) { console.error('Payout email failed:', e.message); }
        }
      }
    },
    earnings: userId => db.prepare('SELECT COUNT(*) n, COALESCE(SUM(lecturer_kobo),0) k FROM seller_sales WHERE lecturer_id=?').get(userId),
    sales: userId => db.prepare('SELECT s.*, p.title FROM seller_sales s LEFT JOIN pages p ON p.id=s.page_id WHERE s.lecturer_id=? ORDER BY s.created_at DESC LIMIT 30').all(userId),
    async banks() {
      if (api._banks && Date.now() - api._banksAt < 6 * 3600e3) return api._banks;
      const r = await flw('GET', 'banks/NG');
      if (!r.ok || !Array.isArray(r.j.data)) throw new Error('Could not load the bank list.');
      api._banks = r.j.data.map(b => ({ code: b.code, name: b.name })).sort((a, b) => a.name.localeCompare(b.name)); api._banksAt = Date.now();
      return api._banks;
    },
    async resolve(bank, number) {
      const r = await flw('POST', 'accounts/resolve', { account_number: number, account_bank: bank });
      if (!r.ok || !r.j.data || !r.j.data.account_name) throw new Error('Could not find that account. Check the bank and the number.');
      return String(r.j.data.account_name);
    },
    async makeSub(user, bank, number, name) {
      const r = await flw('POST', 'subaccounts', { account_bank: bank, account_number: number, business_name: name, business_email: user.email, business_mobile: process.env.SELLER_PHONE || '08000000000', country: 'NG', split_type: 'percentage', split_value: Math.round(100 / (100 + api.feeSettings().pct)) / 100 });
      if (!r.ok && /already exists/i.test(String(r.j && r.j.message || ''))) { // this bank account was already set up at Flutterwave: use that one instead of failing every minute
        for (let pg = 1; pg <= 30; pg++) {
          const l = await flw('GET', 'subaccounts?page=' + pg);
          const arr = l.ok && Array.isArray(l.j.data) ? l.j.data : [];
          if (!arr.length) break;
          const hit = arr.find(x => String(x.account_number) === String(number) && String(x.account_bank || x.bank_code || '') === String(bank));
          if (hit && hit.subaccount_id) return String(hit.subaccount_id);
        }
      }
      if (!r.ok || !r.j.data || !r.j.data.subaccount_id) throw new Error((r.j && r.j.message) || 'Flutterwave could not set up the account.');
      return String(r.j.data.subaccount_id);
    },
    // Moves any changed account whose waiting time is over into use.
    async activatePending() {
      const due = db.prepare('SELECT * FROM seller_accounts WHERE p_at IS NOT NULL AND p_at<?').all(Date.now() - WAIT_MS);
      for (const a of due) {
        try {
          const u = db.prepare('SELECT id,email FROM users WHERE id=?').get(a.user_id);
          const sub = await api.makeSub(u, a.p_bank_code, a.p_account_number, a.p_account_name);
          db.prepare('UPDATE seller_accounts SET bank_code=p_bank_code, bank_name=p_bank_name, account_number=p_account_number, account_name=p_account_name, subaccount_id=?, p_bank_code=NULL, p_bank_name=NULL, p_account_number=NULL, p_account_name=NULL, p_at=NULL WHERE user_id=?').run(sub, a.user_id);
        } catch (e) { console.error('Seller account change failed:', e.message); }
      }
    },
  };
  cache.set(db, api);
  return api;
}

const mask = n => '••••••' + String(n || '').slice(-4);

function register(app, ctx) {
  const { db, esc, layout, isCentral } = ctx;
  const bcrypt = ctx.bcrypt || require('bcryptjs');
  const S = seller(db);
  const lecturer = req => req.user && req.user.is_lecturer && req.user.lecturer_status === 'approved';
  const money = k => '₦' + (k / 100).toLocaleString();
  setInterval(() => S.activatePending().catch(() => {}), 10 * 60e3).unref();
  setInterval(() => S.payoutJob().catch(e => console.error('Payout check failed:', e.message)), 30 * 60e3).unref(); // asks Flutterwave which lecturer payouts are complete

  app.get('/lecturer/sell/banks', async (req, res) => {
    if (!lecturer(req)) return res.sendStatus(403);
    try { res.json({ banks: await S.banks() }); } catch (e) { res.json({ error: e.message }); }
  });
  app.post('/lecturer/sell/check', async (req, res) => {
    if (!lecturer(req)) return res.sendStatus(403);
    const bank = String(req.body.bank || ''), number = String(req.body.number || '').replace(/\D/g, '');
    if (!bank || number.length !== 10) return res.json({ error: 'Choose the bank and enter the 10-digit account number.' });
    try { const name = await S.resolve(bank, number); res.json({ name, match: S.namesMatch(name, req.user.name) }); } catch (e) { res.json({ error: e.message }); }
  });
  app.post('/lecturer/sell/save', async (req, res) => {
    if (!lecturer(req)) return res.sendStatus(403);
    const back = (m, err) => res.redirect('/lecturer/sell?' + (err ? 'err=1&' : '') + 'msg=' + encodeURIComponent(m));
    const bank = String(req.body.bank || ''), number = String(req.body.number || '').replace(/\D/g, '');
    if (!bank || number.length !== 10) return back('Choose the bank and enter the 10-digit account number.', 1);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!u.gsignup && !(u.hash && bcrypt.compareSync(String(req.body.password || ''), u.hash))) return back('That password is not right.', 1);
    const cur = S.account(u.id);
    if (cur && cur.blocked) return back('Selling is switched off for your account. Contact the Studies Hub team.', 1);
    try {
      const name = await S.resolve(bank, number);
      if (!S.namesMatch(name, u.name)) return back(`The account name "${name}" does not match your profile name "${u.name}". Use your own account, or correct your profile name.`, 1);
      const bankName = ((await S.banks().catch(() => [])).find(b => b.code === bank) || {}).name || bank;
      if (cur && cur.subaccount_id) { // changing an account that already works: wait 24 hours before it takes money
        db.prepare('UPDATE seller_accounts SET p_bank_code=?, p_bank_name=?, p_account_number=?, p_account_name=?, p_at=? WHERE user_id=?').run(bank, bankName, number, name, Date.now(), u.id);
        return back('Saved. For your safety the new account starts taking payments in 24 hours. Until then the old one is used.');
      }
      const sub = await S.makeSub(u, bank, number, name);
      db.prepare('INSERT INTO seller_accounts(user_id,bank_code,bank_name,account_number,account_name,subaccount_id,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET bank_code=excluded.bank_code, bank_name=excluded.bank_name, account_number=excluded.account_number, account_name=excluded.account_name, subaccount_id=excluded.subaccount_id').run(u.id, bank, bankName, number, name, sub, Date.now());
      back('Done. You can now put a price on your uploads.');
    } catch (e) { back(e.message, 1); }
  });
  app.get('/lecturer/sell', (req, res) => {
    if (!req.user) return res.redirect('/login?next=/lecturer/sell');
    if (!lecturer(req)) return res.redirect('/lecturer');
    const a = S.account(req.user.id), fee = S.feeSettings(), e = S.earnings(req.user.id);
    const msg = req.query.msg ? `<p class="${req.query.err ? 'err' : 'pill'}">${esc(req.query.msg)}</p>` : '';
    const status = a && a.blocked ? '<p class="err">Selling is switched off for your account.</p>' : a && a.subaccount_id ? `<div class="card"><b>✅ Payments go to</b><br>${esc(a.account_name)}<br><span class="mut">${esc(a.bank_name)} &middot; ${mask(a.account_number)}</span>${a.p_at ? `<p class="mut" style="margin:8px 0 0">A new account (${esc(a.p_bank_name)} ${mask(a.p_account_number)}) starts in ${Math.max(1, Math.ceil((a.p_at + WAIT_MS - Date.now()) / 3600e3))} hour(s).</p>` : ''}</div>` : '<p class="mut">You have not added a bank account yet.</p>';
    const sales = S.sales(req.user.id).filter(s => s.page_id).map(s => `<div class="card row"><div>${esc(s.title || 'Material')}<br><span class="mut" style="font-size:13px">${new Date(s.created_at).toLocaleDateString('en-GB')}</span></div><b>${money(s.lecturer_kobo)}</b></div>`).join('');
    res.send(layout('Sell your materials', `<p class="mut"><a href="/lecturer">&larr; Home</a></p><h1>Sell your materials</h1>${msg}
<p class="mut">Put a price on any of your uploads. When a student pays, your price goes straight to your bank account. The student pays your price plus a small system charge (${fee.flat ? '₦' + fee.flat + ' + ' : ''}${fee.pct}%) that goes to Studies Hub.</p>
${status}
<form class="card" method="post" action="/lecturer/sell/save" id="sf"><h3 style="margin-top:0">${a && a.subaccount_id ? 'Change bank account' : 'Add your bank account'}</h3>
<input type="hidden" name="bank" id="sb" required><input id="sq" placeholder="Type your bank's name" autocomplete="off"><div id="sl" style="margin:4px 0 8px"></div>
<input name="number" id="sn" inputmode="numeric" maxlength="10" placeholder="10-digit account number" required>
<button type="button" id="sc" class="ghost">Check account name</button>
<p id="sr" class="mut" style="margin:8px 0"></p>
${req.user.gsignup ? '' : '<input type="password" name="password" placeholder="Your password" autocomplete="current-password" required>'}
<button id="ss" disabled>Save bank account</button>
<p class="mut" style="font-size:13px">The account name must match your profile name (${esc(req.user.name)}). Only your own account works.</p></form>
<div class="card"><b>Your sales</b><br><span class="mut">${e.n} sale(s) &middot; ${money(e.k)} earned</span></div>${sales}
<script>(function(){var b=document.getElementById('sb'),n=document.getElementById('sn'),r=document.getElementById('sr'),s=document.getElementById('ss');
var q=document.getElementById('sq'),l=document.getElementById('sl'),all=[];
fetch('/lecturer/sell/banks',{credentials:'same-origin'}).then(function(x){return x.json()}).then(function(j){if(j.error){l.textContent=j.error;return}all=j.banks}).catch(function(){l.textContent='Could not load banks'});
function show(){var t=q.value.trim().toLowerCase();l.innerHTML='';if(!t||b.value&&q.dataset.pick===q.value)return;all.filter(function(k){return k.name.toLowerCase().indexOf(t)>-1}).slice(0,8).forEach(function(k){var d=document.createElement('button');d.type='button';d.className='ghost';d.style.cssText='display:block;width:100%;text-align:left;margin:3px 0';d.textContent=k.name;d.onclick=function(){b.value=k.code;q.value=k.name;q.dataset.pick=k.name;l.innerHTML='';reset();n.focus()};l.appendChild(d)})}
q.oninput=function(){b.value='';reset();show()};
function reset(){s.disabled=true;r.textContent=''}n.oninput=reset;
document.getElementById('sc').onclick=function(){r.textContent='Checking...';fetch('/lecturer/sell/check',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({bank:b.value,number:n.value})}).then(function(x){return x.json()}).then(function(j){if(j.error){r.textContent='❌ '+j.error;s.disabled=true;return}r.textContent=(j.match?'✅ ':'❌ ')+j.name+(j.match?' - matches your profile name.':' - does not match your profile name, so it cannot be used.');s.disabled=!j.match}).catch(function(){r.textContent='❌ No connection.'})};})();</script>`, req.user));
  });

  // The owner sets the system charge.
  app.get('/admin/seller-fee', (req, res) => {
    if (!isCentral(req.user)) return res.sendStatus(403);
    const f = S.feeSettings();
    res.send(layout('System charge', `<p class="mut"><a href="/admin/prices">&larr; Prices</a></p><h1>System charge on lecturer sales</h1>${req.query.msg ? `<p class="pill">${esc(req.query.msg)}</p>` : ''}
<p class="mut">Added on top of the lecturer's price. The lecturer always receives exactly the price they set. Flutterwave's own fee is taken from your share first. So the site never charges less than <b>5%</b> (plus ₦50 on sales above ₦9,500), even if you set it lower: below that, Flutterwave cannot split the payment and the lecturer would get nothing. <a href="/admin/seller-check">Check recent payments &rarr;</a></p>
<form class="card" method="post" action="/admin/seller-fee"><label class="mut">Flat amount (₦)</label><input name="flat" type="number" step="1" min="0" max="5000" value="${f.flat}"><label class="mut">Percentage of the lecturer's price (%)</label><input name="pct" type="number" step="0.5" min="0" max="50" value="${f.pct}"><button>Save</button></form>
<p class="mut">Example: a ₦1,000 material costs the student ₦${(1000 + S.feeKobo(100000) / 100).toLocaleString()}; the lecturer gets ₦1,000.</p>`, req.user));
  });
  app.post('/admin/seller-fee', (req, res) => {
    if (!isCentral(req.user)) return res.sendStatus(403);
    res.redirect('/admin/seller-fee?msg=' + encodeURIComponent(S.setFee(req.body.flat, req.body.pct) ? 'Saved.' : 'Use a flat amount from 0 to 5000 and a percentage from 0 to 50.'));
  });
  // The owner's check page: for every recent split payment, what we asked Flutterwave and what Flutterwave said back.
  app.get('/admin/seller-check', async (req, res) => {
    if (!isCentral(req.user)) return res.sendStatus(403);
    const rows = S.recentTx(), money = n => '₦' + (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
    const verdict = t => {
      if (t.status === null || t.status === undefined || t.status === '') return ['⏳', 'Not confirmed by Flutterwave yet.'];
      if (t.settled && t.settled < t.lecturer_kobo / 100) return ['❌', `Flutterwave will settle only ${money(t.settled)} to you, which is less than the lecturer's ${money(t.lecturer_kobo / 100)}. When that happens Flutterwave does NOT split and everything goes to your account. Raise the system charge.`];
      return ['✅', `Asked Flutterwave to pay the lecturer ${money(t.lecturer_kobo / 100)} and keep the rest. Flutterwave's fee: ${money(t.flw_fee)}; settles to the site (before the lecturer's part): ${money(t.settled)}.`];
    };
    let subs = ''; try { const r = await flw('GET', 'subaccounts'); subs = r.ok && Array.isArray(r.j.data) ? r.j.data : []; } catch (e) { subs = []; }
    const accs = db.prepare('SELECT a.*, u.name FROM seller_accounts a JOIN users u ON u.id=a.user_id').all();
    res.send(layout('Seller payments check', `<p class="mut"><a href="/admin/prices">&larr; Prices</a></p><h1>Lecturer payments check</h1>
<p class="mut">Flutterwave pays lecturers on <b>its settlement schedule</b> (usually the next working day), not the moment the student pays. Same-day tests show as pending. In your Flutterwave dashboard open Settings → Settlements and make sure settlement is <b>automatic</b>, not manual: split payments need that.</p>
<h3>Lecturer bank accounts</h3>${accs.map(a => { const f = Array.isArray(subs) ? subs.find(x => x.subaccount_id === a.subaccount_id) : null; return `<div class="card"><b>${esc(a.name)}</b> &middot; ${esc(a.bank_name || '')} ${mask(a.account_number)}<br><span class="mut" style="font-size:13px">${a.subaccount_id ? 'Subaccount ' + esc(a.subaccount_id) + (f ? ' &middot; Flutterwave default rule: ' + esc(f.split_type) + ' ' + esc(f.split_value) : Array.isArray(subs) && subs.length ? ' &middot; <b style="color:#ff6b6b">not found on Flutterwave</b>' : '') : 'No subaccount yet'}${a.blocked ? ' &middot; selling switched off' : ''}</span></div>`; }).join('') || '<p class="mut">No lecturer has added a bank account yet.</p>'}
<h3>What Flutterwave says about payouts</h3>${db.prepare("SELECT k,v FROM seller_log WHERE k LIKE 'settlements_%'").all().map(l => `<div class="card"><span class="mut" style="font-size:12px;word-break:break-all">${esc(l.k)}: ${esc(l.v.slice(0, 700))}</span></div>`).join('') || '<p class="mut">Nothing asked yet. The site asks every 30 minutes once a lecturer has a sale waiting for payout.</p>'}
<h3>Recent split payments</h3>${rows.map(t => { const [i, m] = verdict(t); return `<div class="card"><b>${i} ${esc(t.title || 'Material')}</b> &middot; ${esc(t.lecturer || '')}<br>Student paid ${money(t.total_kobo / 100)} &middot; lecturer's price ${money(t.lecturer_kobo / 100)}<br><span class="mut" style="font-size:13px">${esc(m)}<br>Sent to Flutterwave: <code>${esc(t.sent)}</code></span></div>`; }).join('') || '<p class="mut">No split payment yet.</p>'}`, req.user));
  });
  // The owner can switch one lecturer's selling off.
  app.post('/admin/seller/:id/block', (req, res) => {
    if (!isCentral(req.user)) return res.sendStatus(403);
    db.prepare('UPDATE seller_accounts SET blocked=? WHERE user_id=?').run(req.body.on ? 1 : 0, Number(req.params.id));
    res.redirect(req.get('referer') || '/admin');
  });
}
module.exports = seller;
module.exports.register = register;
module.exports.namesMatch = namesMatch;
