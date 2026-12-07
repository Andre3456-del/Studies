// The assistant's library: the text of every material, kept on the server so it can explain, summarise and make practice questions from what is really on the site.
// Pages written as text are read by the server itself. PDFs are read in the admin's browser (it already has the PDF reader) and the text is sent back.
const crypto = require('crypto');
const sig = s => crypto.createHash('sha1').update(String(s)).digest('hex');
const MAX_CHARS = 100000000; // no practical limit: every page of every material is kept
const STOP = new Set('the and for with that this what are was were you your from have has about into how can does did not but all any who why when where which them they their there then than also its our out use using give please tell explain make some more most very much many'.split(' '));
const words = q => [...new Set(String(q || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [])].filter(w => !STOP.has(w)).slice(0, 12);

let fts = false;
function init(db) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_knowledge(page_id INTEGER PRIMARY KEY, title TEXT, kind TEXT, text TEXT, sig TEXT, chars INTEGER, source TEXT, updated_at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS ai_kn_skip(page_id INTEGER PRIMARY KEY, server INTEGER DEFAULT 0, browser INTEGER DEFAULT 0, at INTEGER)');
  try { db.exec('ALTER TABLE ai_kn_skip ADD COLUMN reason TEXT'); } catch (e) { /* already there */ }
  try { db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS ai_kn_fts USING fts5(title, text, pid UNINDEXED)'); fts = true; } catch (e) { fts = false; }
}

function noteWhy(db, id, reason, col) {
  try { db.prepare('INSERT INTO ai_kn_skip(page_id,' + (col || 'server') + ',reason,at) VALUES(?,' + (col ? 1 : 0) + ',?,?) ON CONFLICT(page_id) DO UPDATE SET ' + (col ? col + '=1,' : '') + 'reason=excluded.reason').run(id, reason, Date.now()); } catch (e) { /* only a note */ }
}
function store(db, page, text, source, signature) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);
  if (t.length < 40) return false;
  db.prepare('INSERT INTO ai_knowledge(page_id,title,kind,text,sig,chars,source,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(page_id) DO UPDATE SET title=excluded.title,kind=excluded.kind,text=excluded.text,sig=excluded.sig,chars=excluded.chars,source=excluded.source,updated_at=excluded.updated_at')
    .run(page.id, page.title, page.kind || 'html', t, signature || sig(t), t.length, source, Date.now());
  if (fts) { try { db.prepare('DELETE FROM ai_kn_fts WHERE pid=?').run(page.id); db.prepare('INSERT INTO ai_kn_fts(title,text,pid) VALUES(?,?,?)').run(page.title || '', t, page.id); } catch (e) { /* the plain search still works */ } }
  try { db.prepare('DELETE FROM ai_kn_skip WHERE page_id=?').run(page.id); } catch (e) { /* none */ }
  return true;
}

// Reads every page that is written as text (not a PDF or video) and keeps it. Pages that have not changed are skipped.
// It works one page at a time with a pause between pages, so the site is never held up while it reads.
let reading = false;
// Progress of the current reading round, shown on the Assistant library page. Pressing "Read all" makes the round run at full speed for a while.
const prog = { running: false, total: 0, done: 0, read: 0, current: '', startedAt: 0, finishedAt: 0 };
let fastUntil = 0;
const pause = ms => new Promise(ok => (Date.now() < fastUntil ? setImmediate(ok) : setTimeout(ok, ms)));
async function runAll(db, htmlToText) {
  if (prog.running) return;
  const c = sql => { try { return db.prepare(sql).get().c; } catch (e) { return 0; } };
  Object.assign(prog, { running: true, done: 0, read: 0, current: '', startedAt: Date.now(), finishedAt: 0,
    total: c("SELECT COUNT(*) c FROM pages WHERE (kind IN ('html','cbt','text') OR kind IS NULL) AND length(html) < 3000000") + c("SELECT COUNT(*) c FROM pages WHERE kind IN ('pdf','doc','image') AND file_data IS NOT NULL AND id NOT IN (SELECT page_id FROM ai_knowledge) AND id NOT IN (SELECT page_id FROM ai_kn_skip WHERE server=1)") });
  try { await indexText(db, htmlToText); await indexPdfs(db); } catch (e) { /* logged inside */ }
  prog.running = false; prog.finishedAt = Date.now(); prog.current = '';
}
function lite(html) { return String(html || '').slice(0, 1500000).replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]+/gi, ' '); }
async function indexText(db, htmlToText) {
  if (reading) return 0;
  reading = true;
  let n = 0;
  try {
    const have = new Map(db.prepare('SELECT page_id, sig FROM ai_knowledge').all().map(r => [r.page_id, r.sig]));
    const rows = db.prepare("SELECT id, title, kind FROM pages WHERE (kind IN ('html','cbt','text') OR kind IS NULL) AND length(html) < 3000000 ORDER BY id DESC").all();
    for (const r of rows) {
      await pause(60); prog.current = r.title || ''; prog.done++;
      const p = db.prepare('SELECT html FROM pages WHERE id=?').get(r.id), s = sig(String(p.html || '').length + ':' + String(p.html || '').slice(0, 2000) + String(p.html || '').slice(-2000));
      if (have.get(r.id) === s) continue;
      if (store(db, r, htmlToText(lite(p.html)), 'site', s)) { n++; prog.read++; }
      else noteWhy(db, r.id, 'The page has almost no text on it (nothing written, or only pictures), so there is nothing to learn from.');
    }
  } catch (e) { console.error('Assistant library (text pages) failed:', e.message); }
  reading = false;
  return n;
}

