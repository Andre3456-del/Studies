// The owner's control room: one place to see how every part of Studies Hub is doing (server, connections, members, materials, activity, money).
// On a laptop it opens up and shows more; on a phone it folds into a compact view. Money pages (the old Platform Revenue) live inside it.
// Every number is read from the database or the running server. Nothing is guessed.
const os = require('os'), fs = require('fs'), path = require('path');
const health = require('./health');

// A page that has its own tab in Admin opens here inside the control room (same page, shown in the big area), never by leaving it.
// Each one gets its own address under /admin/health/open/ so the screen knows it is still inside Health.
const OPEN = {
  checks: ['/admin/checks', 'Connections', 'plug'], uploads: ['/admin?tab=pages', 'Uploads and pages', 'upload'], news: ['/admin?tab=news', 'News', 'megaphone'],
  positions: ['/admin?tab=positions', 'Positions and departments', 'medal'], payments: ['/admin?tab=payments', 'Payments and sponsors', 'card'], users: ['/admin?tab=users', 'Users', 'people'],
  levels: ['/admin/levels', 'Levels', 'layers'], prices: ['/admin/prices', 'Prices', 'tag'], bot: ['/admin/bot', 'Study bot', 'bot'], help: ['/admin/help', 'Help inbox', 'help'],
  feedback: ['/chat/feedback', 'Feedback', 'msg'], 'ai-uploads': ['/admin/ai-uploads', 'Assistant uploads', 'ai'], team: ['/admin/team', 'Admin team', 'team'],
  structure: ['/admin/structure', 'Site structure', 'sitemap'], notices: ['/admin/maintenance', 'Site notices', 'bell'], 'uni-admins': ['/lecturer/admin?tab=admins', 'University admins', 'building']
};
const K = key => '/admin/health/open/' + key;
const keyOf = p => Object.keys(OPEN).find(k => OPEN[k][0] === p);
const V = p => keyOf(p) ? K(keyOf(p)) : '/admin/health/view?p=' + encodeURIComponent(p);
const NAV = [
  ['Control room', [['/admin/health', 'Overview', 'pulse'], ['/admin/health/server', 'Server', 'server'], [K('checks'), 'Connections', 'plug']]],
  ['People and content', [['/admin/health/members', 'Members', 'people'], ['/admin/health/content', 'Materials and tests', 'docs'], ['/admin/health/activity', 'Activity', 'bars']]],
  ['Manage', Object.keys(OPEN).filter(k => k !== 'checks').map(k => [K(k), OPEN[k][1], OPEN[k][2]])],
  ['Money', [['/admin/revenue', 'Earnings', 'wallet'], ['/admin/revenue/charts', 'Charts', 'chart'], ['/admin/revenue/report', 'Monthly report', 'docs'], ['/admin/revenue/ai', 'AI usage', 'ai'], ['/admin/revenue/partners', 'Sponsors', 'heart'], ['/admin/revenue/import', 'AdSense import', 'upload'], ['/admin/revenue/payouts', 'Withdrawals', 'send'], ['/admin/revenue/check', 'Checks', 'check']]]
];

