'use strict';
// Pictures for the assistant.
//  - The site owner (central account) can ask for any picture; it is made by an image model (Cloudflare Workers AI, or Gemini) after an optional web search.
//  - Everyone can get a labelled diagram when the assistant decides words alone are not enough: the assistant adds a "DIAGRAM: ..." line and the site draws it as a safe SVG.
// A picture inside a reply is written as [[img:ID]] and shown by the chat window; /ai-img/ID serves it to logged-in people.
let ready = false;
function init(db) {
  if (ready) return;
  db.exec('CREATE TABLE IF NOT EXISTS ai_images(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT, mime TEXT, data BLOB, prompt TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  try { db.prepare("DELETE FROM ai_images WHERE datetime(at) < datetime('now','-90 days')").run(); } catch (e) { /* fine */ }
  ready = true;
}
function store(db, userId, kind, mime, buf, prompt) {
  init(db);
  return Number(db.prepare('INSERT INTO ai_images(user_id,kind,mime,data,prompt) VALUES(?,?,?,?,?)').run(userId, kind, mime, buf, String(prompt || '').slice(0, 900)).lastInsertRowid);
}
function get(db, id) { init(db); return db.prepare('SELECT id,user_id,kind,mime,data FROM ai_images WHERE id=?').get(Number(id)); }

const wait = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' took too long')), ms))]);

// Makes a picture from words. Returns { buf, mime }.
async function paint(prompt) {
  const e = process.env, errs = [];
  if (e.CLOUDFLARE_ACCOUNT_ID && e.CLOUDFLARE_API_TOKEN) {
    try {
      const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + e.CLOUDFLARE_ACCOUNT_ID + '/ai/run/' + (e.IMAGE_MODEL_CF || '@cf/black-forest-labs/flux-1-schnell'), { method: 'POST', headers: { Authorization: 'Bearer ' + e.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, steps: 4 }), signal: AbortSignal.timeout(70000) });
      const j = await r.json().catch(() => ({}));
      const b64 = j && j.result && j.result.image;
      if (r.ok && b64) return { buf: Buffer.from(b64, 'base64'), mime: 'image/jpeg' };
      errs.push({ who: 'Cloudflare', status: r.status, msg: String((j.errors && j.errors[0] && j.errors[0].message) || r.status).slice(0, 160) });
    } catch (x) { errs.push({ who: 'Cloudflare', status: 0, msg: String(x.message || x).slice(0, 120) }); }
  }
  const gk = e.GEMINI_API_KEY || e.GOOGLE_API_KEY;
  if (gk) {
    for (const m of [e.IMAGE_MODEL_GEMINI, 'gemini-2.5-flash-image', 'gemini-2.0-flash-preview-image-generation'].filter(Boolean)) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': gk, 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }), signal: AbortSignal.timeout(70000) });
        const j = await r.json().catch(() => ({}));
        const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
        const p = parts.find(x => (x.inlineData || x.inline_data));
        const d = p && (p.inlineData || p.inline_data);
        if (r.ok && d && d.data) return { buf: Buffer.from(d.data, 'base64'), mime: d.mimeType || d.mime_type || 'image/png' };
        errs.push({ who: 'Gemini', status: r.status, msg: String((j.error && j.error.message) || r.status).slice(0, 160) });
      } catch (x) { errs.push({ who: 'Gemini', status: 0, msg: String(x.message || x).slice(0, 120) }); }
    }
  }
  const err = new Error(errs.length ? errs.map(x => x.who + ': ' + x.msg).join(' | ') : 'No picture model is switched on.');
  if (!errs.length) err.nokey = true;
  err.errs = errs;
  err.limit = errs.length > 0 && errs.every(x => x.status === 429 || /limit|quota|allocation|neurons|exceed|exhaust|too many|rate|billing|resource/i.test(x.msg));
  throw err;
}