// Reads one uploaded file (PDF, scan, photo of notes, Word, PowerPoint, text) and returns its text.
// Real text is taken straight from the file; scans, pictures and handwriting are read by a vision AI model (see ai_vision.js).
// Returns { text, how } on success, otherwise { why, ... }: needAI = only a vision model could still read it, nokey = it would need the key, hard = no way to read this type, transient = try again later.
const NOKEY = 'This looks like a scan or a picture, so it needs the AI reader. Add GEMINI_API_KEY in Railway (a free key from Google AI Studio) and press Read now.';
async function readFileText(db, r, say, opts) {
  opts = opts || {};
  const V = require('./ai_vision');
  const row = db.prepare('SELECT file_data, file_mime, file_name FROM pages WHERE id=?').get(r.id);
  const d = row && row.file_data;
  if (!d) return { why: 'No file is stored for this material.', hard: true };
  if (d.length > 200 * 1024 * 1024) return { why: 'The file is larger than 200 MB, which is too big to read.', hard: true };
  const buf = Buffer.from(d), name = String(row.file_name || '').toLowerCase(), mime = String(row.file_mime || '').toLowerCase();
  const isPdf = r.kind === 'pdf' || /pdf/.test(mime) || name.endsWith('.pdf');
  let text = '', pdfWhy = '';
  if (isPdf) { try { text = require('./pdf_text').readPdf(buf) || ''; } catch (e) { text = ''; } if (!text) { try { pdfWhy = require('./pdf_text').why(buf); } catch (e) { pdfWhy = ''; } } }
  else if (/\.(docx|pptx|xlsx)$/.test(name)) text = V.zipText(buf, name);
  else if (/\.(txt|md|csv)$/.test(name) || mime.indexOf('text/') === 0) text = buf.toString('utf8');
  if (text && text.replace(/\s/g, '').length >= 40) return { text, how: 'file' };
  const vmime = isPdf ? 'application/pdf' : /^image\/(png|jpe?g|webp|heic|heif)$/.test(mime) ? mime.replace('image/jpg', 'image/jpeg') : /\.png$/.test(name) ? 'image/png' : /\.jpe?g$/.test(name) ? 'image/jpeg' : /\.webp$/.test(name) ? 'image/webp' : '';
  if (!vmime) return { why: /\.(docx|pptx|xlsx)$/.test(name) ? 'The Word, PowerPoint or Excel file has no writing in it that I could find.' : 'This file type (' + (name.split('.').pop() || r.kind) + ') cannot be read yet. Save it as a PDF, a DOCX or a picture and upload it again.', hard: true };
  if (opts.noAI) return { why: pdfWhy || 'No readable text was found, so it needs the AI reader.', needAI: true };
  if (!V.available()) return { why: NOKEY, nokey: true };
  try {
    const t = await V.transcribe(buf, vmime, { say });
    return t && t.replace(/\s/g, '').length >= 40 ? { text: t, how: 'ai' } : { why: 'The AI reader looked at it but found almost no writing, so there is nothing to learn from.' };
  } catch (e) { return { why: 'The AI reader could not finish: ' + String(e.message || e).slice(0, 200), transient: !!e.transient }; }
}

