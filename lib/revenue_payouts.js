// Owner withdrawals through Flutterwave. Off unless REVENUE_PAYOUTS_ENABLED=true and the Flutterwave secret key is set.
// Safety: two steps (the account name is shown first), the owner's password, the money is reserved in one step before anything is sent,
// one withdrawal at a time, a unique reference for each, and the final status always comes from Flutterwave itself.
const crypto = require('crypto');

function register(app, ctx, h, m) {
  const { db, layout, esc } = ctx;
  const { naira, owner } = h;
  const { balanceOf, payoutsOn, flw, transferEvent, tbl, page } = m;
  const verifyOwner = (req, pw) => { try { const u = db.prepare('SELECT hash FROM users WHERE id=?').get(req.user.id); return !!(u && u.hash && require('bcryptjs').compareSync(String(pw || ''), u.hash)); } catch (e) { return false; } };
  const stNames = { draft: 'Waiting for your confirmation', requested: 'Sending', processing: 'Processing at Flutterwave', paid: 'Paid', failed: 'Failed' };
  const msg = (req, t) => page('Withdrawals', '/admin/revenue/payouts', `<div class="card"><p>${esc(t)}</p><a class="btn" href="/admin/revenue/payouts">Back</a></div>`, req);

  app.get('/admin/revenue/payouts', (req, res) => {
    if (!owner(req, res)) return;
    const b = balanceOf(db), on = payoutsOn(), rows = db.prepare("SELECT * FROM payout_records WHERE status!='draft' ORDER BY id DESC LIMIT 30").all();
    const draft = db.prepare("SELECT * FROM payout_records WHERE id=? AND status='draft' AND user_id=?").get(Number(req.query.draft) || 0, req.user.id);
    res.send(page('Withdrawals', '/admin/revenue/payouts', `<div class="card"><div class="mut" style="font-size:12px">Available to withdraw</div><div style="font-size:26px;font-weight:700">₦${naira(Math.max(0, b.available))}</div><p class="mut" style="font-size:12px">Earnings in the ledger ₦${naira(b.net)} minus payouts already sent or pending ₦${naira(b.out)}. Only recorded money counts.</p></div>
${on ? '' : '<div class="card"><b>Withdrawals are switched off.</b><p class="mut">To turn them on, add the Railway variable <code>REVENUE_PAYOUTS_ENABLED</code> with the value <code>true</code> (your Flutterwave secret key must already be set). Test with a Flutterwave test key first. Nothing can be sent while this is off.</p></div>'}
${on && draft ? `<div class="card"><h3>Confirm this withdrawal</h3><p>Send <b>₦${naira(draft.amount_kobo)}</b> to <b>${esc(draft.account_name)}</b>, account ${esc(draft.account_no)} (bank code ${esc(draft.bank_code)})?</p><p class="mut" style="font-size:12px">Check the name is yours. This cannot be undone once it is sent.</p><form method="post" action="/admin/revenue/payouts/send" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end"><input type="hidden" name="id" value="${draft.id}"><label>Your password<br><input type="password" name="password" required autocomplete="current-password"></label><button class="btn">Send the money</button></form></div>` : ''}
${on && !draft ? `<div class="card"><h3>Withdraw</h3><form method="post" action="/admin/revenue/payouts/preview" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end"><label>Amount (₦)<br><input name="amount" inputmode="decimal" required style="width:130px"></label><label>Bank code<br><input name="bank" inputmode="numeric" required placeholder="e.g. 058" style="width:110px"></label><label>Account number<br><input name="account" inputmode="numeric" required maxlength="10" style="width:150px"></label><button class="btn">Check the account</button></form><p class="mut" style="font-size:12px">Smallest withdrawal ₦1,000. Only one withdrawal at a time. Bank codes are in your Flutterwave dashboard under Transfers.</p></div>` : ''}
<div class="card"><h3>History</h3>${tbl(['Date', 'Amount', 'To', 'Status', ''], rows.map(r => [new Date(r.ts).toISOString().slice(0, 16).replace('T', ' '), '₦' + naira(r.amount_kobo), esc(r.account_name || '') + ' ' + esc(r.account_no || ''), esc(stNames[r.status] || r.status) + (r.note ? `<br><small class="mut">${esc(r.note)}</small>` : ''), (r.status === 'processing' || r.status === 'requested') && on ? `<form method="post" action="/admin/revenue/payouts/check/${r.id}"><button class="btn ghost">Check status</button></form>` : '']))}</div>`, req));
  });

  app.post('/admin/revenue/payouts/preview', async (req, res) => {
    if (!owner(req, res)) return;
    if (!payoutsOn()) return res.status(403).send(msg(req, 'Withdrawals are switched off.'));
    const b = req.body || {}, amt = Math.round(Number(String(b.amount || '').replace(/,/g, '')) * 100), bank = String(b.bank || '').trim(), acct = String(b.account || '').trim();
    if (!(amt >= 100000) || !/^\d{3,6}$/.test(bank) || !/^\d{10}$/.test(acct)) return res.status(400).send(msg(req, 'Check the details: the smallest withdrawal is ₦1,000, the bank code is 3 to 6 digits and the account number is 10 digits.'));
    if (amt > balanceOf(db).available) return res.status(400).send(msg(req, 'That is more than the ₦' + naira(Math.max(0, balanceOf(db).available)) + ' available.'));
    if (db.prepare("SELECT 1 FROM payout_records WHERE status IN ('requested','processing')").get()) return res.status(400).send(msg(req, 'A withdrawal is still being processed. Wait for it to finish.'));
    const r = await flw('POST', 'accounts/resolve', { account_number: acct, account_bank: bank }).catch(() => ({ ok: false, j: {} }));
    if (!r.ok || !r.j.data || !r.j.data.account_name) return res.status(400).send(msg(req, 'Flutterwave could not find that account: ' + String(r.j.message || 'no answer').slice(0, 120)));
    const id = Number(db.prepare("INSERT INTO payout_records(ts,amount_kobo,status,ref,bank_code,account_no,account_name,user_id) VALUES(?,?,'draft',?,?,?,?,?)").run(Date.now(), amt, 'SHP-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex'), bank, acct, String(r.j.data.account_name).slice(0, 80), req.user.id).lastInsertRowid);
    res.redirect('/admin/revenue/payouts?draft=' + id);
  });

  app.post('/admin/revenue/payouts/send', async (req, res) => {
    if (!owner(req, res)) return;
    if (!payoutsOn()) return res.status(403).send(msg(req, 'Withdrawals are switched off.'));
    if (!verifyOwner(req, (req.body || {}).password)) return res.status(403).send(msg(req, 'That password is not right.'));
    let row = null;
    try { // reserve the money first, in one step, so a double tap or a second tab can never send it twice
      db.exec('BEGIN IMMEDIATE');
      row = db.prepare("SELECT * FROM payout_records WHERE id=? AND status='draft' AND user_id=?").get(Number((req.body || {}).id) || 0, req.user.id);
      const busy = db.prepare("SELECT 1 FROM payout_records WHERE status IN ('requested','processing')").get();
      if (row && !busy && row.amount_kobo <= balanceOf(db).available) { db.prepare("UPDATE payout_records SET status='requested', ts=? WHERE id=?").run(Date.now(), row.id); db.exec('COMMIT'); }
      else { db.exec('ROLLBACK'); row = null; }
    } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* none open */ } row = null; }
    if (!row) return res.status(400).send(msg(req, 'This withdrawal can no longer be sent (already sent, another one is pending, or the balance changed). Start again.'));
    try {
      const r = await flw('POST', 'transfers', { account_bank: row.bank_code, account_number: row.account_no, amount: row.amount_kobo / 100, currency: 'NGN', narration: 'Studies Hub owner withdrawal', reference: row.ref });
      if (r.ok) db.prepare("UPDATE payout_records SET status='processing', tx_id=?, note='Sent to Flutterwave. The status updates when the bank confirms.' WHERE id=?").run(String(r.j.data && r.j.data.id || ''), row.id);
      else db.prepare("UPDATE payout_records SET status='failed', note=? WHERE id=?").run('Flutterwave refused it: ' + String(r.j.message || 'unknown reason').slice(0, 140) + ' Nothing was sent.', row.id);
    } catch (e) { db.prepare("UPDATE payout_records SET status='processing', note='No answer from Flutterwave. It may or may not have gone through: press Check status before trying again.' WHERE id=?").run(row.id); }
    res.redirect('/admin/revenue/payouts');
  });

  app.post('/admin/revenue/payouts/check/:id(\\d+)', async (req, res) => {
    if (!owner(req, res)) return;
    const row = db.prepare('SELECT * FROM payout_records WHERE id=?').get(Number(req.params.id));
    if (row && payoutsOn()) {
      let tx = row.tx_id;
      if (!tx) { const q = await flw('GET', 'transfers?reference=' + encodeURIComponent(row.ref)).catch(() => ({ ok: false, j: {} })); const f = q.ok && Array.isArray(q.j.data) ? q.j.data.find(x => x.reference === row.ref) : null; if (f) { tx = String(f.id); db.prepare('UPDATE payout_records SET tx_id=? WHERE id=?').run(tx, row.id); } }
      if (tx) await transferEvent(db, { id: tx, reference: row.ref });
      else db.prepare("UPDATE payout_records SET note='Flutterwave has no record of this transfer.' WHERE id=?").run(row.id);
    }
    res.redirect('/admin/revenue/payouts');
  });
}
module.exports = { register };