const CSS = `<style>
.cr{display:flex;gap:20px;align-items:flex-start}
.crn{display:flex;flex-direction:column;gap:2px;width:210px;flex:none;position:sticky;top:12px}
.crn h6{margin:16px 10px 4px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}
.crn h6:first-child{margin-top:0}
.crn a{padding:8px 12px;border-radius:10px;color:inherit;text-decoration:none;border:1px solid transparent;display:flex;align-items:center;gap:10px;font-size:14.5px}
.crn a .ico{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;opacity:.8}
.crn a.on .ico{opacity:1;color:var(--blue)}
.crg{margin:16px 4px 2px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}
html.embed .crn,html.embed .crc>h1{display:none}html.embed .cr{display:block}
.crn a.on{background:var(--panel);border-color:var(--line);font-weight:600}
.crn a.back{color:var(--mut);margin-top:10px}
.crc{flex:1;min-width:0}
.crc h1{margin:0 0 12px}
.crk{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 14px}
.crk>div{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.crk .l{font-size:12px;color:var(--mut)}.crk .v{font-size:24px;font-weight:700;margin:3px 0}
.crt{font-size:12.5px;font-weight:600}.crt.up{color:#22a06b}.crt.dn{color:#e5484d}.crt.fl{color:var(--mut)}
.crw{display:none}
.crd{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:4px 14px;margin:0 0 12px}
.crd>summary{cursor:pointer;font-weight:600;padding:10px 0;list-style:none}.crd>summary::-webkit-details-marker{display:none}
.crd>summary:after{content:'+';float:right;opacity:.6}.crd[open]>summary:after{content:'\\2212'}
.crd .crin{padding:0 0 12px}
.crs{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;margin:0 0 8px;border:1px solid var(--line);background:var(--panel)}
.crs.ok{border-color:#22a06b66}.crs.warn{border-color:#e0a02466}.crs.bad{border-color:#e5484d88}
.crs a{color:inherit;text-decoration:underline}
.crcols{display:grid;grid-template-columns:1fr;gap:12px}
.crm{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;word-break:break-word}
@media(min-width:900px){.crw{display:revert}.crcols{grid-template-columns:1fr 1fr}.crk{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}}
@media(max-width:899px){.cr{flex-direction:column;gap:10px}.crn{flex-direction:row;overflow-x:auto;width:100%;position:static;gap:6px;padding-bottom:4px}.crn h6{display:none}.crn a{white-space:nowrap;border:1px solid var(--line);border-radius:18px;padding:7px 12px;font-size:14px}.crn a.back{margin:0}}
</style>`;

const SCRIPT = `<script>(function(){if(window.innerWidth<900)[].forEach.call(document.querySelectorAll('details.crd[data-fold]'),function(d){d.open=false});var a=document.querySelector('.crn a.on');if(a&&a.scrollIntoView)try{a.scrollIntoView({block:'nearest',inline:'center'})}catch(e){}})()</script>`;