// Background reading of one material with the AI reader, so the Read now / Scan buttons return at once and the page can watch.
const aiJobs = new Map(), aiFail = new Map();
function startJob(db, p) {
  const old = aiJobs.get(p.id);
  if (old && old.running) return old;
  const job = { id: p.id, running: true, msg: 'Starting...', ok: false, why: '', at: Date.now() };
  aiJobs.set(p.id, job);
  (async () => {
    try {
      const r = await readFileText(db, p, m => { job.msg = m; });
      if (r.text && store(db, p, r.text, r.how === 'ai' ? 'ai' : 'pdf')) { job.ok = true; job.msg = 'Read.'; }
      else { job.why = r.why || 'Nothing could be read.'; job.msg = job.why; noteWhy(db, p.id, job.why, r.nokey || r.transient ? undefined : 'server'); }
    } catch (e) { job.why = 'Stopped: ' + e.message; job.msg = job.why; }
    job.running = false;
    setTimeout(() => { if (aiJobs.get(p.id) === job) aiJobs.delete(p.id); }, 3600e3).unref();
  })();
  return job;
}

// Makes sure a material has been read, reading it now if needed (waits up to waitMs). Returns 'ok', 'busy' (still reading) or 'no:<reason>'.
async function ensureRead(db, p, waitMs) {
  if (db.prepare('SELECT 1 FROM ai_knowledge WHERE page_id=?').get(p.id)) return 'ok';
  if (['pdf', 'doc', 'image'].indexOf(p.kind) < 0) return 'no:This page has no file to read.';
  const job = startJob(db, p), end = Date.now() + (waitMs || 0);
  while (job.running && Date.now() < end) await new Promise(r => setTimeout(r, 1500));
  return job.running ? 'busy' : job.ok ? 'ok' : 'no:' + job.why;
}

// Reads every PDF, scan, photo and Word file that has not been read. Real text is taken directly; the rest goes to the AI reader, one file at a time with pauses.
let readingPdf = false;
async function indexPdfs(db) {
  if (readingPdf) return 0;
  readingPdf = true;
  let n = 0;
  try {
    const V = require('./ai_vision');
    const why = new Map(db.prepare('SELECT page_id, reason FROM ai_kn_skip').all().map(r => [r.page_id, r.reason || '']));
    const rows = db.prepare("SELECT id, title, kind FROM pages WHERE kind IN ('pdf','doc','image') AND file_data IS NOT NULL AND id NOT IN (SELECT page_id FROM ai_knowledge) AND id NOT IN (SELECT page_id FROM ai_kn_skip WHERE server=1) ORDER BY id DESC").all();
    for (const r of rows) {
      if ((aiJobs.get(r.id) || {}).running || (aiFail.get(r.id) || 0) > Date.now() - 3600e3) continue;
      if (!V.available() && why.get(r.id) === NOKEY) continue; // already told why; nothing new can happen until the key is added
      await pause(250); prog.current = r.title || ''; prog.done++;
      const res = await readFileText(db, r, m => { prog.current = (r.title || '') + ' - ' + m; });
      if (res.text && store(db, r, res.text, res.how === 'ai' ? 'ai' : 'pdf')) { n++; prog.read++; }
      else { if (res.transient) aiFail.set(r.id, Date.now()); noteWhy(db, r.id, res.why || 'The server could not read it.', res.nokey || res.transient ? undefined : 'server'); }
    }
  } catch (e) { console.error('Assistant library (files) failed:', e.message); }
  readingPdf = false;
  return n;
}

// Best matching pieces of text for a question: [{ id, title, text }]
function search(db, question, limit = 6) {
  const w = words(question);
  if (!w.length) return [];
  let hits = [];
  if (fts) {
    try { hits = db.prepare('SELECT pid AS id, title, text FROM ai_kn_fts WHERE ai_kn_fts MATCH ? ORDER BY bm25(ai_kn_fts, 4.0, 1.0) LIMIT ?').all(w.map(x => '"' + x + '"').join(' OR '), limit); } catch (e) { hits = []; }
  }
  if (!hits.length) {
    const like = w.slice(0, 6).map(() => '(lower(title) LIKE ? OR lower(text) LIKE ?)').join(' OR ');
    const args = w.slice(0, 6).flatMap(x => ['%' + x + '%', '%' + x + '%']);
    try { hits = db.prepare('SELECT page_id AS id, title, text FROM ai_knowledge WHERE ' + like + ' LIMIT ?').all(...args, limit * 3); } catch (e) { hits = []; }
  }
  return hits;
}

