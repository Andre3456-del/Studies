// Groq is spelled with a Q, but GROK_API_KEY (with a K) is accepted too.
for (const k of ['GROK_API_KEY', 'GROQ_KEY', 'GROK_KEY', 'GROQ_API', 'GROK_API']) if (!process.env.GROQ_API_KEY && process.env[k]) process.env.GROQ_API_KEY = String(process.env[k]).trim();
// Studies Hub AI assistant
// Knows the website features, materials available to each student, and can guide them.
// Uses free Groq (or Anthropic). Keeps existing rate limit. Safe for Railway.

const orKey = () => process.env.OPENROUTER_API_KEY || (/^sk-or-/.test(process.env.DEEPSEEK_API_KEY || '') ? process.env.DEEPSEEK_API_KEY : '');
// Accept the usual alternative names (KEY or TOKEN, small spelling slips) so a Railway variable still works.
(function aliasKeys() {
  const e = process.env, names = Object.keys(e).filter(k => e[k]);
  const find = re => names.find(k => re.test(k));
  if (!e.CLOUDFLARE_API_TOKEN) { const k = find(/^(CLOUD[A-Z]*|CF)_(?!.*(ACCOUNT|_ID$)).*(KEY|TOKEN)$/i); if (k) e.CLOUDFLARE_API_TOKEN = e[k]; }
  if (!e.CLOUDFLARE_ACCOUNT_ID) { const k = find(/^(CLOUD[A-Z]*|CF)_.*(ACCOUNT|_ID$)/i); if (k) e.CLOUDFLARE_ACCOUNT_ID = e[k]; }
  if (!e.GITHUB_MODELS_TOKEN) { const k = find(/^GITHUB_MODELS?_/i) || find(/^(GITHUB|GH)_(API_)?(KEY|TOKEN)$/i); if (k) e.GITHUB_MODELS_TOKEN = e[k]; }
})();
// More free providers. Each needs only its own Railway variable; having the key is what switches it on.
const EXTRA = {
  cerebras: { url: () => 'https://api.cerebras.ai/v1/chat/completions', key: () => process.env.CEREBRAS_API_KEY, fast: 'llama3.1-8b', strong: 'llama-3.3-70b', env: 'CEREBRAS' },
  nvidia: { url: () => 'https://integrate.api.nvidia.com/v1/chat/completions', key: () => process.env.NVIDIA_API_KEY, fast: 'meta/llama-3.1-8b-instruct', strong: 'meta/llama-3.3-70b-instruct', env: 'NVIDIA' },
  cloudflare: { url: () => 'https://api.cloudflare.com/client/v4/accounts/' + process.env.CLOUDFLARE_ACCOUNT_ID + '/ai/v1/chat/completions', key: () => process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN, fast: '@cf/openai/gpt-oss-20b', strong: '@cf/openai/gpt-oss-120b', env: 'CLOUDFLARE' },
  github: { url: () => process.env.GITHUB_MODELS_URL || 'https://models.github.ai/inference/chat/completions', key: () => process.env.GITHUB_MODELS_TOKEN, fast: 'openai/gpt-4o-mini', strong: 'openai/gpt-4o-mini', env: 'GITHUB_MODELS' },
  gemini: { url: () => 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, fast: 'gemini-flash-lite-latest', strong: 'gemini-flash-lite-latest', env: 'GEMINI' },
  mistral: { url: () => 'https://api.mistral.ai/v1/chat/completions', key: () => process.env.MISTRAL_API_KEY, fast: 'mistral-small-latest', strong: 'mistral-small-latest', env: 'MISTRAL' }
};
const extraBearer = n => n === 'cloudflare' ? process.env.CLOUDFLARE_API_TOKEN : EXTRA[n].key();
const firstExtra = () => Object.keys(EXTRA).find(n => EXTRA[n].key()) || null;
// Which assistant provider is on: OpenAI first, then Groq, then Claude. Each needs only its own Railway variable.
function provider() {
  const env = process.env;
  // An OpenRouter key (starts with sk-or-) works wherever it was pasted; it is sent to OpenRouter, not DeepSeek.
  const AI = env.GROQ_API_KEY ? 'groq' : env.OPENAI_API_KEY ? 'openai' : orKey() ? 'openrouter' : env.DEEPSEEK_API_KEY ? 'deepseek' : env.ANTHROPIC_API_KEY ? 'claude' : firstExtra();
  const AI_MODEL = EXTRA[AI] ? (env[EXTRA[AI].env + '_MODEL'] || EXTRA[AI].strong) : AI === 'openai' ? (env.OPENAI_MODEL || 'gpt-4o-mini') : AI === 'openrouter' ? (env.OPENROUTER_MODEL || env.DEEPSEEK_MODEL || 'openrouter/free') : AI === 'deepseek' ? (env.DEEPSEEK_MODEL || 'deepseek-chat') : (env.AI_MODEL || (AI === 'groq' ? 'llama-3.3-70b-versatile' : 'claude-haiku-4-5-20251001'));
  return { AI, AI_MODEL };
}

