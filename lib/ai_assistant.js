// Studies Hub AI assistant
// Knows the website features, materials available to each student, and can guide them.
// Uses free Groq (or Anthropic). Keeps existing rate limit. Safe for Railway.

const orKey = () => process.env.OPENROUTER_API_KEY || (/^sk-or-/.test(process.env.DEEPSEEK_API_KEY || '') ? process.env.DEEPSEEK_API_KEY : '');
// Which assistant provider is on: OpenAI first, then Groq, then Claude. Each needs only its own Railway variable.
function provider() {
  const env = process.env;
  // An OpenRouter key (starts with sk-or-) works wherever it was pasted; it is sent to OpenRouter, not DeepSeek.
  const AI = env.OPENAI_API_KEY ? 'openai' : orKey() ? 'openrouter' : env.DEEPSEEK_API_KEY ? 'deepseek' : env.GROQ_API_KEY ? 'groq' : env.ANTHROPIC_API_KEY ? 'claude' : null;
  const AI_MODEL = AI === 'openai' ? (env.OPENAI_MODEL || 'gpt-4o-mini') : AI === 'openrouter' ? (env.OPENROUTER_MODEL || env.DEEPSEEK_MODEL || 'openrouter/free') : AI === 'deepseek' ? (env.DEEPSEEK_MODEL || 'deepseek-chat') : (env.AI_MODEL || (AI === 'groq' ? 'llama-3.3-70b-versatile' : 'claude-haiku-4-5-20251001'));
  return { AI, AI_MODEL };
}

