// Lets the assistant, for the site owner only, find materials and change free/paid, price or title.
// It cannot delete anything or touch payments. Every change is written to a log the owner can read.
module.exports = function setup(app, { db, esc, layout, isCentral }) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT, slug TEXT, detail TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  const allowed = u => !!(u && u.role === 'admin');
  const log = (u, action, slug, detail) => db.prepare('INSERT INTO ai_audit(user_id,action,slug,detail) VALUES(?,?,?,?)').run(u.id, action, slug || '', String(detail || '').slice(0, 300));

  const instructions = () => [
    '',
    'MATERIAL TOOLS (owner only). When the owner asks you to find a material, or to make one free or paid, or to rename it, add ONE line at the very end of your answer in exactly this form, and nothing after it:',
    'DO: {"a":"find","q":"words from the title"}',
    'DO: {"a":"access","slug":"the-slug","paid":false}',
    'DO: {"a":"access","slug":"the-slug","paid":true,"price":500}   (price in naira)',
    'DO: {"a":"rename","slug":"the-slug","title":"New title"}',
    '- Use "find" first if you do not know the exact slug. Change only what was asked. You cannot delete anything or approve payments; if asked, say the owner must do that on the Admin page.',
    '- Do not claim the change is done; the site adds the real result after your line.'
  ].join('\n');

  function exec(u, c) {
    if (c.a === 'find') {
      const q = String(c.q || '').trim().slice(0, 60);
      if (!q) return 'Tell me part of the title to look for.';
      const rows = db.prepare("SELECT slug,title,kind,paid,price_kobo FROM pages WHERE title LIKE ? OR slug LIKE ? ORDER BY id DESC LIMIT 8").all('%' + q + '%', '%' + q + '%');
      if (!rows.length) return 'I found no material matching "' + q + '".';
      return 'Found:\n' + rows.map(r => '- ' + r.title + ' (' + r.slug + ') ' + (r.paid ? 'paid N' + Math.round((r.price_kobo || 0) / 100) : 'free')).join('\n');
    }
    const p = db.prepare('SELECT id,slug,title,paid,price_kobo FROM pages WHERE slug=?').get(String(c.slug || ''));
    if (!p) return 'I could not find a material with that slug, so I changed nothing.';
    if (c.a === 'access') {
      if (c.paid) {
        const n = Math.round(Number(c.price));
        if (!(n >= 50 && n <= 1000000)) return 'A paid material needs a price between N50 and N1,000,000, so I changed nothing.';
        db.prepare('UPDATE pages SET paid=1, price_kobo=? WHERE id=?').run(n * 100, p.id);
        log(u, 'paid', p.slug, p.title + ' -> paid N' + n);
        return 'Done: "' + p.title + '" is now paid, N' + n + '.';
      }
      db.prepare('UPDATE pages SET paid=0 WHERE id=?').run(p.id);
      log(u, 'free', p.slug, p.title + ' -> free');
      return 'Done: "' + p.title + '" is now free.';
    }
    if (c.a === 'rename') {
      const t = String(c.title || '').trim().slice(0, 150);
      if (t.length < 3) return 'The new title is too short, so I changed nothing.';
      db.prepare('UPDATE pages SET title=? WHERE id=?').run(t, p.id);
      log(u, 'rename', p.slug, p.title + ' -> ' + t);
      return 'Done: renamed to "' + t + '".';
    }
    return 'I did not understand that action, so I changed nothing.';
  }

  // Finds the DO lines in the assistant's answer, runs them (owner only) and swaps in the real result.
  function run(u, reply) {
    const lines = String(reply).split('\n'), out = [];
    let ran = 0;
    for (const ln of lines) {
      const m = ln.match(/^\s*DO:\s*(\{.*\})\s*$/);
      if (!m) { out.push(ln); continue; }
      if (!allowed(u) || ran >= 3) continue;
      ran++;
      try { out.push(exec(u, JSON.parse(m[1]))); } catch (e) { out.push('I could not do that. Nothing was changed.'); }
    }
    return out.join('\n').trim();
  }

  app.get('/admin/ai-actions', (req, res) => {
    if (!allowed(req.user)) return res.sendStatus(403);
    const rows = db.prepare('SELECT a.*, u.name FROM ai_audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100').all();
    res.send(layout('Assistant changes', '<h1>Changes made by the assistant</h1><p class="mut">Every change the assistant made to materials, newest first.</p>' + (rows.length ? '<div style="overflow-x:auto"><table><tr><th>When</th><th>Who asked</th><th>Change</th><th>Details</th></tr>' + rows.map(r => '<tr><td>' + esc(r.at) + '</td><td>' + esc(r.name || '') + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.detail) + '</td></tr>').join('') + '</table></div>' : '<p>Nothing yet.</p>'), req.user));
  });
  return { instructions, run, allowed };
};