// Makes a model-written SVG safe: only drawing shapes survive, nothing that can run or load anything.
function cleanSvg(raw) {
  const m = String(raw || '').match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return '';
  let s = m[0];
  if (s.length > 70000) return '';
  const BAD = 'script|foreignObject|iframe|object|embed|image|use|animate|animateTransform|animateMotion|set|style|audio|video|link|meta';
  s = s.replace(new RegExp('<\\s*(' + BAD + ')\\b[\\s\\S]*?<\\/\\s*\\1\\s*>', 'gi'), '').replace(new RegExp('<\\s*(' + BAD + ')\\b[^>]*>', 'gi'), '')
    .replace(/<!(?!--)[^>]*>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s(?:on[a-z]+|(?:xlink:)?href|src|style)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
  if (!/viewBox\s*=/i.test(s)) return '';
  if (!/xmlns\s*=/i.test(s)) s = s.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  // Tags must open and close in order, or the picture would not draw at all.
  const stack = [];
  for (const t of s.matchAll(/<(\/?)([a-zA-Z][\w:.-]*)([^>]*?)(\/?)>/g)) {
    if (t[4]) continue;
    if (t[1]) { if (stack.pop() !== t[2].toLowerCase()) return ''; } else stack.push(t[2].toLowerCase());
  }
  return stack.length ? '' : s;
}

// Draws a labelled diagram. gen(prompt, system) asks the text model. Returns SVG text, or '' when it could not be drawn properly.
async function diagram(gen, what) {
  const prompt = 'Draw this as ONE clear educational diagram, as a single SVG:\n' + String(what).slice(0, 600) + '\n\nRules:\n- <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">, then a white background <rect width="800" height="500" fill="#ffffff"/>.\n- Dark text (#111) in Arial, 15 to 22 px. Every part must be labelled, labels spelled correctly, and no text may overlap other text, run off the picture or sit on top of a line.\n- Use only rect, circle, ellipse, line, polyline, polygon, path, text, tspan, g, defs and marker (for arrowheads). Colours and widths as attributes only: no <style>, no CSS classes, no images, no links, no scripts.\n- Keep it simple and readable: few shapes, generous spacing, arrows to show direction or flow.\nOutput ONLY the SVG, nothing before or after it.';
  let raw = '';
  try { raw = await wait(gen(prompt, 'You draw accurate, neat SVG diagrams for students and answer only with the SVG.'), 80000, 'Drawing'); } catch (e) { return ''; }
  return cleanSvg(raw);
}

// Finds DIAGRAM: lines in an answer, draws the first one and swaps it for [[img:ID]]. The others are dropped. Members get 6 diagrams an hour.
const used = new Map();
async function addDiagram(db, user, reply, io) {
  const re = /^[ \t]*DIAGRAM:[ \t]*(.+)$/gim;
  const found = [...String(reply).matchAll(re)];
  if (!found.length) return reply;
  let out = String(reply), token = '';
  const now = Date.now(), list = (used.get(user.id) || []).filter(t => now - t < 3600e3);
  if (list.length < 6 && io && io.gen) {
    list.push(now); used.set(user.id, list);
    const svg = await diagram(io.gen, found[0][1]);
    if (svg) token = '[[img:' + store(db, user.id, 'diagram', 'image/svg+xml', Buffer.from(svg), found[0][1]) + ']]';
  }
  let first = true;
  out = out.replace(re, () => { if (first) { first = false; return token; } return ''; }).replace(/\n{3,}/g, '\n\n').trim();
  return out || reply;
}

const INSTRUCTIONS = [
  'PICTURES:',
  '- When words alone may not explain something well (a process, cycle, structure, circuit, graph shape, geometry, flow or comparison), add ONE line at the very end of your answer: DIAGRAM: <what to draw, with the exact labels and parts it must show>. Still explain it in words too. The site draws it for the person.',
  '- Use DIAGRAM only when a picture really helps, at most once per answer. Never write SVG, image links or markdown images yourself.',
  '- Making photos or artwork is only for the site owner. If a member asks you to generate an image, say kindly that this is not available to members, and offer a labelled diagram or an explanation instead.'
].join('\n');

// What the owner last asked a picture for (kept 30 minutes), so "it is too bright", "try again" or "where is the photo" can carry on from it.
const lastAsk = new Map();
const SAY = { limit: 'The picture limit has been reached', fail: 'I could not make the picture' };
function failText(e) {
  const list = Array.isArray(e.errs) ? e.errs : [];
  const who = [...new Set(list.map(x => x.who))].join(' and ');
  const why = list.map(x => x.who + ' said: ' + x.msg).join('\n');
  if (e.limit) return 'The picture limit has been reached on ' + (who || 'the picture maker') + '. It is the free daily allowance and it usually resets by itself within a day. ' + (/Gemini/.test(who) ? '' : 'Adding a GEMINI_API_KEY (one that can make images) gives a second source so it keeps going.') + '\n' + why;
  return SAY.fail + ' just now.' + (why ? '\n' + why : '\n' + String(e.message || e).slice(0, 220)) + '\nSay "try again" and I will retry it.';
}

// The site owner asks for a picture. Returns the reply text, or null when the message is not a picture request.
async function command(db, u, t, io, isCentral) {
  if (!isCentral(u)) return null;
  t = String(t || '').trim();
  if (t.length < 3 || t.length > 1200) return null;
  const prev = lastAsk.get(u.id);
  let follow = null;
  if (prev && Date.now() - prev.at < 30 * 60e3 && t.length <= 160 && !/\b(cbt|questions?|mcqs?|quiz|broadcast|delete|chat with|stop chat)\b/i.test(t)) {
    const redo = /\b(again|retry|try|redo|regenerate|waiting|wait|where|show|send|didn'?t (come|show|send)|not (showing|coming|here)|nothing|still|no (photo|picture|image))\b/i.test(t);
    const edit = /\b(too|bright|brighter|dark|darker|soft|softer|colou?rs?|change|different|instead|remove|add|bigger|smaller|larger|more|less|lighter|warmer|cooler|sharper|blur|style|background|realistic|cartoon|zoom|wider|simpler|improve|better|fix)\b/i.test(t);
    if (redo || edit) follow = { edit: edit && !(redo && !/\b(too|brighter|darker|softer|change|different|instead|remove|add|more|less|warmer|cooler|background|style|colou?rs?)\b/i.test(t)), prev };
  }
  if (!follow) {
    if (t.length < 8) return null;
    if (!/\b(generate|create|make|draw|design|produce|paint|illustrate|render|give me|i want|i need)\b/i.test(t)) return null;
    if (!/\b(images?|pictures?|photos?|posters?|logos?|illustrations?|flyers?|artworks?|wallpapers?|banners?|thumbnails?|cartoons?|portraits?|graphics?)\b/i.test(t)) return null;
    if (/\b(cbt|questions?|mcqs?|quiz)\b/i.test(t)) return null;
  }
  const wantWeb = /\b(search|web|google|look ?up|research|online|reference|real|actual|latest)\b/i.test(t);
  let facts = '';
  if (wantWeb) {
    try {
      const q = String(await io.gen('The site owner wants a picture made: "' + t.replace(/"/g, "'") + '"\nWrite 3 to 7 words to search the web for, to learn what the subject really looks like or the facts needed. Output only the words.', 'You write short web search words.')).replace(/["\n]/g, ' ').trim().slice(0, 100);
      facts = q ? await require('./ai_web').find(db, q) : '';
    } catch (e) { facts = ''; }
  }
  let prompt = '';
  if (follow) {
    prompt = follow.prev.prompt;
    if (follow.edit) { try { prompt = String(await io.gen('This is the prompt of the picture just made:\n' + follow.prev.prompt + '\nThe site owner now says: "' + t.replace(/"/g, "'") + '"\nWrite the new, complete prompt (at most 90 words) that applies his change and keeps everything else. Output only the prompt.', 'You write prompts for image generators.')).replace(/^["\u201c]|["\u201d]$/g, '').trim().slice(0, 900) || prompt; } catch (e) { /* keep the old prompt */ } }
  } else try {
    prompt = String(await io.gen('The site owner asked: "' + t.replace(/"/g, "'") + '"\n' + (facts ? 'Facts from a web search to use:\n' + facts.slice(0, 2500) + '\n' : '') + 'Write ONE detailed English prompt for an image generator, at most 90 words: the subject, setting, style, colours, lighting and composition. Do not ask for written words inside the picture unless he asked for them. Output only the prompt.', 'You write prompts for image generators.')).replace(/^["“]|["”]$/g, '').trim().slice(0, 900);
  } catch (e) { prompt = ''; }
  if (prompt.length < 10) prompt = t.slice(0, 600);
  lastAsk.set(u.id, { prompt, at: Date.now() });
  let img;
  try { img = await paint(prompt); } catch (e) {
    if (e.nokey) return 'Picture making is not switched on yet. In Railway, keep the Cloudflare account ID and token variables (they make the pictures free), or add a GEMINI_API_KEY that can make images.';
    return failText(e);
  }
  if (!img.buf || img.buf.length < 500) return 'The picture came out empty. Please try again.';
  const id = store(db, u.id, 'gen', img.mime, img.buf, prompt);
  try { db.prepare('INSERT INTO ai_audit(user_id,action,slug,detail) VALUES(?,?,?,?)').run(u.id, 'image', '', prompt.slice(0, 280)); } catch (e) { /* no audit table */ }
  return 'Here is your picture.\n[[img:' + id + ']]\nMade from: ' + prompt + (facts ? '\n(I searched the web first for reference.)' : '') + '\nTell me what to change and I will make another. Picture makers often misspell words inside pictures, so put important text on afterwards.';
}

function register(app, db, isCentral) {
  app.get('/ai-img/:id(\\d+)', (req, res) => {
    if (!req.user) return res.status(401).send('Please log in.');
    const r = get(db, req.params.id);
    if (!r || (r.kind === 'gen' && r.user_id !== req.user.id && !isCentral(req.user))) return res.status(404).send('Not found');
    res.set({ 'Content-Type': r.mime, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
    res.send(Buffer.from(r.data));
  });
}

module.exports = { failText, paint, cleanSvg, diagram, addDiagram, command, register, get, store, INSTRUCTIONS };