function register(app, deps) {
  const { db, esc, layout, limited, sortedFor, AI, AI_MODEL, hasPurchased, can } = deps;
  const KB = require('./ai_knowledge');

  function htmlToText(html) {
    if (!html) return '';
    return String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 3500);
  }

  // Even with good instructions some models still send markdown. Show it as clean plain text with tidy lists.
  function tidy(t) {
    return String(t || '')
      .replace(/\r/g, '')
      .replace(/```[a-z]*\n?/gi, '').replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?]|$)/g, '$1$2')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/^[ \t]*[*•]\s+/gm, '- ')
      .replace(/\s*(→|->)\s*/g, ', then ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  // When the provider says the daily (or per-minute) limit is used up, the assistant pauses by itself and starts again when that time passes.
  let pausedUntil = 0;
  const waitText = () => {
    const t = new Date(pausedUntil);
    const when = t.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
    const same = t.toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos' }) === new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos' });
    return 'The assistant has reached its limit for now and is resting. It will be back ' + (same ? 'around ' : 'tomorrow around ') + when + ' (Lagos time) and will start working again by itself.';
  };
  function hitLimit(r, j) {
    if (r.status !== 429) return;
    const msg = (j && j.error && j.error.message) || '';
    const mh = (j && j.error && j.error.metadata && j.error.metadata.headers) || {};
    const rs = Number(r.headers.get('x-ratelimit-reset') || mh['X-RateLimit-Reset'] || mh['x-ratelimit-reset'] || 0), ra = Number(r.headers.get('retry-after') || 0);
    let until;
    if (rs > 1e12) until = rs;
    else if (rs > 1e9) until = rs * 1000;
    else if (ra > 0) until = Date.now() + ra * 1000;
    else if (/per-day|daily|per day/i.test(msg)) { const d = new Date(); until = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 1); }
    else until = Date.now() + 10 * 60e3;
    pausedUntil = Math.max(until, Date.now() + 60e3);
    const e = new Error(msg || 'Limit reached'); e.limit = true; throw e;
  }

  async function askAI(messages, system) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 28000);
    try {
      if (AI === 'openai') {
        const r = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          signal: ctl.signal,
          headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: AI_MODEL, max_completion_tokens: 700, messages: [{ role: 'system', content: system }, ...messages] })
        });
        const j = await r.json().catch(() => ({}));
        hitLimit(r, j);
        if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
        return tidy(j.choices[0].message.content);
      }
      if (AI === 'openrouter') {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          signal: ctl.signal,
          headers: { Authorization: 'Bearer ' + orKey(), 'Content-Type': 'application/json', 'HTTP-Referer': 'https://studieshub.org', 'X-Title': 'Studies Hub' },
          body: JSON.stringify({ model: AI_MODEL, max_tokens: 700, temperature: 0.4, messages: [{ role: 'system', content: system }, ...messages] })
        });
        const j = await r.json().catch(() => ({}));
        hitLimit(r, j);
        if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
        if (!j.choices || !j.choices[0]) throw new Error('The model sent no answer');
        return tidy(j.choices[0].message.content);
      }
      if (AI === 'deepseek') {
        const r = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          signal: ctl.signal,
          headers: { Authorization: 'Bearer ' + process.env.DEEPSEEK_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: AI_MODEL, max_tokens: 700, temperature: 0.4, messages: [{ role: 'system', content: system }, ...messages] })
        });
        const j = await r.json().catch(() => ({}));
        hitLimit(r, j);
        if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
        return tidy(j.choices[0].message.content);
      }
      if (AI === 'groq') {
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: ctl.signal,
          headers: {
            Authorization: 'Bearer ' + process.env.GROQ_API_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: AI_MODEL,
            max_tokens: 700,
            temperature: 0.4,
            messages: [{ role: 'system', content: system }, ...messages]
          })
        });
        const j = await r.json();
        hitLimit(r, j);
        if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
        return tidy(j.choices[0].message.content);
      }
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctl.signal,
        headers: {
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: AI_MODEL,
          max_tokens: 700,
          system,
          messages
        })
      });
      const j = await r.json();
      hitLimit(r, j);
      if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
      return tidy(j.content.filter(b => b.type === 'text').map(b => b.text).join(''));
    } finally {
      clearTimeout(timer);
    }
  }

  function materialsCatalog(user) {
    const rows = db.prepare(
      'SELECT id, slug, title, kind, paid, dept, level, semester, university FROM pages ORDER BY id DESC LIMIT 400'
    ).all().filter(p => sortedFor(p, user));

    const staff = can && can.pages && can.pages(user);
    return rows.slice(0, 80).map(p => {
      const kind = (p.kind || 'html').toUpperCase();
      const locked = p.paid && !staff && !hasPurchased(user.id, p.id);
      const bits = [
        p.title,
        '(' + kind + ')',
        locked ? '[LOCKED - pay to view]' : '',
        p.level ? (p.level + 'L') : '',
        p.dept || '',
        p.semester ? ('sem ' + p.semester) : '',
        '-> /p/' + p.slug
      ].filter(Boolean);
      return bits.join(' · ');
    });
  }

  function pageExcerpt(user, question) {
    const q = (question || '').toLowerCase();
    const rows = db.prepare(
      'SELECT id, slug, title, kind, paid, dept, level, semester, university, members_only FROM pages ORDER BY id DESC LIMIT 400'
    ).all().filter(p => sortedFor(p, user));

    let match = rows.find(p => q.includes('/p/' + p.slug) || q.includes(p.slug.toLowerCase()));
    if (!match) {
      match = rows.find(p => p.title && q.includes(String(p.title).toLowerCase().slice(0, 25)));
    }
    if (!match) return null;

    const staff = can && can.pages && can.pages(user);
    if (match.paid && !staff && !hasPurchased(user.id, match.id)) {
      return 'The material "' + match.title + '" (/p/' + match.slug + ') is locked. The student must pay to unlock it before the content can be discussed.';
    }

    if (match.kind === 'html' || match.kind === 'cbt') {
      const text = htmlToText((db.prepare('SELECT html FROM pages WHERE id=?').get(match.id) || {}).html);
      if (text.length > 80) {
        return 'Content excerpt from "' + match.title + '" (/p/' + match.slug + '):\n' + text;
      }
    }
    return 'The material "' + match.title + '" is a ' + (match.kind || 'page') + ' at /p/' + match.slug + '. (Open it on the site to read the full content.)';
  }

  KB.register(app, { db, esc, layout, htmlToText });

  // Each person's conversation with the assistant is kept on the server, so it is still there tomorrow and on another phone.
  db.exec('CREATE TABLE IF NOT EXISTS ai_chat_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS ai_chat_log_user ON ai_chat_log(user_id, id)');
  const keep = (uid, q, a) => {
    try {
      const ins = db.prepare('INSERT INTO ai_chat_log(user_id,role,content,created_at) VALUES(?,?,?,?)');
      const i1 = ins.run(uid, 'user', String(q).slice(0, 1000), Date.now()).lastInsertRowid, i2 = ins.run(uid, 'assistant', String(a).slice(0, 6000), Date.now()).lastInsertRowid;
      db.prepare('DELETE FROM ai_chat_log WHERE user_id=? AND id NOT IN (SELECT id FROM ai_chat_log WHERE user_id=? ORDER BY id DESC LIMIT 600)').run(uid, uid);
      return [Number(i1), Number(i2)];
    } catch (e) { console.error('Could not save assistant chat:', e.message); return null; }
  };
  app.get('/api/chat/history', (req, res) => {
    if (!req.user) return res.status(401).json({ messages: [] });
    const rows = db.prepare('SELECT id, role, content FROM ai_chat_log WHERE user_id=? ORDER BY id DESC LIMIT 40').all(req.user.id).reverse();
    res.json({ messages: rows });
  });
  // Editing an earlier message throws away that message and everything after it, so the saved chat matches the screen.
  app.post('/api/chat/rewind', (req, res) => {
    if (!req.user) return res.status(401).json({});
    db.prepare('DELETE FROM ai_chat_log WHERE user_id=? AND id>=?').run(req.user.id, Number(req.body && req.body.id) || 0);
    res.json({ ok: true });
  });
  app.post('/api/chat/clear', (req, res) => {
    if (!req.user) return res.status(401).json({});
    db.prepare('DELETE FROM ai_chat_log WHERE user_id=?').run(req.user.id);
    res.json({ ok: true });
  });

  // What the library knows about the question, limited to materials this person is allowed to read.
  function libraryFor(user, question) {
    try {
      const staff = !!(can && can.pages && can.pages(user)), out = [];
      for (const h of KB.search(db, question, 8)) {
        const p = db.prepare('SELECT id, slug, title, kind, paid, dept, level, semester, university, members_only FROM pages WHERE id=?').get(h.id);
        if (!p || !sortedFor(p, user)) continue;
        if (p.paid && !staff && !hasPurchased(user.id, p.id)) continue;
        out.push('From "' + p.title + '" (/p/' + p.slug + '):\n' + KB.passages(h.text, question).join('\n...\n'));
        if (out.length >= 3) break;
      }
      return out.join('\n\n').slice(0, 4500);
    } catch (e) { return ''; }
  }

  // For the site owner only: live numbers so the assistant can say how the site is doing and what needs attention.
  function siteReport() {
    const n = (sql, ...a) => { try { const r = db.prepare(sql).get(...a); return r ? Object.values(r)[0] : 0; } catch (e) { return null; } };
    const rows = [
      ['Members in total', n('SELECT COUNT(*) FROM users')],
      ['New members in the last 24 hours', n("SELECT COUNT(*) FROM users WHERE created_at > datetime('now','-1 day')")],
      ['New members in the last 7 days', n("SELECT COUNT(*) FROM users WHERE created_at > datetime('now','-7 days')")],
      ['Members who have not confirmed their email', n('SELECT COUNT(*) FROM users WHERE verified=0')],
      ['Materials and pages on the site', n('SELECT COUNT(*) FROM pages')],
      ['Payments that completed in the last 7 days', n("SELECT COUNT(*) FROM flw_payments WHERE status IN ('paid','successful','success','completed') AND created_at > ?", Date.now() - 7 * 864e5)],
      ['Payments started but not finished in the last 7 days', n("SELECT COUNT(*) FROM flw_payments WHERE status='pending' AND created_at > ?", Date.now() - 7 * 864e5)],
      ['Feedback messages not yet read', n('SELECT COUNT(*) FROM feedback WHERE read=0')],
      ['Help chats waiting for staff', n("SELECT COUNT(*) FROM help_threads WHERE status='open' AND unread_staff=1")],
      ['News posts waiting for approval', n("SELECT COUNT(*) FROM news WHERE status LIKE 'pending%'")],
      ['Position claims waiting to be verified', n("SELECT COUNT(*) FROM users WHERE position_status='pending'")]
    ].filter(r => r[1] !== null);
    return rows.map(r => '- ' + r[0] + ': ' + r[1]).join('\n');
  }

  function buildSystem(user, question) {
    const catalog = materialsCatalog(user);
    const excerpt = pageExcerpt(user, question);
    const library = libraryFor(user, question);
    const who = [
      user.name || 'Student',
      user.department ? ('Department: ' + user.department) : '',
      user.level ? ('Level: ' + user.level) : '',
      user.university || '',
      user.graduated ? 'Graduate' : ''
    ].filter(Boolean).join(' · ');

    const owner = user.role === 'admin' ? [
      '',
      'SITE OWNER VIEW (the person asking is the site owner/admin):',
      '- When they ask how the site is doing, give a short report from the numbers below: first one line on overall health, then only the items that need attention, each on its own line with what to do (for example: open Admin, then Feedback).',
      '- Say plainly that these numbers are from the database right now. Do not guess any number that is not listed.',
      siteReport()
    ] : [];
    return [
      'You are the official assistant for Studies Hub — a university study website used by Nigerian students.',
      '',
      'YOUR JOB:',
      '- Help students find and understand study materials, CBT practice, notes, PDFs and videos available to them.',
      '- Explain clearly how to use the website (Dashboard, Chat, News, Settings, payments, friends, groups, calls).',
      '- Answer questions about materials when you have the content or metadata.',
      '- Be short, clear, friendly and practical. Use simple English.',
      '',
      'HOW TO WRITE (very important):',
      '- Write plain text only. Never use markdown: no asterisks, no #, no backticks, no tables.',
      '- Start with one short sentence that answers the question. Then, if needed, give steps.',
      '- For steps write each on its own line as "1. ...", "2. ...". For a short list write each item on its own line starting with "- ".',
      '- Keep every line under about 20 words. Put a blank line between parts. Use at most 6 lines unless the student asks for more.',
      '- Name buttons and pages exactly as they appear, in plain words (for example: open Dashboard, then tap Materials). Do not use arrows or emojis.',
      '- End with one short question only if you need more information.',
      '- Never invent materials, links or features that do not exist. If you do not know, say so and tell the student where to look.',
      '',
      'HOW THE WEBSITE WORKS:',
      '- Home / News: public news feed. After login students go to Dashboard.',
      '- Dashboard: shows materials for the student\'s department and level. Free + paid-unlocked items are Available. Locked CBT items need payment.',
      '- Each material opens at /p/<slug>.',
      '- Chat: students must be friends first (Find people → request → accept). Groups, voice notes, photos, stickers, reactions, calls exist.',
      '- News: members can submit posts (need News admin approval).',
      '- Settings: name, username, university, department, level, picture, position, notifications.',
      '- Payments: only CBT can be pay-to-view. Student pays, admin approves, then it unlocks.',
      '- Sidebar (menu button): Home, Dashboard, News, Browse pages, Chat, Settings.',
      '',
      'CURRENT STUDENT:',
      who,
      '',
      'MATERIALS THIS STUDENT CAN SEE:',
      (catalog.length ? catalog.join('\n') : 'No materials visible for this student yet.'),
      '',
      excerpt ? ('RELEVANT MATERIAL CONTENT:\n' + excerpt) : '',
      library ? ('\nLIBRARY: PASSAGES FROM THE SITE MATERIALS THAT MATCH THIS QUESTION (this is what the materials really say; base your explanation on it and name the material it came from):\n' + library) : '',
      '',
      'PRACTICE QUESTIONS:',
      '- If the student asks for practice questions, a quiz or a CBT test, make them from the library passages or the material named. If there is nothing relevant, say so instead of inventing.',
      '- Write each question like this, with a blank line between questions: "1. Question text", then four lines "A. ...", "B. ...", "C. ...", "D. ...", then a line "Answer: B" and one short line "Why: ...". Default to 5 questions unless they ask for a number.',
      '',
      'RULES:',
      '- Only talk about materials listed above, the excerpt or the library passages.',
      '- If a material is [LOCKED], tell the student it needs payment.',
      '- Give exact menu names or paths when directing the student.',
      '- Do not reveal private data or admin tools.',
      '- Keep answers under ~180 words unless the student asks for more detail.'
    ].concat(owner).filter(Boolean).join('\n');
  }

  // Admin: ask the assistant one tiny question and show exactly what the provider answered (used by the Connection checks page).
  app.post('/admin/checks/ai', async (req, res) => {
    if (!req.user || req.user.role !== 'admin') return res.sendStatus(403);
    if (!AI) return res.json({ ok: false, error: 'No assistant key is set. Add DEEPSEEK_API_KEY (or OPENAI_API_KEY) in Railway.' });
    try { const r = await askAI([{ role: 'user', content: 'Reply with the single word: working' }], 'You are a connection test.'); res.json({ ok: true, provider: AI, model: AI_MODEL, reply: String(r).slice(0, 80) }); }
    catch (e) { res.json({ ok: false, provider: AI, model: AI_MODEL, error: String(e.message || e).slice(0, 300) }); }
  });

  app.post('/api/chat', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in to use the assistant.' });
    if (!AI) return res.status(503).json({ error: 'The assistant is not set up yet.' });
    if (Date.now() < pausedUntil) return res.status(503).json({ error: waitText() });
    if (limited('chat:' + req.user.id, 20, 10 * 60e3)) {
      return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
    }

    const msgs = (Array.isArray(req.body.messages) ? req.body.messages : [])
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .slice(-10)
      .map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));

    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') {
      return res.status(400).json({ error: 'Send a question first.' });
    }

    const lastQuestion = msgs[msgs.length - 1].content;

    try {
      const system = buildSystem(req.user, lastQuestion);
      let reply = await askAI(msgs, system);
      if (!reply || !reply.trim()) reply = await askAI(msgs, system); // some free models now and then send nothing back; ask once more
      if (!reply || !reply.trim()) return res.status(502).json({ error: 'I could not come up with an answer. Please ask again, maybe in different words.' });
      const ids = keep(req.user.id, lastQuestion, reply);
      res.json({ reply, ids });
    } catch (e) {
      console.error('AI error:', e.message);
      if (e.limit) return res.status(503).json({ error: waitText() });
      res.status(502).json({ error: req.user.role === 'admin' ? 'The assistant could not answer: ' + String(e.message || e).slice(0, 200) : 'The assistant could not answer right now. Please try again.' });
    }
  });

  // A voice note from the chat window: it comes in as raw audio and goes back as written words, which the window then sends as a normal question.
  app.post('/api/chat/voice', require('express').raw({ type: () => true, limit: '12mb' }), async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in to use the assistant.' });
    if (limited('voice:' + req.user.id, 15, 10 * 60e3)) return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
    try {
      const text = await require('./ai_voice').transcribe(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), String(req.headers['content-type'] || 'audio/webm'));
      if (!text) return res.status(422).json({ error: 'I could not hear any words in that. Please try again, a little closer to the microphone.' });
      res.json({ text: text.slice(0, 1000) });
    } catch (e) {
      console.error('Voice note error:', e.message);
      res.status(e.nokey ? 503 : 502).json({ error: e.nokey ? 'Voice notes are not switched on yet.' + (req.user.role === 'admin' ? ' ' + e.message : '') : 'I could not listen to that voice note. Please try again.' });
    }
  });

  // Used by the Telegram bot: one question in, one plain answer out. The chat is remembered under memId (the person's own id, or a guest id).
  async function chatReply(user, text, memId) {
    if (!AI) return 'The assistant is not set up yet.';
    if (Date.now() < pausedUntil) return waitText();
    try {
      const rows = db.prepare('SELECT role, content FROM ai_chat_log WHERE user_id=? ORDER BY id DESC LIMIT 8').all(memId).reverse();
      const msgs = rows.concat([{ role: 'user', content: String(text).slice(0, 1000) }]);
      while (msgs.length && msgs[0].role !== 'user') msgs.shift();
      const system = buildSystem(user, text);
      let reply = await askAI(msgs, system);
      if (!reply || !reply.trim()) reply = await askAI(msgs, system);
      if (!reply || !reply.trim()) return 'I could not come up with an answer. Please ask again, maybe in different words.';
      keep(memId, text, reply);
      return reply;
    } catch (e) {
      console.error('AI error (telegram):', e.message);
      return e.limit ? waitText() : 'The assistant could not answer right now. Please try again in a moment.';
    }
  }
  const forget = memId => db.prepare('DELETE FROM ai_chat_log WHERE user_id=?').run(memId);
  return { chatReply, forget };
}

module.exports = { register, provider };