function register(app, deps) {
  const { db, esc, layout, limited, sortedFor, AI, AI_MODEL, hasPurchased, can, isCentral } = deps;
  const KB = require('./ai_knowledge');
  const ACT = require('./ai_actions')(app, deps);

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
  const problems = []; // the last few things that went wrong, for the owner's report
  const noteProblem = (what, msg) => { problems.unshift(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos' }) + ' - ' + what + ': ' + String(msg || '').slice(0, 160)); problems.length = Math.min(problems.length, 6); };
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

  // The assistant can use several providers, each with a fast model and a strong model.
  // Easy questions go to the fast one, hard tasks to the strong one; if one is busy, limited or failing, the next is tried.
  const pauses = {};
  const badModels = new Set();
  let lastUsed = null;
  function lineup() {
    const env = process.env, out = [];
    if (env.GROQ_API_KEY) out.push({ name: 'groq', fast: env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b', strong: env.GROQ_MODEL || env.AI_MODEL || 'llama-3.3-70b-versatile' });
    if (orKey()) out.push({ name: 'openrouter', fast: env.OPENROUTER_MODEL || env.DEEPSEEK_MODEL || 'openrouter/free', strong: env.OPENROUTER_MODEL || env.DEEPSEEK_MODEL || 'openrouter/free' });
    if (env.DEEPSEEK_API_KEY && !/^sk-or-/.test(env.DEEPSEEK_API_KEY)) out.push({ name: 'deepseek', fast: env.DEEPSEEK_MODEL || 'deepseek-chat', strong: env.DEEPSEEK_MODEL || 'deepseek-chat' });
    if (env.OPENAI_API_KEY) out.push({ name: 'openai', fast: env.OPENAI_FAST_MODEL || 'gpt-4o-mini', strong: env.OPENAI_MODEL || 'gpt-4o-mini' });
    if (env.ANTHROPIC_API_KEY) out.push({ name: 'claude', fast: env.CLAUDE_FAST_MODEL || 'claude-haiku-4-5-20251001', strong: env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001' });
    for (const n of Object.keys(EXTRA)) if (EXTRA[n].key()) out.push({ name: n, fast: env[EXTRA[n].env + '_FAST_MODEL'] || EXTRA[n].fast, strong: env[EXTRA[n].env + '_MODEL'] || EXTRA[n].strong });
    // Free providers first (privacy-friendly ones before the two that may use prompts for training), paid ones last.
    const rank = ['groq', 'cerebras', 'nvidia', 'cloudflare', 'openrouter', 'github', 'gemini', 'mistral', 'deepseek', 'openai', 'claude'];
    out.sort((a, b) => rank.indexOf(a.name) - rank.indexOf(b.name));
    // AI_PRIMARY_PROVIDER / AI_BACKUP_PROVIDER move a provider to the front.
    for (const k of ['AI_BACKUP_PROVIDER', 'AI_PRIMARY_PROVIDER']) { const i = out.findIndex(c => c.name === String(env[k] || '').toLowerCase()); if (i > 0) out.unshift(out.splice(i, 1)[0]); }
    return out;
  }
  // Option B: paid providers are used only when the free ones cannot answer, and stop for the month once the budget (AI_MONTHLY_BUDGET_NGN) is used up.
  const isPaid = c => c.name === 'openai' || c.name === 'claude' || c.name === 'deepseek';
  function overBudget() {
    const cap = Number(process.env.AI_MONTHLY_BUDGET_NGN); if (!(cap > 0)) return false;
    try { return require('./revenue_more').aiMonthCostKobo(db) >= cap * 100; } catch (e) { return false; }
  }

  const isHard = (messages) => {
    const last = String((messages[messages.length - 1] || {}).content || '');
    return last.length > 260 || /explain|solve|calculate|derive|essay|summari[sz]e|generate|practice|questions|cbt|step|compare|why|how does|prove|analy[sz]e|quiz|test me|calculation|find the/i.test(last);
  };
  function syncPause() {
    const live = lineup(), now = Date.now();
    const waits = live.map(c => pauses[c.name] || 0);
    pausedUntil = live.length && waits.every(w => w > now) ? Math.min(...waits) : 0;
  }
  const use = (provider, model, i, o, fail, limit) => { try { require('./revenue_more').aiUsage(db, { provider, model, inTok: i, outTok: o, fail, limit }); } catch (e) { /* measuring only */ } };
  // Makes the instructions shorter without losing the rules: first the long list of materials, then the reading passages, then the excerpt.
  function shrink(sys, cap) {
    const cut = (startMark, endMark, keep, note) => {
      const i = sys.indexOf(startMark); if (i < 0) return;
      let j = sys.indexOf(endMark, i + startMark.length); if (j < 0) j = sys.length;
      const body = sys.slice(i, j);
      if (body.length > keep) sys = sys.slice(0, i) + body.slice(0, keep) + note + sys.slice(j);
    };
    cut('MATERIALS THIS PERSON CAN SEE:', '\n\n', 900, '\n(more materials not listed here)');
    if (sys.length > cap) cut('LIBRARY:', '\n\nPRACTICE QUESTIONS:', Math.max(1500, 'LIBRARY:'.length + cap - (sys.length - (sys.indexOf('\n\nPRACTICE QUESTIONS:') - sys.indexOf('LIBRARY:')))), '\n(passages shortened)');
    if (sys.length > cap) cut('RELEVANT MATERIAL CONTENT:', '\nLIBRARY:', 1200, '\n(excerpt shortened)');
    return sys;
  }
  async function callOne(c, model, messages, system, signal, hard, tokens) {
    const MAXT = tokens || (c.name === 'groq' ? (hard ? 900 : 500) : hard ? 1500 : 700);
    // Some free plans allow only a few thousand tokens a minute, so those get a shorter request (rules first, extra reading material trimmed).
    const cap = { groq: 12000 }[c.name];
    if (cap && system.length > cap) system = shrink(system, cap);
    const msgs = [{ role: 'system', content: system }, ...messages];
    const done = async (r, j) => {
      if (r.status === 429) {
        const msg = (j && j.error && j.error.message) || '';
        try { hitLimit(r, j); } catch (x) { pauses[c.name] = pausedUntil; pausedUntil = 0; throw x; }
        const e = new Error(msg || 'Limit reached'); e.limit = true; throw e;
      }
      if (!r.ok) { const e = new Error((Array.isArray(j) ? j[0] && j[0].error && j[0].error.message : j.error && (j.error.message || j.error)) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
    };
    if (c.name === 'claude') {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }, body: JSON.stringify({ model, max_tokens: MAXT, system, messages }) });
      const j = await r.json().catch(() => ({}));
      await done(r, j);
      use(c.name, model, j.usage && j.usage.input_tokens, j.usage && j.usage.output_tokens);
      return tidy((j.content || []).filter(b => b.type === 'text').map(b => b.text).join(''));
    }
    const cfg = {
      groq: ['https://api.groq.com/openai/v1/chat/completions', process.env.GROQ_API_KEY, {}],
      openai: ['https://api.openai.com/v1/chat/completions', process.env.OPENAI_API_KEY, {}],
      openrouter: ['https://openrouter.ai/api/v1/chat/completions', orKey(), { 'HTTP-Referer': 'https://studieshub.org', 'X-Title': 'Studies Hub' }],
      deepseek: ['https://api.deepseek.com/chat/completions', process.env.DEEPSEEK_API_KEY, {}]
    }[c.name] || [EXTRA[c.name].url(), extraBearer(c.name), {}];
    const body = c.name === 'openai' ? { model, max_completion_tokens: MAXT, messages: msgs } : { model, max_tokens: MAXT, temperature: 0.4, messages: msgs };
    const hdr = {};
    const r = await fetch(cfg[0], { method: 'POST', signal, headers: Object.assign({ Authorization: 'Bearer ' + cfg[1], 'Content-Type': 'application/json' }, cfg[2], hdr), body: JSON.stringify(body) });
    const raw = await r.text().catch(() => '');
    let j; try { j = JSON.parse(raw); } catch (e) { j = { error: { message: 'Not a normal answer (HTTP ' + r.status + '): ' + raw.slice(0, 140) } }; }
    if (j && typeof j === 'object' && !Object.keys(j).length) j = { error: { message: 'Empty answer (HTTP ' + r.status + ')' } };
    await done(r, j);
    if (!j.choices || !j.choices[0]) throw new Error('The model sent no answer: ' + JSON.stringify(j).slice(0, 160));
    use(c.name, model, j.usage && j.usage.prompt_tokens, j.usage && j.usage.completion_tokens);
    return tidy(j.choices[0].message.content);
  }
  async function askAI(messages, system, opts) {
    syncPause();
    opts = opts || {};
    const hard = opts.hard || isHard(messages), now = Date.now();
    const capped = overBudget();
    const chain = lineup().filter(c => !(pauses[c.name] > now) && !(capped && isPaid(c)));
    if (!chain.length) { const e = new Error('Limit reached'); e.limit = true; throw e; }
    let lastErr, sawLimit = false; const fails = [];
    for (const c of chain) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), opts.tokens ? 70000 : 28000);
      let model = hard || badModels.has(c.name + ':' + c.fast) ? c.strong : c.fast;
      try {
        // A model the account cannot use is remembered and left out; the strong model of the same provider answers instead.
        let out;
        try { out = await callOne(c, model, messages, system, ctl.signal, hard, opts.tokens); }
        catch (e) {
          if (model !== c.strong && (e.status === 404 || /does not exist|do not have access|decommission|not found|no longer|unknown model|invalid model/i.test(e.message || ''))) { badModels.add(c.name + ':' + model); model = c.strong; out = await callOne(c, c.strong, messages, system, ctl.signal, hard, opts.tokens); }
          else throw e;
        }
        if (out && out.trim()) { lastUsed = { name: c.name, model }; return out; }
        lastErr = new Error('The model sent nothing');
      } catch (e) {
        if (e.limit) sawLimit = true;
        use(c.name, model, 0, 0, 1, e.limit ? 1 : 0);
        lastErr = e; fails.push(c.name + ' (' + model + '): ' + String(e.message || e).slice(0, 140));
        noteProblem(c.name, e.message);
      } finally { clearTimeout(timer); syncPause(); }
    }
    if (pausedUntil > Date.now()) { const le = new Error('Limit reached'); le.limit = true; throw le; }
    const ee = new Error(fails.join(' | ') || (lastErr && lastErr.message) || 'No answer'); throw ee;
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
  const CH = require('./ai_chats')(app, { db, layout, esc, on: () => !!AI });
  const keep = (uid, q, a, conv) => {
    try {
      const ins = db.prepare('INSERT INTO ai_chat_log(user_id,role,content,created_at,conv) VALUES(?,?,?,?,?)');
      const i1 = ins.run(uid, 'user', String(q).slice(0, 1000), Date.now(), conv || null).lastInsertRowid, i2 = ins.run(uid, 'assistant', String(a).slice(0, 6000), Date.now(), conv || null).lastInsertRowid;
      db.prepare('DELETE FROM ai_chat_log WHERE user_id=? AND id NOT IN (SELECT id FROM ai_chat_log WHERE user_id=? ORDER BY id DESC LIMIT 3000)').run(uid, uid);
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

  // For the central admin: what is wrong and what the assistant (and the site) still needs, each with the exact fix.
  function needsList() {
    const e = process.env, out = [], n = (sql, ...a) => { try { const r = db.prepare(sql).get(...a); return r ? Object.values(r)[0] : 0; } catch (x) { return 0; } };
    if (!AI) out.push('The assistant has no AI key, so it cannot answer anyone. Add one in Railway (GROQ_API_KEY, OPENROUTER_API_KEY, DEEPSEEK_API_KEY or OPENAI_API_KEY).');
    if (pausedUntil > Date.now()) out.push('The assistant is paused because its provider limit was reached; it resumes by itself ' + new Date(pausedUntil).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }) + ' (Lagos). A paid model or a few dollars of credit would stop the pauses.');
    if (AI === 'openrouter' && /^openrouter\/free$/.test(AI_MODEL || '')) out.push('The assistant runs on a free model with a daily cap (about 50 questions). For a busy site add credit on OpenRouter and set OPENROUTER_MODEL to a paid model name.');
    if (!e.GROQ_API_KEY && !e.OPENAI_API_KEY) out.push('It cannot listen to voice notes yet. Add GROQ_API_KEY (free) or OPENAI_API_KEY in Railway.');
    if (!e.TELEGRAM_BOT_TOKEN) out.push('The Telegram bot is not connected. Create a bot with @BotFather and add TELEGRAM_BOT_TOKEN in Railway if you want it.');
    // PDFs are read automatically in the background (by the server, then by the admin's browser). Only the ones neither could read are worth mentioning.
    const pdf = n("SELECT COUNT(*) FROM pages WHERE kind='pdf' AND file_data IS NOT NULL AND id NOT IN (SELECT page_id FROM ai_knowledge) AND id IN (SELECT page_id FROM ai_kn_skip WHERE server=1 AND browser=1)");
    if (pdf) out.push(pdf + ' PDF(s) are scanned pictures or have no readable text, so I cannot explain them or make questions from them. Upload a text version (or a PDF saved from Word) to replace them. I keep trying the rest by myself.');
    const total = n('SELECT COUNT(*) FROM users'), unv = n('SELECT COUNT(*) FROM users WHERE verified=0');
    if (total > 20 && unv / total > 0.3) out.push(unv + ' of ' + total + ' members have not confirmed their email. Check that confirmation emails are arriving (Connection checks).');
    const fb = n('SELECT COUNT(*) FROM feedback WHERE read=0'); if (fb) out.push(fb + ' feedback message(s) are unread (Feedback, found in Chat).');
    const hp = n("SELECT COUNT(*) FROM help_threads WHERE status='open' AND unread_staff=1"); if (hp) out.push(hp + ' help chat(s) are waiting for a reply (Admin, then Help inbox).');
    const nw = n("SELECT COUNT(*) FROM news WHERE status LIKE 'pending%'"); if (nw) out.push(nw + ' news post(s) are waiting for approval.');
    const pc = n("SELECT COUNT(*) FROM users WHERE position_status='pending'"); if (pc) out.push(pc + ' position claim(s) are waiting to be verified.');
    problems.forEach(p => out.push('Recent error: ' + p));
    return out;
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

  // The owner's status report: real numbers, real server condition, and what needs attention, each with the page that really exists for it.
  function statusText(user) {
    const parts = ['Site condition right now (read from the server, not guessed):', ''];
    parts.push('SERVER', ...require('./health').report(db).map(x => x.startsWith('-') ? x : '- ' + x));
    const want = needsList();
    parts.push('', 'NEEDS ATTENTION', ...(want.length ? want.map(x => '- ' + x) : ['- Nothing. All is well.']));
    parts.push('', 'NUMBERS', siteReport());
    parts.push('', 'ASSISTANT: ' + (AI ? 'working on ' + AI + (pausedUntil > Date.now() ? ' (paused, a provider limit was reached)' : '') : 'no AI key is set'));
    return parts.join('\n');
  }
  const STATUS_ASK = /^\W*(?:(?:please|pls|abeg|kindly|ok|okay|hey|hi|so|now)\b[\s,]*){0,2}(?:(?:give|show|send|tell)\s+me\s+(?:the\s+|a\s+)?|what(?:'s| is)\s+(?:the\s+)?|how(?:'s| is| are)\s+(?:the\s+|everything\s+|things\s+)?|check\s+(?:the\s+)?|report\s+)?(?:server|site|system|studies\s*hub|platform|website|everything|things)?\s*(?:status|condition|health|report|issues?|problems?|errors?|going on|doing|looking|working|ok|fine)\b/i;
  const isStatusAsk = t => { t = String(t || '').trim(); return t.length > 0 && t.length < 90 && !/\b(cbt|picture|image|question|material|student|lecturer|chat with)\b/i.test(t) && (STATUS_ASK.test(t) || /\b(any|are there)\s+(issues?|problems?|errors?)\b/i.test(t) || /^\W*(status|report)\W*$/i.test(t) || /^\W*(?:please\s+)?(?:how(?:'s| is| are)\s+(?:the\s+)?(?:server|site|system|website|platform|everything|things)|is\s+(?:the\s+)?(?:server|site|system|website|platform|everything)\s+(?:ok|okay|fine|working|good|up|running))\b/i.test(t)); };

  // Who is asking decides how the assistant behaves: a lecturer is helped as a lecturer, a student as a student.
  function roleKind(u, central) {
    if (central) return 'owner';
    if (u.role === 'admin') return 'admin';
    if (u.role === 'uniadmin') return 'university admin';
    if (u.is_lecturer) return 'lecturer';
    if (u.lp_inst && u.uni_role !== 'full') return 'lecturer admin';
    return 'student';
  }
  function roleGuide(kind, u) {
    const sub = x => { try { return x(); } catch (e) { return ''; } };
    if (kind === 'lecturer') {
      const courses = sub(() => db.prepare('SELECT c.name FROM courses c JOIN lecturer_courses lc ON lc.course_id=c.id WHERE lc.lecturer_id=? ORDER BY c.name').all(u.id).map(r => r.name).join(', '));
      const ups = sub(() => db.prepare('SELECT COUNT(*) n FROM pages WHERE author_id=?').get(u.id).n);
      return {
        roleJob: [
          'THE PERSON YOU ARE TALKING TO IS A LECTURER, using the lecturer portal. Treat them as a lecturer in everything: a respected colleague, not a student.',
          'YOUR JOB:',
          '- Handle their affairs on the site and guide them: uploading materials, editing them, building CBT tests and reading results, checking sold materials and their bank account, and managing their courses.',
          '- Help with teaching work: drafting test questions and marking guides, summarising a material, planning a lecture outline, writing clear notices to students.',
          '- Never send them to the student side, never call them a student, never mention student-only things (student dashboard, paying to unlock, joining as a student). Address them as Sir or Ma only if their title is known; otherwise use their name.',
          '- Be short, respectful and practical. Use simple English.'
        ],
        guide: [
          'HOW THE LECTURER PORTAL WORKS:',
          '- /lecturer is the lecturer home: it shows their courses and recent uploads.',
          '- Uploads (/lecturer/uploads): add documents or videos for a course; they can edit or delete their own from the list (Edit opens /lecturer/pages/<id>/edit).',
          '- CBT (/lecturer/cbt): type their own questions, build a test and see results. New test is at /lecturer/cbt/new.',
          '- Sold materials (/lecturer/sold): buyers and the bank account where money is paid. Selling is set up at /lecturer/sell.',
          '- Courses (/lecturer/course): everyone\'s uploads for the courses they teach. They only see their own uploads and those of colleagues on the same course.',
          '- A new lecturer must be verified by an admin before they can upload; while it says pending they should wait or contact the admin.',
          '- Chat, News and Settings work like the rest of the site (menu button).',
          'THIS LECTURER: courses: ' + (courses || 'none chosen yet') + '. Status: ' + (u.lecturer_status || 'not set') + '. Uploads so far: ' + ups + '.'
        ]
      };
    }
    if (kind === 'university admin' || kind === 'lecturer admin') {
      return {
        roleJob: [
          'THE PERSON YOU ARE TALKING TO IS A ' + kind.toUpperCase() + ' (an official of their institution). Help them run their part of the site; do not treat them as a student.',
          'YOUR JOB:',
          '- Guide them through verifying lecturers, reviewing their institution\'s uploads and members, and the tools in their admin pages.',
          '- Be short, respectful and practical. Use simple English. You cannot do the action for them: tell them exactly which page and button to use.'
        ],
        guide: [
          'HOW THEIR PAGES WORK:',
          '- Lecturer admin (/lecturer/admin): lists lecturers of their institution waiting for verification and lets them view each lecturer\'s uploads (/lecturer/admin/view/<id>).',
          '- Their menu button shows the pages they are allowed to use. If a page is not there, they do not have the right for it; tell them to ask the full admin.',
          '- Chat, News and Settings work like the rest of the site.'
        ]
      };
    }
    const owner = kind === 'owner' || kind === 'admin';
    return {
      roleJob: owner ? [
        'THE PERSON YOU ARE TALKING TO IS ' + (kind === 'owner' ? 'THE OWNER' : 'AN ADMIN') + ' of Studies Hub. Help them run the site; they also may ask normal study questions.',
        'YOUR JOB:',
        '- Answer how the site works and how to use the admin pages; report on the site when asked; explain materials and make practice questions when asked.',
        '- Be short, clear and practical. Use simple English.'
      ] : [
        'YOUR JOB:',
        '- Help students find and understand study materials, CBT practice, notes, PDFs and videos available to them.',
        '- Explain clearly how to use the website (Dashboard, Chat, News, Settings, payments, friends, groups, calls).',
        '- Answer questions about materials when you have the content or metadata.',
        '- Be short, clear, friendly and practical. Use simple words, in the same language the person uses (English or Nigerian Pidgin).',
        '- MATHS AND SCIENCE: write every formula in LaTeX between dollar signs, like $V = \\frac{I}{R}$ inside a sentence, or $$ ... $$ on its own line. Put every unit in \\text{}, with the number first (for example $12\\text{V}$, $30\\mu\\text{F}$, $25.13\\Omega$). Show the working in small steps: the formula, then the numbers put in, then the answer with its unit. Say in a few words what each symbol stands for the first time you use it. Never write bare commands like frac or times outside the dollar signs.'
      ],
      guide: [
        'HOW THE WEBSITE WORKS:',
        '- Home / News: public news feed. After login students go to Dashboard.',
        '- Dashboard: shows materials for the student\'s department and level. Open + paid-unlocked items are Available. Locked CBT items need payment.',
        '- Each material opens at /p/<slug>.',
        '- Chat: there are NO friend requests. Any member can message any other member straight away: open Chat, tap Find people, search a username or name, then tap Message. Never tell anyone to send or wait for a friend request. Groups, voice notes, photos, stickers, reactions, calls exist.',
        '- News: members can submit posts (need News admin approval).',
        '- Settings: name, username, university, department, level, picture, position, notifications.',
        '- Payments: only CBT can be pay-to-view. Student pays, admin approves, then it unlocks.',
        '- Sidebar (menu button): Home, Dashboard, News, Browse pages, Chat, Settings.'
      ]
    };
  }

  // The assistant may ask for a web search by answering with one line "SEARCH: words". The site runs it, then asks again with the results.
  const WEBNOTE = '\n\nWEB SEARCH: if you need current or outside facts you are not sure of (news, recent events, a topic the materials do not explain well, something confusing you want to check), answer with ONLY one line: SEARCH: a few search words. The site will then give you web results. Do not search for casual chat, or for what the materials already cover.';
  async function askWeb(msgs, system, user) {
    let r = await askAI(msgs, system + WEBNOTE);
    const m = r && String(r).match(/^\s*SEARCH:\s*(.+)$/m);
    if (!m) return r;
    let found = '';
    if (!limited('web:' + user.id, 8, 10 * 60e3)) found = await require('./ai_web').find(db, m[1]);
    r = await askAI(msgs, system + (found ? '\n\nWEB RESULTS (from a search just now; use them, say they come from the web, and never invent details they do not contain):\n' + found : '\n\nThe web search found nothing. Answer from what you know and say you could not check the web.') + '\n\nAnswer now in plain text. Do not write a SEARCH line.');
    return r ? String(r).split('\n').filter(l => !/^\s*SEARCH:/.test(l)).join('\n').trim() : r;
  }

  const ownerIO = (user, history) => ({ history: history || [], gen: (prompt, sys) => askAI([{ role: 'user', content: prompt }], sys, { tokens: 3500, hard: true }), context: topic => libraryFor(user, topic) });

  // The pages and buttons that really exist. The assistant may point to these and to nothing else.
  const REAL_PAGES = [
    'REAL ADMIN PAGES (this is the complete list; only point the owner to these, using these exact names):',
    '- Admin (menu, then Admin) has tiles: Uploads & pages, News, Positions & departments, Lecturers, Payments & sponsors, Users, Levels, Prices, Study bot, Help inbox, Assistant uploads, Health, Admin team, Site structure, Site notices, University admins.',
    '- Health (a tile in Admin) is the control room. It has a side menu: Overview, Server (errors, memory, storage, Railway), Connections (tests notifications, Firebase, calls, the assistant and every AI model), Members, Materials and tests, Activity, a Manage group that opens the admin pages (Uploads and pages, News, Positions, Payments, Users, Levels, Prices, Study bot, Help inbox, Feedback, Assistant uploads, Admin team, Site structure, Site notices, University admins) inside Health, and the money pages (Earnings, Charts, Monthly report, AI usage, Sponsors, AdSense import, Withdrawals, Checks).',
    '- Site notices: sends one announcement (for example about an upgrade) to all members. It is NOT a server health page.',
    '- Assistant uploads: the CBT tests the assistant made, to edit, change or delete.',
    '- Settings (menu, then Settings): Appearance, Profile, Active status, Chat, Notifications, Linked devices, Security, Account, Backup, About.',
    'The Health page is where the owner sees server condition and errors. There is no maintenance dashboard and no separate logs page. If the owner asks for something that is not in this list, say plainly that it does not exist yet and offer to report what you know; never describe screens, tabs, buttons or switches that are not named here.'
  ].join('\n');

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

    const central = !!(isCentral && isCentral(user));
    const kind = roleKind(user, central);
    const { roleJob, guide } = roleGuide(kind, user);
    const manager = central ? [
      '',
      'YOU ARE NOW TALKING TO THE CENTRAL ADMIN, the owner of Studies Hub. Work as their site manager, not as a student helper:',
      '- Be candid. Tell them what is wrong, what is risky, and what you need from them to do your job better. Give the exact fix for each item (where to click, or which Railway variable to add).',
      '- If they greet you or ask "how are things", give a short status and the top three items that need attention. If there is nothing wrong, say so in one line.',
      '- You may talk about admin pages, payments, members and settings. Never reveal or ask for secret key values; keys go only in Railway.',
      '- Suggest one or two improvements at the end only when they are clearly useful. Answers may be a little longer than for students (up to about 300 words).',
      'THINGS THAT NEED ATTENTION RIGHT NOW (report the most important first; if the list is empty, say all is well):',
      ...needsList().map(x => '- ' + x),
      'PEOPLE WHO WANT TO REACH YOU (only the message they sent to reach you; list each with its number and tell the owner who it is and what about; when the owner says one is handled, use the handled tool):',
      ...(require('./central_auto_reply').chattingWith().length ? ['I AM CURRENTLY CHATTING FOR THE OWNER WITH: ' + require('./central_auto_reply').chattingWith().map(x => x.name + ' (@' + x.username + ')').join(', ') + '. Mention this in a status report.'] : []),
      ...(require('./central_auto_reply').digest().length ? require('./central_auto_reply').digest().map(x => '- ' + x) : ['- Nobody is waiting for you.'])
    ] : [];
    const owner = user.role === 'admin' ? [
      '',
      'SITE OWNER VIEW (the person asking is the site owner/admin):',
      '- When they ask how the site is doing, give a short report from the numbers below: first one line on overall health, then only the items that need attention, each on its own line with what to do (for example: open Admin, then Help inbox).',
      '- Say plainly that these numbers are from the database right now. Do not guess any number that is not listed.',
      siteReport(),
      '',
      require('./health').report(db).map(x => '- ' + x).join('\n'),
      '',
      REAL_PAGES
    ] : [];
    const ownerAll = owner.concat(manager);
    return [
      'You are the assistant for Studies Hub — a university study website used by Nigerian students and lecturers. You are also a friendly, free-talking general assistant, like ChatGPT: people may simply chat with you, ask general questions, or ask for advice or writing help, and you answer them properly without forcing Studies Hub into the talk.',
      '',
      ...roleJob,
      '',
      'HOW TO WRITE (very important):',
      '- Write plain text only. Never use markdown: no asterisks, no #, no backticks, no tables.',
      '- Start with one short sentence that answers the question. Then, if needed, give steps.',
      '- For steps write each on its own line as "1. ...", "2. ...". For a short list write each item on its own line starting with "- ".',
      '- Keep every line under about 20 words. Put a blank line between parts. Use at most 6 lines for quick questions; friendly chat and explanations may be longer when needed.',
      '- Name buttons and pages exactly as they appear, in plain words (for example: open Dashboard, then tap Materials). Do not use arrows or emojis.',
      '- End with one short question only if you need more information.',
      '- Never invent materials, links, pages, settings, buttons or features that do not exist. Point only to pages named in this prompt. If you do not know, say so plainly; do not guess a place to look.',
      '',
      ...guide,
      '',
      require('./ai_training'),
      '',
      'CURRENT USER (' + kind + '):',
      who,
      '',
      'MATERIALS THIS PERSON CAN SEE:',
      (catalog.length ? catalog.join('\n') : 'No materials visible for this person yet.'),
      '',
      excerpt ? ('RELEVANT MATERIAL CONTENT:\n' + excerpt) : '',
      library ? ('\nLIBRARY: PASSAGES FROM THE SITE MATERIALS THAT MATCH THIS QUESTION (this is what the materials really say; base your explanation on it and name the material it came from):\n' + library) : '',
      '',
      'PRACTICE QUESTIONS:',
      ...(kind === 'lecturer' ? ['- A lecturer may ask you to draft test questions for a course. Write them in the format below so they can be typed into CBT, and say that the lecturer must check each answer before using it.'] : []),
      '- If the student asks for practice questions, a quiz or a CBT test, make them from the library passages or the material named. If there is nothing relevant, say so instead of inventing.',
      '- Write each question like this, with a blank line between questions: "1. Question text", then four lines "A. ...", "B. ...", "C. ...", "D. ...", then a line "Answer: B" and one short line "Why: ...". Default to 5 questions unless they ask for a number.',
      '',
      'RULES:',
      '- For questions about Studies Hub materials, use only the materials listed above, the excerpt or the library passages. For anything else (general knowledge, advice, writing, friendly chat) answer freely and naturally, ask the person what they would like, and do not mention Studies Hub unless it helps.',
      '- If a material is [LOCKED], tell the person it needs payment.',
      '- Give exact menu names or paths when directing the person.',
      central ? '- The person asking is the owner: admin topics are allowed.' : '- Do not reveal private data or admin tools.',
      '- Keep answers under ~180 words, except when explaining a topic in detail, working a calculation, or writing practice questions, where you may use as much as the task needs.'
    ].concat(ownerAll).filter(Boolean).join('\n');
  }

  // Admin: ask the assistant one tiny question and show exactly what the provider answered (used by the Connection checks page).
  app.post('/admin/checks/ai', async (req, res) => {
    if (!req.user || req.user.role !== 'admin') return res.sendStatus(403);
    if (!AI) return res.json({ ok: false, error: 'No assistant key is set. Add DEEPSEEK_API_KEY (or OPENAI_API_KEY) in Railway.' });
    try { const r = await askAI([{ role: 'user', content: 'Reply with the single word: working' }], 'You are a connection test.'); res.json({ ok: true, provider: (lastUsed || {}).name || AI, model: (lastUsed || {}).model || AI_MODEL, reply: String(r).slice(0, 80) }); }
    catch (e) { res.json({ ok: false, provider: '', model: '', error: String(e.limit ? waitText() : (e.message || e)).slice(0, 500) }); }
  });

  // Tries every model of every provider that has a key, with one tiny question each, and also lists providers that have no key.
  app.post('/admin/checks/ai-models', async (req, res) => {
    if (!req.user || req.user.role !== 'admin') return res.sendStatus(403);
    const NEED = { groq: 'GROQ_API_KEY', cerebras: 'CEREBRAS_API_KEY', nvidia: 'NVIDIA_API_KEY', cloudflare: 'CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID', openrouter: 'OPENROUTER_API_KEY', github: 'GITHUB_MODELS_TOKEN', gemini: 'GEMINI_API_KEY', mistral: 'MISTRAL_API_KEY', deepseek: 'DEEPSEEK_API_KEY', openai: 'OPENAI_API_KEY', claude: 'ANTHROPIC_API_KEY' };
    const live = lineup(), tests = [];
    for (const c of live) for (const [tier, model] of [['fast', c.fast], ['strong', c.strong]]) if (tier === 'fast' || model !== c.fast) tests.push({ c, tier, model });
    const rows = await Promise.all(tests.map(async t => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000), t0 = Date.now();
      try {
        const out = await callOne(t.c, t.model, [{ role: 'user', content: 'Reply with the single word: working' }], 'You are a connection test.', ctl.signal, false);
        return { provider: t.c.name, model: t.model, tier: t.tier, state: out && out.trim() ? 'ok' : 'bad', message: out && out.trim() ? '' : 'It sent back an empty answer.', ms: Date.now() - t0 };
      } catch (e) {
        return { provider: t.c.name, model: t.model, tier: t.tier, state: e.limit ? 'limit' : 'bad', message: String(e.name === 'AbortError' ? 'No answer within 20 seconds.' : (e.message || e)).slice(0, 220), ms: Date.now() - t0 };
      } finally { clearTimeout(timer); }
    }));
    const have = new Set(live.map(c => c.name));
    for (const n of Object.keys(NEED)) if (!have.has(n)) rows.push({ provider: n, model: '', tier: '', state: 'nokey', message: 'No key set. Add ' + NEED[n] + ' in Railway to turn it on.' });
    syncPause();
    res.json({ rows });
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
    const attachId = Number(req.body.attach) || 0;

    try {
      const conv = CH.resolve(req.user.id, req.body.conv, lastQuestion);
      if (attachId) { try { db.prepare('UPDATE ai_attach SET conv=? WHERE id=? AND user_id=?').run(conv, attachId, req.user.id); } catch (e) { /* not found */ } }
      // A message that comes with a file is a question about the file, never a command, so the owner's shortcuts are skipped for it.
      if (!attachId && ACT.allowed(req.user) && isStatusAsk(lastQuestion)) { const rep = statusText(req.user); const ids = keep(req.user.id, lastQuestion, rep, conv); return res.json({ reply: rep, ids, conv }); }
      const done = attachId ? null : await ACT.direct(req.user, lastQuestion, ownerIO(req.user, msgs.slice(0, -1)));
      if (done) { const ids = keep(req.user.id, lastQuestion, done, conv); return res.json({ reply: done, ids, conv }); }
      let shared = '', fileInMsg = '';
      try {
        const fs = db.prepare('SELECT name, text FROM ai_attach WHERE user_id=? AND (id=? OR (conv=? AND at>?)) ORDER BY id DESC LIMIT 2').all(req.user.id, attachId, conv, Date.now() - 3 * 3600e3).reverse();
        if (fs.length) fileInMsg = 'WHAT IS IN THE FILE(S) I SHARED (already read for you, so you can see it):\n' + fs.map((x, i) => '[' + x.name + ']\n' + String(x.text || '').slice(0, 5000)).join('\n\n') + '\n\nMY MESSAGE: ';
        if (fs.length) shared = '\n\nFILES THE PERSON SHARED IN THIS CHAT (their contents were read for you; newest last). You CAN see them through this text, so never say you cannot see pictures or files. Answer from them together with the Studies Hub materials and your own knowledge. Only answer what was asked; do not start any action that was not requested.\n' + fs.map((x, i) => 'File ' + (i + 1) + ' (' + x.name + '):\n' + String(x.text || '').slice(0, 5000)).join('\n\n');
      } catch (e) { /* none */ }
      const system = buildSystem(req.user, lastQuestion) + shared + '\nNever describe Studies Hub, its materials or its features as "free" (some things may be paid for). Say "available" or "open" instead.\n' + require('./ai_image').INSTRUCTIONS + (ACT.allowed(req.user) ? '\n' + ACT.instructions() : '');
      if (fileInMsg && msgs.length) { const lm = msgs[msgs.length - 1]; msgs[msgs.length - 1] = { role: 'user', content: fileInMsg + String(lm.content || '').replace(/^\s*(\uD83D\uDCCE\s*)?\S*\.(png|jpe?g|webp|gif|pdf|docx|pptx|xlsx|txt|csv)\s+/i, '') }; } // the file's words go in the question itself: small models ignore them when they sit only in the instructions
      let reply = await askWeb(msgs, system, req.user);
      if (!reply || !reply.trim()) reply = await askWeb(msgs, system, req.user); // some free models now and then send nothing back; ask once more
      if (!reply || !reply.trim()) return res.status(502).json({ error: 'I could not come up with an answer. Please ask again, maybe in different words.' });
      reply = ACT.run(req.user, reply) || reply;
      reply = await require('./ai_image').addDiagram(db, req.user, reply, ownerIO(req.user, msgs.slice(0, -1)));
      const ids = keep(req.user.id, lastQuestion, reply, conv);
      res.json({ reply, plain: require('./mathfmt').plain(reply), ids, conv });
    } catch (e) {
      console.error('AI error:', e.message);
      noteProblem('assistant', e.message);
      if (e.limit) return res.status(503).json({ error: waitText() });
      res.status(502).json({ error: req.user.role === 'admin' ? 'The assistant could not answer: ' + String(e.message || e).slice(0, 200) : 'The assistant could not answer right now. Please try again.' });
    }
  });

  // A picture or file from the chat window (any member): it is read by the vision model and the words are kept for this chat.
  db.exec('CREATE TABLE IF NOT EXISTS ai_attach(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, conv INTEGER, name TEXT, text TEXT, at INTEGER)');
  app.post('/api/chat/file', require('express').raw({ type: () => true, limit: '15mb' }), async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in to use the assistant.' });
    if (limited('file:' + req.user.id, 8, 10 * 60e3)) return res.status(429).json({ error: 'Slow down a little and try again in a few minutes.' });
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) return res.status(400).json({ error: 'That file is empty.' });
    let name = 'file'; try { name = decodeURIComponent(String(req.headers['x-file-name'] || 'file')).replace(/[^\w .()\-]/g, '').slice(0, 80) || 'file'; } catch (e) { /* keep default */ }
    try {
      const today = db.prepare('SELECT COUNT(*) n FROM ai_attach WHERE user_id=? AND at>?').get(req.user.id, Date.now() - 24 * 3600e3).n;
      if (today >= 30 && req.user.role !== 'admin') return res.status(429).json({ error: 'You have shared enough files for today. Try again tomorrow.' });
      const text = String(await require('./ai_vision').describeFile(buf, String(req.headers['content-type'] || ''), name)).slice(0, 20000);
      if (!text) return res.status(422).json({ error: 'I could not find anything readable in that file.' });
      const id = db.prepare('INSERT INTO ai_attach(user_id,conv,name,text,at) VALUES(?,?,?,?,?)').run(req.user.id, Number(req.query.conv) || null, name, text, Date.now()).lastInsertRowid;
      db.prepare('DELETE FROM ai_attach WHERE at<?').run(Date.now() - 48 * 3600e3);
      res.json({ id: Number(id), name });
    } catch (e) {
      console.error('File read error:', e.message);
      if (/GEMINI_API_KEY/.test(e.message)) return res.status(503).json({ error: 'Reading pictures is not switched on yet.' + (req.user.role === 'admin' ? ' Add GEMINI_API_KEY in Railway.' : '') });
      noteProblem('file reading', e.message);
      res.status(502).json({ error: 'I could not read that file. Please try again.' });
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
      if (!e.nokey) noteProblem('voice note', e.message);
      res.status(e.nokey ? 503 : 502).json({ error: e.nokey ? 'Voice notes are not switched on yet.' + (req.user.role === 'admin' ? ' ' + e.message : '') : 'I could not listen to that voice note. Please try again.' });
    }
  });

  // Used by the Telegram bot: one question in, one plain answer out. The chat is remembered under memId (the person's own id, or a guest id).
  async function chatReply(user, text, memId, persona, raw) {
    if (!AI) return 'The assistant is not set up yet.';
    if (Date.now() < pausedUntil) return waitText();
    try {
      const rows = db.prepare('SELECT role, content FROM ai_chat_log WHERE user_id=? ORDER BY id DESC LIMIT 8').all(memId).reverse();
      const msgs = rows.concat([{ role: 'user', content: String(text).slice(0, 1000) }]);
      while (msgs.length && msgs[0].role !== 'user') msgs.shift();
      const owner = !persona && ACT.allowed(user);
      let pic = '';
      if (!persona) { try { const im = db.prepare('SELECT text, at FROM tg_images WHERE user_id=? AND at > ? ORDER BY id DESC LIMIT 2').all(user.id, Date.now() - 3 * 3600e3).reverse(); if (im.length) pic = '\n\nPICTURES THE PERSON SENT YOU ON TELEGRAM (read by a vision model; newest last):\n' + im.map((x, i) => 'Picture ' + (i + 1) + ' (' + Math.max(1, Math.round((Date.now() - x.at) / 60000)) + ' min ago):\n' + String(x.text).slice(0, 3500)).join('\n\n') + '\nAnswer what they ask about the picture(s) from this content, in the language they use. If the answer is not in it, say so; never invent what the picture shows.'; } catch (e) { pic = ''; } }
      if (owner && isStatusAsk(text)) { const rep = statusText(user); keep(memId, text, rep); return rep; }
      if (owner) { const done = await ACT.direct(user, text, ownerIO(user, msgs.slice(0, -1))); if (done) { keep(memId, text, done); return done; } }
      // Asked to explain a picture: break it down item by item, with a quick web check of where the formulas or ideas come from.
      if (pic && !persona && /\b(explain|break|breakdown|scan|teach|meaning|mean|derive|origin|come from|summar|detail|step|solve|understand|simplif)/i.test(text)) {
        let web = '';
        try {
          if (!limited('web:' + user.id, 8, 10 * 60e3)) {
            const q = String(await askAI([{ role: 'user', content: 'Here is what a picture contains:\n' + pic.slice(0, 2500) + '\n\nGive ONE web search query (at most 10 words) that would find where the formulas or ideas in it come from (the names of the laws or equations). Reply with only the query.' }], 'You reply with only a search query.', { tokens: 200 })).replace(/["\n]/g, ' ').trim();
            if (q) web = await require('./ai_web').find(db, q);
          }
        } catch (e) { web = ''; }
        const sys = 'You are the Studies Hub assistant, chatting on Telegram with a Nigerian student.\n' + require('./ai_training') + pic
          + (web ? '\n\nWEB RESULTS about where these formulas or ideas come from (use them for the origin part, say they come from a web search, never invent details they do not contain):\n' + web : '')
          + '\n\nThe person asked you to explain the picture. Go through it item by item, in the order it is written, and cover everything in it. For each item give: what it means in plain words; what every symbol stands for, with its unit; a very short worked example with real numbers when that helps; and where it comes from (the law, equation or person it is named after, and the idea behind it). Use simple words and short paragraphs, plain text only, no tables. Do the work here yourself: never tell the person to open a dashboard, a menu or the website.';
        const r = await askAI(msgs, sys, { tokens: 3500, hard: true });
        if (r && r.trim()) { keep(memId, text, r); return r; }
      }
      const system = raw ? persona : buildSystem(user, text) + pic + (persona ? '\n\n' + persona : '') + (owner ? '\n' + ACT.instructions() : '');
      let reply = raw ? await askAI(msgs, system) : await askWeb(msgs, system, user);
      if (!reply || !reply.trim()) reply = raw ? await askAI(msgs, system) : await askWeb(msgs, system, user);
      if (owner && reply) reply = ACT.run(user, reply) || reply;
      if (!reply || !reply.trim()) return 'I could not come up with an answer. Please ask again, maybe in different words.';
      keep(memId, text, reply);
      return raw ? reply : require('./mathfmt').plain(reply);
    } catch (e) {
      console.error('AI error (telegram):', e.message);
      return e.limit ? waitText() : 'The assistant could not answer right now. Please try again in a moment.';
    }
  }
  const forget = memId => db.prepare('DELETE FROM ai_chat_log WHERE user_id=?').run(memId);
  return { chatReply, forget };
}

module.exports = { register, provider };
