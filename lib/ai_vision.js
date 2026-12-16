// Reads writing out of scans, photographs of notes, handwritten pages and Word/PowerPoint files, so the assistant can learn from them.
// Scans and pictures are read by a Gemini vision model (the same GEMINI_API_KEY the assistant already uses), a few pages at a time.
// Word, PowerPoint and Excel files are opened directly, with nothing to install.
const zlib = require('zlib');
const key = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
const available = () => !!key();
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const BASE = 'https://generativelanguage.googleapis.com';

function fail(msg, transient) { const e = new Error(msg); e.transient = !!transient; return e; }

async function call(url, opts, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 120000);
  try { return await fetch(url, Object.assign({ signal: ctl.signal }, opts)); }
  catch (e) { throw fail(e && e.name === 'AbortError' ? 'The AI took too long to answer' : 'Could not reach the AI (' + (e && e.message || 'network') + ')', true); }
  finally { clearTimeout(t); }
}

// One question to the vision model about a file (inline picture/PDF, or an uploaded file). Waits and retries when it is busy.
async function ask(part, prompt, opts) {
  opts = opts || {};
  const models = [...new Set([process.env.VISION_MODEL, 'gemini-flash-lite-latest', 'gemini-flash-latest'].filter(Boolean))];
  const waits = opts.retryMs || [8000, 20000, 45000];
  let last = null;
  for (const m of models) {
    for (let a = 0; a <= waits.length; a++) {
      let r, j;
      try {
        r = await call(BASE + '/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': key(), 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [part, { text: prompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 32000 } }) }, opts.timeout);
        j = await r.json().catch(() => ({}));
      } catch (e) { last = e; if (a < waits.length) { await sleep(waits[a]); continue; } break; }
      if (r.ok) {
        const c = j.candidates && j.candidates[0], txt = c && c.content && c.content.parts ? c.content.parts.map(p => p.text || '').join('') : '';
        if (txt) return txt;
        if (j.promptFeedback && j.promptFeedback.blockReason) throw fail('The AI refused to read this file (' + j.promptFeedback.blockReason + ')', false);
        return ''; // nothing on those pages
      }
      const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
      last = fail('The AI said: ' + String(msg).slice(0, 160), r.status === 429 || r.status >= 500);
      if (r.status === 404) break; // this model name is not available: try the next one
      if (r.status === 429 || r.status >= 500) { if (a < waits.length) { await sleep(waits[a]); continue; } break; }
      throw last; // a real refusal (bad file, bad key): retrying will not help
    }
  }
  throw last || fail('The AI did not answer', true);
}

async function uploadFile(buf, mime, opts) {
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ file: { display_name: 'studies-hub-material' } })], { type: 'application/json' }));
  fd.append('file', new Blob([buf], { type: mime }));
  const r = await call(BASE + '/upload/v1beta/files', { method: 'POST', headers: { 'x-goog-api-key': key(), 'X-Goog-Upload-Protocol': 'multipart' }, body: fd }, 300000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.file) throw fail('The file could not be sent to the AI (' + ((j.error && j.error.message) || 'HTTP ' + r.status).slice(0, 120) + ')', r.status === 429 || r.status >= 500);
  let f = j.file;
  for (let i = 0; i < 30 && f.state && f.state !== 'ACTIVE'; i++) {
    if (f.state === 'FAILED') throw fail('The AI could not open this file', false);
    await sleep((opts && opts.pause) === 0 ? 0 : 2000);
    const g = await call(BASE + '/v1beta/' + f.name, { headers: { 'x-goog-api-key': key() } }, 30000);
    f = (await g.json().catch(() => ({}))) || f;
  }
  return f;
}
const dropFile = async f => { try { await call(BASE + '/v1beta/' + f.name, { method: 'DELETE', headers: { 'x-goog-api-key': key() } }, 15000); } catch (e) { /* it expires by itself */ } };

