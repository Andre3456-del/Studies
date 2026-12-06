// Lets the assistant, for the site owner only, find materials and change free/paid, price or title.
// It cannot delete anything or touch payments. Every change is written to a log the owner can read.
module.exports = function setup(app, { db, esc, layout, isCentral, uniqueSlug, slugify, announceUpload, departmentNames, LEVELS }) {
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
    'DO: {"a":"cbt","title":"CSC 201 practice","level":200,"dept":"Computer Science","qs":[{"q":"question","o":["option A","option B","option C","option D"],"a":1}]}   (a CBT test; "a" is the position of the correct option, starting at 0; "dept" and "level" are optional and left out means everyone; the whole line must be on ONE line; only publish questions you are sure are correct)',
    'DO: {"a":"chatwith","username":"ada_k","say":"hey, how far?"}   (central owner only: start chatting with that person on the owner\'s behalf; "say" is a short, natural, human first message in the owner\'s voice; from then on you answer every message that person sends until the owner says stop)',
    'DO: {"a":"stopchat","username":"ada_k"}   (stop chatting with that person; use "all" as the username to stop every chat)',
    'DO: {"a":"handled","id":3}   (marks a person-who-wanted-the-owner request as dealt with)',
    '- When the owner says things like "chat with @tes", "message @tes", "talk to @tes for me" or "tell @tes ...", use the chatwith tool straight away with that username (anyone can be messaged; there are no friend requests and nothing to add first). Never explain steps for the owner to do it by hand. If a message is given, put it in "say"; if not, write a short natural opener yourself.',
    '- Use "find" first if you do not know the exact slug. Change only what was asked. You cannot delete anything or approve payments; if asked, say the owner must do that on the Admin page.',
    '- Do not claim the change is done; the site adds the real result after your line.'
  ].join('\n');

  // Publishes a free practice CBT from questions the assistant wrote, then alerts the students it is for.
  function makeCbt(u, c) {
    const title = String(c.title || '').trim().slice(0, 140);
    if (title.length < 3) return 'The test needs a name, so I published nothing.';
    const a = Array.isArray(c.qs) ? c.qs : [];
    if (a.length < 1 || a.length > 100) return 'A test needs between 1 and 100 questions, so I published nothing.';
    const qs = [];
    for (let i = 0; i < a.length; i++) {
      const q = String((a[i] && a[i].q) || '').trim().slice(0, 1000);
      const o = (Array.isArray(a[i] && a[i].o) ? a[i].o : []).map(x => String(x || '').trim().slice(0, 300)).filter(Boolean);
      const ans = Number(a[i] && a[i].a);
      if (!q || o.length < 2 || o.length > 6 || !(ans >= 0 && ans < o.length) || new Set(o).size !== o.length) return 'Question ' + (i + 1) + ' is not complete (needs a question, 2 to 6 different options and one correct answer), so I published nothing.';
      qs.push({ q, o, a: ans });
    }
    const names = departmentNames();
    const dept = c.dept ? String(c.dept).split(',').map(x => x.trim()).filter(x => names.includes(x)) : [];
    if (c.dept && !dept.length) return 'I do not know the department "' + String(c.dept).slice(0, 40) + '", so I published nothing. Leave it out to make it for everyone.';
    const level = LEVELS.includes(Number(c.level)) ? Number(c.level) : null;
    const slug = uniqueSlug(slugify(title));
    db.prepare("INSERT INTO pages(slug,title,html,kind,dept,level,author_id,cbt_qs) VALUES(?,?,'','cbt',?,?,?,?)").run(slug, title, dept.length ? dept.join(',') : null, level, u.id, JSON.stringify(qs));
    log(u, 'cbt', slug, title + ' (' + qs.length + ' questions)');
    try { announceUpload({ title, slug, paid: 0, dept: dept.length ? dept.join(',') : null, level }); } catch (e) { console.error('CBT alert failed:', e.message); }
    return 'Published: "' + title + '" with ' + qs.length + ' questions (free practice). Students it is for have been alerted. Link: /p/' + slug;
  }

  function exec(u, c) {
    if (c.a === 'find') {
      const q = String(c.q || '').trim().slice(0, 60);
      if (!q) return 'Tell me part of the title to look for.';
      const rows = db.prepare("SELECT slug,title,kind,paid,price_kobo FROM pages WHERE title LIKE ? OR slug LIKE ? ORDER BY id DESC LIMIT 8").all('%' + q + '%', '%' + q + '%');
      if (!rows.length) return 'I found no material matching "' + q + '".';
      return 'Found:\n' + rows.map(r => '- ' + r.title + ' (' + r.slug + ') ' + (r.paid ? 'paid N' + Math.round((r.price_kobo || 0) / 100) : 'free')).join('\n');
    }
    if (c.a === 'chatwith' || c.a === 'stopchat') {
      if (!isCentral(u)) return 'Only the central owner account can do that.';
      const CA = require('./central_auto_reply'), who = String(c.username || '').trim().replace(/^@+/, '').toLowerCase();
      if (c.a === 'stopchat' && who === 'all') { const n = CA.stopChat(0); log(u, 'stopchat', 'all', n + ' chats'); return n ? 'Stopped. I am not chatting with anyone for you now.' : 'I was not chatting with anyone.'; }
      const t = who && db.prepare('SELECT id,name,username,role FROM users WHERE lower(username)=?').get(who);
      if (!t) return 'I could not find a member with the username "' + who.slice(0, 30) + '". Check the spelling and tell me again.';
      if (isCentral(t)) return 'That is your own account.';
      if (c.a === 'stopchat') { const n = CA.stopChat(t.id); log(u, 'stopchat', t.username, t.name); return n ? 'Stopped. I will no longer chat with ' + t.name + '.' : 'I was not chatting with ' + t.name + '.'; }
      try { CA.startChat(u, t, c.say); } catch (e) { return String(e.message || 'I could not start that chat.'); }
      log(u, 'chatwith', t.username, t.name);
      return 'Started. I am now chatting with ' + t.name + ' (@' + t.username + ') for you' + (String(c.say || '').trim() ? ' and sent: "' + String(c.say).trim().slice(0, 200) + '"' : '') + '. I will keep replying like a normal person until you tell me to stop.';
    }
    if (c.a === 'handled') {
      db.prepare("UPDATE ai_requests SET status='done' WHERE id=?").run(Number(c.id) || 0);
      return 'Marked as handled.';
    }
    if (c.a === 'cbt') return makeCbt(u, c);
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