const mb = b => b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(1) + ' MB';
const naira = k => (Number(k || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function frame(layout, user, cur, title, body, esc) {
  esc = esc || (s => String(s));
  const nav = NAV.map(([g, items]) => `<h6>${g}</h6>` + items.map(([u, t, ic]) => `<a href="${u}"${u === cur ? ' class="on"' : ''}>${require('./icons').svg(ic, 'ico')}<span>${esc(t)}</span></a>`).join('')).join('') + '<a class="back" href="/admin">' + require('./icons').svg('back', 'ico') + '<span>Admin</span></a>';
  return layout(title, `${CSS}<div class="cr"><nav class="crn">${nav}</nav><div class="crc"><h1>${esc(title)}</h1>${body}</div></div>${SCRIPT}`, user);
}

function register(app, ctx) {
  const { db, layout, esc, isCentral } = ctx;
  const owner = (req, res) => { if (!req.user || !isCentral(req.user)) { res.status(403).send('Only the owner can open this.'); return false; } return true; };
  const rows = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch (e) { return []; } };
  const one = (sql, ...a) => { try { const r = db.prepare(sql).get(...a); return r ? Number(Object.values(r)[0]) || 0 : 0; } catch (e) { return 0; } };
  const DAYS = n => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
  const page = (req, cur, title, body) => frame(layout, req.user, cur, title, body, esc);

  const trend = (cur, prev) => {
    if (!prev && !cur) return '<span class="crt fl">no change</span>';
    if (!prev) return '<span class="crt up">&#9650; new</span>';
    const p = Math.round(100 * (cur - prev) / prev);
    return p === 0 ? '<span class="crt fl">no change</span>' : p > 0 ? `<span class="crt up">&#9650; ${p}%</span>` : `<span class="crt dn">&#9660; ${-p}%</span>`;
  };
  const kpi = (l, v, cur, prev, note) => `<div><div class="l">${esc(l)}</div><div class="v">${v}</div>${cur === undefined ? '' : trend(cur, prev)}${note ? `<div class="crw mut" style="font-size:12px;margin-top:2px">${esc(note)}</div>` : ''}</div>`;
  const tbl = (head, body) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>${head.map(h => `<th style="text-align:left;padding:6px;font-size:12px" class="mut">${esc(h)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td style="padding:7px 6px;border-top:1px solid var(--line)">${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="mut" style="padding:8px 6px">Nothing yet.</td></tr>`}</tbody></table></div>`;
  const bars = (labels, vals, fmt) => {
    const W = 600, H = 140, max = Math.max(1, ...vals), bw = W / Math.max(1, vals.length);
    const r = vals.map((v, i) => { const h = Math.max(v ? 2 : 0, (H - 22) * v / max); return `<rect x="${(i * bw + 1).toFixed(1)}" y="${(H - 18 - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#4aa3ff"><title>${esc(labels[i])}: ${esc(fmt ? fmt(v) : v)}</title></rect>`; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:180px" role="img"><line x1="0" y1="${H - 18}" x2="${W}" y2="${H - 18}" stroke="currentColor" opacity=".25"/>${r}<text x="0" y="${H - 3}" font-size="10" fill="currentColor" opacity=".6">${esc(labels[0] || '')}</text><text x="${W}" y="${H - 3}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${esc(labels[labels.length - 1] || '')}</text></svg>`;
  };
  const fold = (title, inner, keep) => `<details class="crd" open${keep ? '' : ' data-fold'}><summary>${esc(title)}</summary><div class="crin">${inner}</div></details>`;
  const lastDays = n => Array.from({ length: n }, (_, i) => DAYS(n - 1 - i));

  // ---------- Overview ----------
  function overview() {
    const d6 = DAYS(6), d13 = DAYS(13), d29 = DAYS(29), d59 = DAYS(59);
    const act = (type, a, b) => one('SELECT COUNT(*) FROM activity_events WHERE type=? AND day>=? AND day<?', type, a, b || '9999');
    const users = one('SELECT COUNT(*) FROM users');
    const new7 = one('SELECT COUNT(*) FROM users WHERE substr(created_at,1,10)>=?', d6), newPrev = one('SELECT COUNT(*) FROM users WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<?', d13, d6);
    const act24 = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND user_id IS NOT NULL', DAYS(0)), act7 = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND user_id IS NOT NULL', d6), actPrev = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND day<? AND user_id IS NOT NULL', d13, d6);
    const opens = act('document_open', d6), opensPrev = act('document_open', d13, d6);
    const ai = act('ai_request', d6), aiPrev = act('ai_request', d13, d6);
    const cbt = one('SELECT COUNT(*) FROM cbt_attempts WHERE substr(created_at,1,10)>=?', d6), cbtPrev = one('SELECT COUNT(*) FROM cbt_attempts WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<?', d13, d6);
    const net = one("SELECT COALESCE(SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE -amount_kobo END),0) FROM revenue_ledger WHERE test=0 AND day>=?", d29), netPrev = one("SELECT COALESCE(SUM(CASE kind WHEN 'revenue' THEN amount_kobo ELSE -amount_kobo END),0) FROM revenue_ledger WHERE test=0 AND day>=? AND day<?", d59, d29);
    const sent = one('SELECT COALESCE(SUM(bytes),0) FROM data_usage_daily WHERE day>=?', d6), sentPrev = one('SELECT COALESCE(SUM(bytes),0) FROM data_usage_daily WHERE day>=? AND day<?', d13, d6);
    // things to look at: each one links to a page that exists
    const todo = [], add = (lvl, text, href) => todo.push({ lvl, text, href: /^\/admin\/health/.test(href) ? href : V(href) });
    const errs = health.errors().filter(e => true), mem = process.memoryUsage().rss;
    try { db.prepare('SELECT 1').get(); } catch (e) { add('bad', 'The database is not answering.', '/admin/health/server'); }
    try { const dir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', 'data'), s = fs.statfsSync(dir); if (s.blocks && s.bavail / s.blocks < 0.1) add('bad', 'Storage is almost full: ' + mb(s.bavail * s.bsize) + ' left.', '/admin/health/server'); } catch (e) { /* unknown */ }
    if (health.lag() > 400) add('warn', 'The server is slow to respond right now (' + health.lag() + ' ms behind).', '/admin/health/server');
    if (errs.length) add(errs.length > 5 ? 'warn' : 'ok', errs.length + ' kind(s) of error logged since the last restart.', '/admin/health/server');
    const q = [['SELECT COUNT(*) FROM feedback WHERE read=0', 'unread feedback message(s)', '/chat/feedback'], ["SELECT COUNT(*) FROM help_threads WHERE status='open' AND unread_staff=1", 'help chat(s) waiting for a reply', '/admin/help'], ["SELECT COUNT(*) FROM news WHERE status LIKE 'pending%'", 'news post(s) waiting for approval', '/admin?tab=news'], ["SELECT COUNT(*) FROM users WHERE position_status='pending'", 'position claim(s) to verify', '/admin?tab=positions'], ["SELECT COUNT(*) FROM users WHERE is_lecturer=1 AND lecturer_status='pending'", 'lecturer account(s) to verify', '/admin?tab=lecturers'], ["SELECT COUNT(*) FROM purchases WHERE status='pending'", 'payment(s) waiting', '/admin?tab=payments']];
    q.forEach(([sql, t, h]) => { const n = one(sql); if (n) add('warn', n + ' ' + t, h); });
    const unv = one('SELECT COUNT(*) FROM users WHERE verified=0'); if (users > 20 && unv / users > 0.3) add('warn', unv + ' of ' + users + ' members have not confirmed their email.', '/admin/checks');
    if (!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.CEREBRAS_API_KEY || process.env.GEMINI_API_KEY)) add('bad', 'The assistant has no AI key.', '/admin/checks');
    // what is going down: activity types that fell by a fifth or more against the week before
    const drop = rows('SELECT type, SUM(CASE WHEN day>=? THEN 1 ELSE 0 END) c, SUM(CASE WHEN day>=? AND day<? THEN 1 ELSE 0 END) p FROM activity_events WHERE day>=? GROUP BY type', d6, d13, d6, d13).filter(r => r.p >= 5 && r.c < r.p * 0.8).sort((a, b) => (b.p - b.c) - (a.p - a.c)).slice(0, 6);
    const bad = todo.some(x => x.lvl === 'bad'), warn = todo.some(x => x.lvl === 'warn');
    const banner = `<div class="crs ${bad ? 'bad' : warn ? 'warn' : 'ok'}"><b>${bad ? 'Something is wrong' : warn ? 'Needs your attention' : 'All is well'}</b></div>`;
    const list = todo.map(x => `<div class="crs ${x.lvl}"><span style="flex:1">${esc(x.text)}</span><a href="${x.href}">Open</a></div>`).join('');
    const daily = lastDays(14), perDay = new Map(rows('SELECT day, COUNT(*) n FROM activity_events WHERE day>=? GROUP BY day', daily[0]).map(r => [r.day, r.n]));
    const kp = `<div class="crk">${kpi('Members', users.toLocaleString(), undefined)}${kpi('New this week', new7, new7, newPrev, 'against the week before')}${kpi('Active today', act24)}${kpi('Active this week', act7, act7, actPrev, 'people who did something')}${kpi('Materials opened', opens.toLocaleString(), opens, opensPrev, 'this week')}${kpi('Assistant questions', ai.toLocaleString(), ai, aiPrev, 'this week')}${kpi('CBT attempts', cbt, cbt, cbtPrev, 'this week')}${kpi('Data sent', mb(sent), sent, sentPrev, 'this week')}${kpi('Net earnings', '₦' + naira(net), net, netPrev, 'last 30 days, against the 30 before')}${kpi('Server memory', mb(mem))}</div>`;
    return banner + kp + (list ? fold('Needs attention', list, true) : '') +
      (drop.length ? fold('Going down', tbl(['What', 'This week', 'Last week', 'Change'], drop.map(r => [esc(r.type.replace(/_/g, ' ')), r.c, r.p, trend(r.c, r.p)]))) : '') +
      `<div class="crcols">${fold('Activity, last 14 days', bars(daily, daily.map(d => perDay.get(d) || 0)))}${fold('Where to look', '<p style="display:grid;gap:8px;margin:0"><a class="btn ghost" href="/admin/health/server">Server and errors</a><a class="btn ghost" href="/admin/health/members">Members</a><a class="btn ghost" href="/admin/health/content">Materials and tests</a><a class="btn ghost" href="/admin/revenue">Earnings</a></p>', false)}</div>`;
  }

  // ---------- Server ----------
  const logCache = { at: 0, text: null, err: '' };
  async function railwayLogs() {
    const tok = process.env.RAILWAY_API_TOKEN, dep = process.env.RAILWAY_DEPLOYMENT_ID;
    if (!tok) return { none: true };
    if (!dep) return { err: 'Railway did not give this server its deployment number.' };
    if (Date.now() - logCache.at < 60000 && (logCache.text || logCache.err)) return logCache.text ? { lines: logCache.text } : { err: logCache.err };
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
      const r = await fetch('https://backboard.railway.com/graphql/v2', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ query: 'query($id:String!,$n:Int){deploymentLogs(deploymentId:$id,limit:$n){message severity timestamp}}', variables: { id: dep, n: 400 } }) });
      clearTimeout(t);
      const j = await r.json().catch(() => ({}));
      if (j.errors || !j.data) { logCache.at = Date.now(); logCache.text = null; logCache.err = String((j.errors && j.errors[0] && j.errors[0].message) || 'Railway sent no logs (status ' + r.status + ').').slice(0, 200); return { err: logCache.err }; }
      const all = (j.data.deploymentLogs || []).filter(l => /error|warn|fatal|crash|exception|unhandled/i.test((l.severity || '') + ' ' + (l.message || ''))).slice(-40).reverse();
      logCache.at = Date.now(); logCache.err = ''; logCache.text = all; return { lines: all };
    } catch (e) { return { err: 'Could not reach Railway: ' + String(e.message || e).slice(0, 120) }; }
  }
  async function server() {
    const m = process.memoryUsage(), up = process.uptime(), e = process.env;
    const upT = up < 3600 ? Math.round(up / 60) + ' minutes' : up < 172800 ? Math.round(up / 3600) + ' hours' : Math.round(up / 86400) + ' days';
    const dir = e.DATA_DIR || e.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', 'data');
    let disk = '', dbSize = '', dbOk = true;
    try { const s = fs.statfsSync(dir); disk = mb(s.bavail * s.bsize) + ' left of ' + mb(s.blocks * s.bsize); } catch (x) { disk = 'not available'; }
    try { dbSize = mb(fs.statSync(path.join(dir, 'site.db')).size); } catch (x) { dbSize = 'not available'; }
    try { db.prepare('SELECT 1').get(); } catch (x) { dbOk = false; }
    const load = os.loadavg().map(x => x.toFixed(2)).join(' / ');
    const kv = a => tbl(['', ''], a.filter(x => x[1] !== '' && x[1] != null).map(([k, v]) => [esc(k), esc(String(v))]));
    const tiles = `<div class="crk">${kpi('Server up for', upT)}${kpi('Memory', mb(m.rss))}${kpi('Database', dbSize)}${kpi('Behind by', health.lag() + ' ms')}</div>`;
    const railway = [['Environment', e.RAILWAY_ENVIRONMENT_NAME], ['Service', e.RAILWAY_SERVICE_NAME], ['Region', e.RAILWAY_REPLICA_REGION], ['Deployment', e.RAILWAY_DEPLOYMENT_ID && e.RAILWAY_DEPLOYMENT_ID.slice(0, 8)], ['Version (commit)', e.RAILWAY_GIT_COMMIT_SHA && e.RAILWAY_GIT_COMMIT_SHA.slice(0, 7)], ['Message', e.RAILWAY_GIT_COMMIT_MESSAGE && e.RAILWAY_GIT_COMMIT_MESSAGE.slice(0, 90)], ['Address', e.RAILWAY_PUBLIC_DOMAIN]];
    const sys = [['Database answers', dbOk ? 'Yes' : 'NO'], ['Storage', disk], ['Memory in use', mb(m.rss)], ['Heap used', mb(m.heapUsed) + ' of ' + mb(m.heapTotal)], ['Processor load (1, 5, 15 min)', load], ['Processors', os.cpus().length], ['Node version', process.version]];
    const errs = health.errors();
    const errHtml = errs.length ? tbl(['When', 'Times', 'Error'], errs.slice(0, 25).map(x => [esc(x.at), x.n, `<span class="crm">${esc(x.t)}</span>`])) : '<p class="mut">No errors logged since the last restart.</p>';
    const rl = await railwayLogs();
    const rlHtml = rl.none ? '<p class="mut">Add RAILWAY_API_TOKEN in Railway to see its own error logs here.</p>' : rl.err ? `<p class="err">${esc(rl.err)}</p>` : rl.lines.length ? tbl(['Time', 'Level', 'Message'], rl.lines.map(l => [esc(String(l.timestamp || '').slice(0, 19).replace('T', ' ')), esc(l.severity || ''), `<span class="crm">${esc(String(l.message || '').slice(0, 300))}</span>`])) : '<p class="mut">Railway shows no recent errors or warnings.</p>';
    const tables = rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(r => [r.name, one('SELECT COUNT(*) FROM "' + String(r.name).replace(/"/g, '') + '"')]).sort((a, b) => b[1] - a[1]).slice(0, 14);
    const reqs = rows('SELECT category, SUM(reqs) r, SUM(bytes) b FROM data_usage_daily WHERE day>=? GROUP BY category ORDER BY r DESC', DAYS(6));
    return tiles + fold('Errors the server logged (since restart)', errHtml) + fold('Railway error log', rlHtml) +
      `<div class="crcols">${fold('Server', kv(sys))}${fold('Railway', railway.some(x => x[1]) ? kv(railway) : '<p class="mut">This server is not running on Railway right now.</p>')}</div>` +
      `<div class="crcols">${fold('Requests this week', tbl(['Type', 'Requests', 'Data'], reqs.map(r => [esc(r.category), Number(r.r).toLocaleString(), mb(r.b)])))}${fold('Biggest tables', tbl(['Table', 'Rows'], tables.map(t => [esc(t[0]), t[1].toLocaleString()])))}</div>`;
  }

  // ---------- Members ----------
  function members() {
    const d6 = DAYS(6), total = one('SELECT COUNT(*) FROM users'), ver = one('SELECT COUNT(*) FROM users WHERE verified=1'), lec = one('SELECT COUNT(*) FROM users WHERE is_lecturer=1'), adm = one("SELECT COUNT(*) FROM users WHERE role='admin'");
    const a1 = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND user_id IS NOT NULL', DAYS(0)), a7 = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND user_id IS NOT NULL', d6), a30 = one('SELECT COUNT(DISTINCT user_id) FROM activity_events WHERE day>=? AND user_id IS NOT NULL', DAYS(29));
    const new7 = one('SELECT COUNT(*) FROM users WHERE substr(created_at,1,10)>=?', d6), prev = one('SELECT COUNT(*) FROM users WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<?', DAYS(13), d6);
    const days = lastDays(30), per = new Map(rows('SELECT substr(created_at,1,10) d, COUNT(*) n FROM users WHERE substr(created_at,1,10)>=? GROUP BY d', days[0]).map(r => [r.d, r.n]));
    const dept = rows("SELECT COALESCE(NULLIF(department,''),'Not set') k, COUNT(*) n FROM users GROUP BY k ORDER BY n DESC LIMIT 10");
    const lvl = rows("SELECT COALESCE(NULLIF(level,''),'Not set') k, COUNT(*) n FROM users GROUP BY k ORDER BY n DESC LIMIT 8");
    const uni = rows("SELECT COALESCE(NULLIF(university,''),'Not set') k, COUNT(*) n FROM users GROUP BY k ORDER BY n DESC LIMIT 8");
    const share = x => total ? Math.round(100 * x / total) + '%' : '';
    return `<div class="crk">${kpi('Members', total.toLocaleString())}${kpi('Joined this week', new7, new7, prev, 'against the week before')}${kpi('Confirmed email', ver.toLocaleString(), undefined, undefined, share(ver) + ' of everyone')}${kpi('Lecturers', lec)}${kpi('Admins', adm)}${kpi('Active today', a1)}${kpi('Active 7 days', a7)}${kpi('Active 30 days', a30)}</div>` +
      fold('Joined each day, last 30 days', bars(days, days.map(d => per.get(d) || 0))) +
      `<div class="crcols">${fold('By department', tbl(['Department', 'Members'], dept.map(r => [esc(r.k), r.n + ' <span class="mut">' + share(r.n) + '</span>'])))}${fold('By level', tbl(['Level', 'Members'], lvl.map(r => [esc(r.k), r.n])))}</div>` +
      fold('By university', tbl(['University', 'Members'], uni.map(r => [esc(r.k), r.n])), false);
  }

  // ---------- Materials and tests ----------
  function content() {
    const d6 = DAYS(6), kinds = rows("SELECT kind, COUNT(*) n FROM pages GROUP BY kind ORDER BY n DESC");
    const top = rows("SELECT a.resource slug, COUNT(*) n, p.title FROM activity_events a LEFT JOIN pages p ON p.slug=a.resource WHERE a.type='document_open' AND a.day>=? GROUP BY a.resource ORDER BY n DESC LIMIT 10", DAYS(29));
    const dl = rows("SELECT a.resource slug, COUNT(*) n, p.title FROM activity_events a LEFT JOIN pages p ON p.slug=a.resource WHERE a.type='document_download' AND a.day>=? GROUP BY a.resource ORDER BY n DESC LIMIT 10", DAYS(29));
    const tests = one("SELECT COUNT(*) FROM pages WHERE kind='cbt'"), att = one('SELECT COUNT(*) FROM cbt_attempts'), att7 = one('SELECT COUNT(*) FROM cbt_attempts WHERE substr(created_at,1,10)>=?', d6), attPrev = one('SELECT COUNT(*) FROM cbt_attempts WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<?', DAYS(13), d6);
    const avg = rows('SELECT AVG(100.0*score/total) a FROM cbt_attempts WHERE total>0 AND score IS NOT NULL')[0];
    const busy = rows("SELECT p.title, COUNT(*) n, ROUND(AVG(100.0*a.score/NULLIF(a.total,0))) s FROM cbt_attempts a JOIN pages p ON p.id=a.page_id WHERE substr(a.created_at,1,10)>=? GROUP BY a.page_id ORDER BY n DESC LIMIT 10", DAYS(29));
    const added = rows("SELECT substr(created_at,1,10) d, COUNT(*) n FROM pages WHERE substr(created_at,1,10)>=? GROUP BY d", DAYS(29));
    const days = lastDays(30), per = new Map(added.map(r => [r.d, r.n]));
    const link = r => `<a href="${V('/p/' + r.slug)}">${esc(r.title || r.slug)}</a>`;
    return `<div class="crk">${kpi('Materials and pages', one('SELECT COUNT(*) FROM pages').toLocaleString())}${kpi('CBT tests', tests)}${kpi('CBT attempts', att.toLocaleString())}${kpi('Attempts this week', att7, att7, attPrev, 'against the week before')}${kpi('Average score', avg && avg.a != null ? Math.round(avg.a) + '%' : '-')}</div>` +
      `<div class="crcols">${fold('Most opened, last 30 days', tbl(['Material', 'Opens'], top.map(r => [link(r), r.n])))}${fold('Most downloaded, last 30 days', tbl(['Material', 'Downloads'], dl.map(r => [link(r), r.n])))}</div>` +
      `<div class="crcols">${fold('CBT sat in the last 30 days', tbl(['Test', 'Attempts', 'Average'], busy.map(r => [esc(r.title), r.n, r.s == null ? '-' : r.s + '%'])))}${fold('By type', tbl(['Type', 'Count'], kinds.map(r => [esc(r.kind || 'other'), r.n])))}</div>` +
      fold('Added each day, last 30 days', bars(days, days.map(d => per.get(d) || 0)), false);
  }

  // ---------- Activity ----------
  function activity() {
    const d6 = DAYS(6), d13 = DAYS(13);
    const types = rows('SELECT type, SUM(CASE WHEN day>=? THEN 1 ELSE 0 END) c, SUM(CASE WHEN day>=? AND day<? THEN 1 ELSE 0 END) p FROM activity_events WHERE day>=? GROUP BY type ORDER BY c DESC', d6, d13, d6, d13);
    const days = lastDays(14), per = new Map(rows('SELECT day, COUNT(*) n FROM activity_events WHERE day>=? GROUP BY day', days[0]).map(r => [r.day, r.n]));
    const data = new Map(rows('SELECT day, SUM(bytes) b FROM data_usage_daily WHERE day>=? GROUP BY day', days[0]).map(r => [r.day, r.b]));
    const hrs = new Map(rows('SELECT CAST(((ts/1000+3600)%86400)/3600 AS INT) h, COUNT(*) n FROM activity_events WHERE day>=? GROUP BY h', d6).map(r => [r.h, r.n]));
    const hours = Array.from({ length: 24 }, (_, i) => i);
    const cat = rows('SELECT category, SUM(reqs) r, SUM(bytes) b FROM data_usage_daily WHERE day>=? GROUP BY category ORDER BY b DESC', d6);
    const ai = new Map(rows("SELECT day, COUNT(*) n FROM activity_events WHERE type='ai_request' AND day>=? GROUP BY day", days[0]).map(r => [r.day, r.n]));
    return fold('What people did this week', tbl(['Activity', 'This week', 'Last week', 'Change'], types.map(r => [esc(r.type.replace(/_/g, ' ')), r.c, r.p, trend(r.c, r.p)]))) +
      `<div class="crcols">${fold('Activity per day', bars(days, days.map(d => per.get(d) || 0)))}${fold('Data sent per day', bars(days, days.map(d => data.get(d) || 0), mb))}</div>` +
      `<div class="crcols">${fold('Busiest hours (Nigeria time), this week', bars(hours.map(h => h + ':00'), hours.map(h => hrs.get(h) || 0)))}${fold('Assistant questions per day', bars(days, days.map(d => ai.get(d) || 0)))}</div>` +
      fold('Data sent by type, this week', tbl(['Type', 'Requests', 'Data'], cat.map(r => [esc(r.category), Number(r.r).toLocaleString(), mb(r.b)])), false);
  }

  // Shows any admin page inside the control room: the page itself, with the side menu staying where it is.
  const OK = /^\/(admin|lecturer|uni|chat\/feedback|p\/[^/?#]+|news)([/?#]|$)/;
  const shell = (req, res, p) => {
    const key = keyOf(p), cur = V(p), title = key ? OPEN[key][1] : 'Page';
    const src = p + (p.indexOf('?') >= 0 ? '&' : '?') + 'embed=1';
    const body = `<iframe id="crf" src="${esc(src)}" title="${esc(title)}" style="width:100%;border:0;min-height:70vh;background:transparent;display:block"></iframe><script>(function(){var f=document.getElementById('crf');function fit(){try{var d=f.contentDocument;if(!d||!d.documentElement)return;var h=Math.max(d.documentElement.scrollHeight,d.body?d.body.scrollHeight:0);if(h>0)f.style.height=Math.max(h,Math.round(window.innerHeight*0.7))+'px'}catch(e){}}f.addEventListener('load',function(){fit();setInterval(fit,400)})})()</script>`;
    res.send(frame(layout, req.user, cur, title, body, esc));
  };
  app.get('/admin/health/open/:key', (req, res) => {
    if (!owner(req, res)) return;
    const t = OPEN[req.params.key];
    if (!t) return res.redirect('/admin/health');
    shell(req, res, t[0]);
  });
  app.get('/admin/health/view', (req, res) => {
    if (!owner(req, res)) return;
    const p = String(req.query.p || '');
    if (!p.startsWith('/') || p.startsWith('//') || p.indexOf('\\') >= 0 || /^\/admin\/health/.test(p) || !OK.test(p)) return res.redirect('/admin/health');
    shell(req, res, p);
  });
  // The side list when the control room is open on a laptop (same style as the Settings list).
  app.get('/admin/health/menu', (req, res) => {
    if (!owner(req, res)) return;
    const row = ([u, t, ic]) => `<a class="srow" href="${u}"><span class="aic">${require('./icons').svg(ic, 'ico')}</span><div><b>${esc(t)}</b></div><i>&rsaquo;</i></a>`;
    res.send(layout('Health', `<style>.crg{margin:16px 4px 2px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}</style><h1>Health</h1>` + NAV.map(([g, items]) => `<div class="crg">${esc(g)}</div><div class="srows">${items.map(row).join('')}</div>`).join(''), req.user));
  });
  const wrap = (cur, title, fn) => async (req, res) => { if (!owner(req, res)) return; try { res.send(page(req, cur, title, await fn())); } catch (e) { console.error('Control room error:', e.message); res.status(500).send(page(req, cur, title, '<p class="err">This part could not be loaded. ' + esc(e.message) + '</p>')); } };
  app.get('/admin/health', wrap('/admin/health', 'Overview', overview));
  app.get('/admin/health/server', wrap('/admin/health/server', 'Server', server));
  app.get('/admin/health/members', wrap('/admin/health/members', 'Members', members));
  app.get('/admin/health/content', wrap('/admin/health/content', 'Materials and tests', content));
  app.get('/admin/health/activity', wrap('/admin/health/activity', 'Activity', activity));
}

module.exports = { register, frame, NAV, V };