function pageCount(buf) {
  if (buf.length > 60 * 1024 * 1024) return 0;
  const s = buf.toString('latin1');
  const a = (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  let b = 0; for (const m of s.matchAll(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/g)) b = Math.max(b, Number(m[1]));
  for (const m of s.matchAll(/\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages/g)) b = Math.max(b, Number(m[1]));
  return Math.max(a, b);
}

const READ = 'Transcribe all the writing exactly as it appears, in reading order, as plain text. Keep headings, numbered points, formulas (write them in plain text), tables (one row per line) and any handwriting. For a diagram or picture, add one short line in square brackets saying what it shows. Do not summarise, translate, correct or comment.';

// Returns all the text in a PDF or a picture ('' when there is no writing). Throws an Error (with .transient) when the AI could not be used.
async function transcribe(buf, mime, opts) {
  opts = opts || {};
  const say = opts.say || (() => {});
  if (!available()) throw fail('No GEMINI_API_KEY is set', false);
  let part, cleanup = async () => {};
  if (buf.length > 14 * 1024 * 1024) { say('Sending the large file to the AI...'); const f = await uploadFile(buf, mime, opts); part = { file_data: { mime_type: mime, file_uri: f.uri } }; cleanup = () => dropFile(f); }
  else part = { inline_data: { mime_type: mime, data: buf.toString('base64') } };
  try {
    if (/^image\//.test(mime)) { say('Reading the picture...'); return (await ask(part, READ, opts)).trim(); }
    const est = pageCount(buf), CH = Number(opts.chunk) || 10, out = [];
    let from = 1, last = '';
    for (let n = 0; n < 80; n++) {
      const to = from + CH - 1;
      say(est ? 'Reading pages ' + from + ' to ' + Math.min(to, est) + ' of ' + est : 'Reading pages ' + from + ' to ' + to);
      const t = (await ask(part, 'This is a PDF document. Read pages ' + from + ' to ' + to + ' only. ' + READ + ' If the document has no page ' + from + ' at all, reply with exactly: NO_MORE_PAGES', opts)).trim();
      if (!t || /^NO_MORE_PAGES\.?$/i.test(t)) break;
      const clean = t.replace(/\s*NO_MORE_PAGES\.?\s*$/i, '').trim();
      if (last && clean.slice(0, 200) === last) break; // it started repeating itself: the document has ended
      last = clean.slice(0, 200); out.push(clean);
      from = to + 1;
      if (est && from > est) break;
      if (opts.pause !== 0) await sleep(opts.pause || 4000);
    }
    return out.join('\n\n').trim();
  } finally { await cleanup(); }
}

// ---- Word, PowerPoint and Excel files (zip files full of XML) ----
function zipEntries(buf) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return {};
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  const out = {};
  for (let i = 0; i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    out[name] = () => {
      if (csize > 60 * 1024 * 1024) return Buffer.alloc(0);
      const lh = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.slice(lh, lh + csize);
      return method === 0 ? data : zlib.inflateRawSync(data);
    };
    p += 46 + nl + el + cl;
  }
  return out;
}
const unxml = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, c) => String.fromCharCode(Number(c))).replace(/&amp;/g, '&');
function zipText(buf, name) {
  try {
    const z = zipEntries(buf), get = k => (z[k] ? z[k]().toString('utf8') : '');
    if (/\.docx$/i.test(name)) return get('word/document.xml').replace(/<w:tab\s*\/>/g, ' ').replace(/<w:br\s*\/>/g, '\n').replace(/<\/w:p>/g, '\n').split('\n').map(l => unxml(l).trim()).filter(Boolean).join('\n');
    if (/\.pptx$/i.test(name)) {
      const slides = Object.keys(z).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
      return slides.map((k, i) => 'Slide ' + (i + 1) + ':\n' + get(k).replace(/<\/a:p>/g, '\n').split('\n').map(l => unxml(l).trim()).filter(Boolean).join('\n')).join('\n\n');
    }
    if (/\.xlsx$/i.test(name)) return [...get('xl/sharedStrings.xml').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1]).trim()).filter(Boolean).join('\n');
  } catch (e) { /* not a readable zip */ }
  return '';
}

// Reads one picture a person sent (a list, notes, a screenshot, a diagram): a short title on the first line, then everything in it.
const DESCRIBE = 'Look at this picture. First line: a short title saying what it is (under 12 words, no label). Then a blank line. Then write out everything written in it exactly as written (lists as lists, tables one row per line, handwriting, formulas in plain text). If it has diagrams, charts or photos, describe them including every label and number. Do not summarise, translate, correct or comment.';
async function describe(buf, mime, opts) {
  if (!available()) throw fail('No GEMINI_API_KEY is set', false);
  return (await ask({ inline_data: { mime_type: mime, data: buf.toString('base64') } }, DESCRIBE, opts)).trim();
}

// Reads any file a person shares with the assistant: a picture, a PDF, a Word / PowerPoint / Excel file or a plain text file. Returns the text it holds.
async function describeFile(buf, mime, name, opts) {
  name = String(name || ''); mime = String(mime || '').toLowerCase();
  if (/\.(docx|pptx|xlsx)$/i.test(name)) return zipText(buf, name).trim();
  if (/^text\//.test(mime) || /\.(txt|md|csv|tsv|json|html?)$/i.test(name)) return buf.toString('utf8').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, 60000);
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) {
    if (!available()) throw fail('No GEMINI_API_KEY is set', false);
    return (await ask({ inline_data: { mime_type: 'application/pdf', data: buf.toString('base64') } }, 'Write out everything readable in this document as plain text, in order (lists as lists, tables one row per line, formulas in plain text). If there are diagrams or charts, add one short line describing each. Start with one line: a short title for it.', opts)).trim();
  }
  if (/^image\//.test(mime)) return describe(buf, mime, opts);
  return '';
}

module.exports = { available, transcribe, describe, describeFile, zipText, pageCount };