// Picks the few passages inside a document that talk about the question.
function passages(text, question, size = 700, count = 2) {
  const w = words(question), out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  if (out.length <= count) return out;
  const score = s => { const l = s.toLowerCase(); return w.reduce((a, x) => a + (l.includes(x) ? 1 : 0), 0); };
  return out.map((s, i) => ({ s, i, sc: score(s) })).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, count).sort((a, b) => a.i - b.i).map(x => x.s);
}

function register(app, ctx) {
  const { db, esc, layout, htmlToText } = ctx;
  init(db);
  const run = () => { try { runAll(db, htmlToText).catch(() => {}); } catch (e) { /* logged inside */ } };
  setTimeout(run, 180000); // a few minutes after the site starts, never during start-up
  const t = setInterval(run, 10 * 60e3); if (t.unref) t.unref();
  const admin = (req, res) => { if (!req.user || req.user.role !== 'admin') { res.status(403).json({ error: 'Admins only.' }); return false; } return true; };
  const stats = () => ({
    pages: db.prepare('SELECT COUNT(*) c FROM pages').get().c,
    known: db.prepare('SELECT COUNT(*) c FROM ai_knowledge').get().c,
    chars: db.prepare('SELECT COALESCE(SUM(chars),0) c FROM ai_knowledge').get().c
  });
  // PDFs that the assistant has not read yet
  app.get('/api/ai/knowledge/todo', (req, res) => {
    if (!admin(req, res)) return;
    const have = new Set(db.prepare('SELECT page_id FROM ai_knowledge').all().map(r => r.page_id));
    const done = new Set(db.prepare('SELECT page_id FROM ai_kn_skip WHERE browser=1').all().map(r => r.page_id));
    const list = db.prepare("SELECT id, slug, title FROM pages WHERE kind='pdf' AND file_data IS NOT NULL ORDER BY id DESC").all().filter(p => !have.has(p.id) && !done.has(p.id));
    res.json({ todo: list, ...stats() });
  });
  // A whole PDF's text is large, so this route has its own roomy reader (the site-wide one stops at 20 KB). Only admins reach it.
  app.post('/api/ai/knowledge/:id(\\d+)', (req, res, next) => admin(req, res) && require('express').json({ limit: '200mb' })(req, res, next), (req, res) => {
    if (!admin(req, res)) return;
    const p = db.prepare('SELECT id, title, kind FROM pages WHERE id=?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'No such page.' });
    const ok = store(db, p, String(req.body && req.body.text || ''), 'pdf');
    if (!ok) { const old = (db.prepare('SELECT reason FROM ai_kn_skip WHERE page_id=?').get(p.id) || {}).reason || ''; noteWhy(db, p.id, (old ? old + ' ' : '') + 'Your browser found no readable text in it either.', 'browser'); }
    res.json({ ok, ...stats() });
  });
  // Read one material right now (the "Read now" button). A PDF the server cannot read is answered with ok:false so the browser can try.
  app.post('/api/ai/knowledge/:id(\\d+)/read-now', async (req, res) => {
    if (!admin(req, res)) return;
    const p = db.prepare('SELECT id, title, kind FROM pages WHERE id=?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'No such page.' });
    let ok = false;
    try {
      if (['pdf', 'doc', 'image'].indexOf(p.kind) > -1) {
        const r = await readFileText(db, p, null, { noAI: true });
        if (r.text && store(db, p, r.text, 'pdf')) ok = true;
        else if (r.needAI && require('./ai_vision').available()) { startJob(db, p); return res.json({ ok: false, queued: true, ...stats() }); }
        else noteWhy(db, p.id, (r.why || 'The server could not read it.') + (r.needAI ? ' ' + NOKEY : ''), r.hard || r.needAI ? 'server' : undefined);
      }
      else { const h = db.prepare('SELECT html FROM pages WHERE id=?').get(p.id).html; ok = store(db, p, htmlToText(lite(h)), 'site'); if (!ok) noteWhy(db, p.id, 'The page has almost no text on it (nothing written, or only pictures), so there is nothing to learn from.'); }
    } catch (e) { ok = false; }
    res.json({ ok, ...stats() });
  });
  // "Scan and gain knowledge": the AI reader works on the server in the background. nokey tells the page to fall back to the browser reader.
  app.post('/api/ai/knowledge/:id(\\d+)/scan-ai', (req, res) => {
    if (!admin(req, res)) return;
    const p = db.prepare('SELECT id, title, kind FROM pages WHERE id=?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'No such page.' });
    if (!require('./ai_vision').available()) return res.json({ ok: false, nokey: true, ...stats() });
    aiFail.delete(p.id);
    startJob(db, p);
    res.json({ ok: false, queued: true, ...stats() });
  });
  app.get('/api/ai/knowledge/ai-jobs', (req, res) => {
    if (!admin(req, res)) return;
    res.json({ jobs: [...aiJobs.values()].map(j => ({ id: j.id, running: j.running, msg: j.msg, ok: j.ok })), ...stats() });
  });
  // "Read all my PDFs now": the server does the work by itself, at full speed, even if the page is closed. The page just watches the progress.
  app.post('/api/ai/knowledge/run-all', (req, res) => {
    if (!admin(req, res)) return;
    fastUntil = Date.now() + 30 * 60e3;
    run();
    res.json({ started: true, prog, ...stats() });
  });
  app.get('/api/ai/knowledge/progress', (req, res) => {
    if (!admin(req, res)) return;
    res.json({ prog, ...stats() });
  });
  app.post('/api/ai/knowledge/run-text', (req, res) => {
    if (!admin(req, res)) return;
    run();
    res.json({ started: true, ...stats() });
  });
  app.get('/admin/ai/knowledge', (req, res) => {
    if (!req.user || req.user.role !== 'admin') return res.sendStatus(403);
    const s = stats();
    const known = new Map(db.prepare('SELECT page_id, chars, source FROM ai_knowledge').all().map(r => [r.page_id, r]));
    const sk = new Map(db.prepare('SELECT page_id, server, browser, reason FROM ai_kn_skip').all().map(r => [r.page_id, r]));
    let rows = [];
    try { rows = db.prepare('SELECT p.id, p.slug, p.title, p.kind, u.name AS who, u.role, u.is_lecturer FROM pages p LEFT JOIN users u ON u.id=p.author_id ORDER BY p.id DESC').all(); } catch (e) { rows = db.prepare('SELECT id, slug, title, kind FROM pages ORDER BY id DESC').all(); }
    let nRead = 0, nWait = 0, nNo = 0;
    const list = rows.map(r => {
      const k = known.get(r.id), q = sk.get(r.id), kind = r.kind || 'html';
      let st, cls, why = '';
      if (k) { st = 'Read (' + Math.round(k.chars / 1000) + 'k characters)'; cls = 'ok'; nRead++; }
      else if (aiJobs.get(r.id) && aiJobs.get(r.id).running) { st = 'Reading with AI...'; why = aiJobs.get(r.id).msg + ' (reload to see progress)'; cls = 'wait'; nWait++; }
      else if (['html', 'cbt', 'text', 'pdf', 'doc', 'image'].indexOf(kind) < 0) { st = 'Not text (' + kind + ')'; why = kind === 'video' ? 'Videos have no written text to read. Add a text description to the page if you want the assistant to learn it.' : 'This kind of file has no text the assistant can read.'; cls = 'no'; nNo++; }
      else if (kind === 'pdf' && q && q.server && q.browser) { st = 'Cannot read'; why = q.reason || 'Neither the server nor your browser found text in it.'; cls = 'no'; nNo++; }
      else if (kind !== 'pdf' && q && q.reason) { st = 'Cannot read'; why = q.reason; cls = 'no'; nNo++; }
      else { st = 'Not read yet'; why = q && q.reason ? 'Why: ' + q.reason + ' Press Read now to try again in your browser.' : 'Waiting its turn: the server reads a few every few minutes, or press Read now.'; cls = 'wait'; nWait++; }
      const by = r.who ? (esc(r.who) + ' &middot; ' + (r.is_lecturer ? 'Lecturer' : r.role === 'admin' ? 'Admin' : r.role === 'uniadmin' ? 'University admin' : 'Student')) : 'Studies Hub';
      return '<tr class="kr" data-s="' + cls + '"><td><a href="/p/' + esc(r.slug || '') + '">' + esc(r.title || ('Material ' + r.id)) + '</a><br><small class="mut">' + esc(kind.toUpperCase()) + ' &middot; ' + by + '</small></td><td class="kst ' + cls + '"><span class="kv">' + st + '</span>' + (why ? '<br><small class="mut kw" style="font-weight:400;white-space:normal;display:block;max-width:230px;margin-left:auto">' + esc(why) + '</small>' : '') + (cls === 'wait' ? '<br><button type="button" class="kb" data-a="read" data-id="' + r.id + '" data-slug="' + esc(r.slug || '') + '" data-kind="' + esc(kind) + '">Read now</button>' + (['pdf', 'doc', 'image'].indexOf(kind) > -1 && q ? ' <button type="button" class="kb" data-a="scan" data-id="' + r.id + '" data-slug="' + esc(r.slug || '') + '">Scan and gain knowledge</button>' : '') : (['pdf', 'doc', 'image'].indexOf(kind) > -1 && cls === 'no' ? '<br><button type="button" class="kb" data-a="scan" data-id="' + r.id + '" data-slug="' + esc(r.slug || '') + '">Scan and gain knowledge</button>' : '')) + '</td></tr>';
    }).join('');
    const table = '<style>.kst{white-space:nowrap;text-align:right;font-weight:600;font-size:13px}.kst.ok{color:#22a559}.kst.wait{color:#d99a1c}.kst.no{color:#8a8f9c}.kt{width:100%;border-collapse:collapse}.kt td{padding:10px 6px;border-bottom:1px solid var(--line,#2a3040);vertical-align:top}.kf button{margin:0 6px 6px 0}</style>'
      + '<div class="card"><h3>All materials (' + rows.length + ')</h3><p class="mut">Read: ' + nRead + ' &middot; Not read yet: ' + nWait + ' &middot; Cannot be read: ' + nNo + '</p>'
      + '<div class="kf"><input id="kq" placeholder="Search by title" style="width:100%;margin-bottom:8px"><button type="button" data-f="all">All</button><button type="button" data-f="ok">Read</button><button type="button" data-f="wait">Not read yet</button><button type="button" data-f="no">Cannot be read</button></div>'
      + '<table class="kt"><tbody id="kb">' + list + '</tbody></table></div>'
      + '<script>' + require('./ai_library_ui') + ';' + '(function(){var f="all",q=document.getElementById("kq");function ap(){var t=q.value.toLowerCase();[].forEach.call(document.querySelectorAll(".kr"),function(r){r.style.display=(f==="all"||r.dataset.s===f)&&r.textContent.toLowerCase().indexOf(t)>-1?"":"none"})}q.oninput=ap;[].forEach.call(document.querySelectorAll(".kf button"),function(b){b.onclick=function(){f=b.dataset.f;ap()}})})()</script>';
    res.send(layout('Assistant library', `<p class="mut"><a href="/admin">&larr; Admin</a></p><h1>Assistant library</h1>
<p class="mut">The assistant reads your materials and keeps what it learns on the server, so it can explain them and make practice questions. Pages written as text are read automatically. PDFs are read by the server in the background; any it cannot read are tried in your browser the next time you open the site.</p>
<div class="card"><p id="st"><b>${s.known}</b> of ${s.pages} materials read &middot; about ${Math.round(s.chars / 1000)} thousand characters kept.</p>
<button id="go">Read all my PDFs now</button><div style="height:8px;border-radius:4px;background:rgba(127,127,140,.25);margin:10px 0 4px;overflow:hidden"><div id="pb" style="height:8px;width:0;background:linear-gradient(90deg,#4aa3ff,#6ee7b7);transition:width .4s"></div></div><p id="lg" class="mut">Working in the background on the server: you can leave this page and come back, and the progress will still be here.</p></div>
<p class="mut">Scans, photos of notes, handwriting, Word and PowerPoint files are read too: the AI reader looks at each page and writes out the words (it needs the GEMINI_API_KEY). Only videos cannot be read.</p>${table}
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.min.js"></script>
<script>${require('./ai_library_progress')}</script>`, req.user));
  });
}

module.exports = { init, store, indexText, indexPdfs, ensureRead, search, passages, register, words };
