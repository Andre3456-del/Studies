// Reads the text of a PDF on the server, with nothing to install. It handles the usual PDFs (compressed pages, embedded fonts, object streams).
// Scanned pictures have no text and are reported as unreadable; a PDF whose text comes out garbled is rejected rather than saved wrongly.
const zlib = require('zlib');

function readValue(s, i) { // returns [value text, next index] for the PDF value starting at or after i
  while (i < s.length && /\s/.test(s[i])) i++;
  const c = s[i];
  if (c === '<' && s[i + 1] === '<') { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === '<' && s[j + 1] === '<') { d++; j++; } else if (s[j] === '>' && s[j + 1] === '>') { d--; j++; if (!d) { j++; break; } } } return [s.slice(i, j), j]; }
  if (c === '[') { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === '[') d++; else if (s[j] === ']') { d--; if (!d) { j++; break; } } } return [s.slice(i, j), j]; }
  const m = /^(\d+\s+\d+\s+R|\/[^\s\/<>\[\]()]*|[^\s\/<>\[\]()]+|\((?:\\.|[^\\)])*\))/.exec(s.slice(i, i + 400));
  return m ? [m[0], i + m[0].length] : ['', i + 1];
}
function key(dict, k) { // value of /Key in a dictionary text (top level only)
  let d = 0;
  for (let i = 0; i < dict.length; i++) {
    if (dict[i] === '<' && dict[i + 1] === '<') { d++; i++; continue; }
    if (dict[i] === '>' && dict[i + 1] === '>') { d--; i++; continue; }
    if (dict[i] === '[') { const [, e] = readValue(dict, i); i = e - 1; continue; }
    if (d === 1 && dict[i] === '/' && dict.startsWith(k, i + 1) && /[\s\/<\[(>]/.test(dict[i + 1 + k.length] || ' ')) return readValue(dict, i + 1 + k.length)[0];
  }
  return null;
}
const refOf = v => { const m = v && /^(\d+)\s+\d+\s+R$/.exec(v.trim()); return m ? Number(m[1]) : null; };
const refsIn = v => [...String(v || '').matchAll(/(\d+)\s+\d+\s+R/g)].map(m => Number(m[1]));

function parseObjects(buf) {
  const s = buf.toString('latin1'), objs = new Map(), re = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const num = Number(m[1]), start = m.index + m[0].length;
    const sp = s.indexOf('stream', start), end = s.indexOf('endobj', start);
    let dict, stream = null;
    if (sp !== -1 && (end === -1 || sp < end) && /^\s*(<<|\[)/.test(s.slice(start, start + 20)) && s.slice(start, sp).includes('>>')) {
      dict = s.slice(start, sp);
      let a = sp + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++;
      const lenV = key(dict.trim(), 'Length'); let len = lenV && /^\d+$/.test(lenV) ? Number(lenV) : -1;
      let b = len >= 0 && s.startsWith('endstream', a + len) || (len >= 0 && /^\s*endstream/.test(s.slice(a + len, a + len + 12))) ? a + len : s.indexOf('endstream', a);
      if (b < 0) b = a;
      stream = buf.subarray(a, b);
      re.lastIndex = Math.max(b, re.lastIndex);
    } else dict = s.slice(start, end === -1 ? undefined : end);
    objs.set(num, { dict: dict.trim(), raw: stream });
  }
  return objs;
}
function a85(buf) {
  const t = buf.toString('latin1').replace(/\s/g, '').replace(/^<~/, ''), end = t.indexOf('~>'), body = end < 0 ? t : t.slice(0, end), out = [];
  let grp = [], i = 0;
  const flush = (g, keep) => { let v = 0; const k = g.length; while (g.length < 5) g.push(117); for (const x of g) v = v * 85 + x; const b4 = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b4.slice(0, keep)); };
  for (; i < body.length; i++) {
    const c = body[i];
    if (c === 'z' && !grp.length) { out.push(0, 0, 0, 0); continue; }
    grp.push(body.charCodeAt(i) - 33);
    if (grp.length === 5) { flush(grp, 4); grp = []; }
  }
  if (grp.length > 1) flush(grp, grp.length - 1);
  return Buffer.from(out);
}
function data(o) {
  if (!o || !o.raw) return null;
  if (o.data !== undefined) return o.data;
  let d = o.raw;
  const f = key(o.dict, 'Filter') || '';
  const names = [...f.matchAll(/\/([A-Za-z0-9]+)/g)].map(m => m[1]);
  try {
    for (const nme of names) {
      if (nme === 'FlateDecode' || nme === 'Fl') d = zlib.inflateSync(d, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
      else if (nme === 'ASCII85Decode' || nme === 'A85') d = a85(d);
      else if (nme === 'ASCIIHexDecode' || nme === 'AHx') d = Buffer.from(d.toString('latin1').replace(/[^0-9a-fA-F]/g, '').replace(/>.*/, ''), 'hex');
      else { d = null; break; }
    }
  } catch (e) { d = null; }
  o.data = d;
  return d;
}
function expandObjStm(objs) {
  for (const [, o] of [...objs]) {
    if (!o.raw || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const d = data(o); if (!d) continue;
    const n = Number(key(o.dict, 'N')), first = Number(key(o.dict, 'First')), t = d.toString('latin1');
    const nums = (t.slice(0, first).match(/\d+/g) || []).map(Number), items = [];
    for (let i = 0; i < n; i++) items.push([nums[2 * i], nums[2 * i + 1]]);
    items.forEach(([num, off], i) => { const e = i + 1 < items.length ? items[i + 1][1] : t.length - first; if (!objs.has(num)) objs.set(num, { dict: t.slice(first + off, first + e).trim(), raw: null }); });
  }
}

function cmap(txt) { // ToUnicode map: code -> text
  const map = new Map(); let two = false;
  const hex = h => { let o = ''; for (let i = 0; i + 3 < h.length + 1; i += 4) o += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); if (h.length === 2) o = String.fromCharCode(parseInt(h, 16)); return o; };
  for (const b of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) { if (m[1].length > 2) two = true; map.set(parseInt(m[1], 16), hex(m[2])); }
  for (const b of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      if (m[1].length > 2) two = true;
      const lo = parseInt(m[1], 16), hi = Math.min(parseInt(m[2], 16), lo + 65535);
      if (m[3][0] === '[') { const arr = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => hex(x[1])); for (let c = lo; c <= hi && c - lo < arr.length; c++) map.set(c, arr[c - lo]); }
      else { const base = m[3].slice(1, -1), bc = parseInt(base.slice(-4) || '0', 16); for (let c = lo; c <= hi; c++) map.set(c, hex(base.slice(0, -4)) + String.fromCharCode(bc + c - lo)); }
    }
  }
  if (/begincodespacerange\s*<[0-9a-fA-F]{4}>/.test(txt)) two = true;
  return { map, two };
}

function unescape(str) {
  return str.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (_, c) => c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c === 'b' || c === 'f' ? '' : /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : /\n/.test(c) ? '' : c);
}
function decode(bytes, font) {
  if (font && font.cm) {
    let o = '';
    if (font.cm.two) { for (let i = 0; i + 1 < bytes.length; i += 2) { const t = font.cm.map.get(bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1)); o += t === undefined ? '' : t; } }
    else for (let i = 0; i < bytes.length; i++) { const t = font.cm.map.get(bytes.charCodeAt(i)); o += t === undefined ? bytes[i] : t; }
    return o;
  }
  if (font && font.wide) return '\u0000'; // two-byte font with no map: cannot be read
  return bytes;
}

function pageText(content, fonts) {
  const out = []; let font = null, i = 0, st = [], lastY = null;
  const n = content.length;
  const num = x => Number(x) || 0;
  while (i < n) {
    const c = content[i];
    if (c === '(') { let d = 1, j = i + 1, s = ''; for (; j < n && d; j++) { const ch = content[j]; if (ch === '\\') { s += ch + content[j + 1]; j++; } else { if (ch === '(') d++; else if (ch === ')') { d--; if (!d) break; } s += ch; } } st.push({ s: unescape(s) }); i = j + 1; continue; }
    if (c === '<' && content[i + 1] !== '<') { const j = content.indexOf('>', i); const h = content.slice(i + 1, j).replace(/\s/g, ''); let s = ''; for (let k = 0; k < h.length; k += 2) s += String.fromCharCode(parseInt(h.slice(k, k + 2).padEnd(2, '0'), 16)); st.push({ s }); i = j + 1; continue; }
    if (c === '[') { st.push('['); i++; continue; }
    if (c === ']') { const arr = []; while (st.length && st[st.length - 1] !== '[') arr.unshift(st.pop()); st.pop(); st.push({ arr }); i++; continue; }
    if (c === '/') { const m = /^\/[^\s\/<>\[\]()]*/.exec(content.slice(i, i + 100)); st.push({ name: m[0].slice(1) }); i += m[0].length; continue; }
    if (c === '%') { while (i < n && content[i] !== '\n' && content[i] !== '\r') i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const m = /^[^\s\/<>\[\]()%]+/.exec(content.slice(i, i + 40)); if (!m) { i++; continue; }
    i += m[0].length; const op = m[0];
    if (/^[-+.\d]/.test(op) && !isNaN(Number(op))) { st.push({ v: Number(op) }); continue; }
    const last = st[st.length - 1];
    if (op === 'Tf') { const nm = st[st.length - 2]; font = nm && fonts[nm.name] || null; }
    else if (op === 'Tj' || op === "'" || op === '"') { if (op !== 'Tj') out.push('\n'); if (last && last.s !== undefined) out.push(decode(last.s, font)); }
    else if (op === 'TJ') { if (last && last.arr) for (const e of last.arr) { if (e.s !== undefined) out.push(decode(e.s, font)); else if (e.v !== undefined && e.v < -180) out.push(' '); } }
    else if (op === 'Td' || op === 'TD') { const y = st[st.length - 1]; if (y && y.v !== undefined && Math.abs(y.v) > 0.5) out.push('\n'); }
    else if (op === 'T*') out.push('\n');
    else if (op === 'Tm') { const y = st[st.length - 1]; if (y && y.v !== undefined) { if (lastY !== null && Math.abs(y.v - lastY) > 1) out.push('\n'); lastY = y.v; } }
    else if (op === 'ET') out.push('\n');
    st = [];
  }
  return out.join('');
}

function extract(buf) {
  const objs = parseObjects(buf); expandObjStm(objs);
  const getDict = v => { const r = refOf(v); return r ? (objs.get(r) || {}).dict || '' : (v || ''); };
  const fontCache = new Map();
  const fontOf = r => {
    if (fontCache.has(r)) return fontCache.get(r);
    const o = objs.get(r); let f = {};
    if (o) {
      const tu = refOf(key(o.dict, 'ToUnicode')), sub = key(o.dict, 'Subtype') || '';
      if (tu && objs.get(tu)) { const d = data(objs.get(tu)); if (d) f.cm = cmap(d.toString('latin1')); }
      if (!f.cm && /Type0/.test(sub)) f.wide = true;
    }
    fontCache.set(r, f); return f;
  };
  // pages in order
  const root = [...objs.values()].find(o => /\/Type\s*\/Catalog/.test(o.dict));
  const order = [];
  const walk = (r, seen) => {
    if (seen.has(r)) return; seen.add(r);
    const o = objs.get(r); if (!o) return;
    if (/\/Type\s*\/Pages/.test(o.dict) || key(o.dict, 'Kids')) for (const k of refsIn(key(o.dict, 'Kids'))) walk(k, seen);
    else order.push(r);
  };
  const pr = root && refOf(key(root.dict, 'Pages'));
  if (pr) walk(pr, new Set());
  if (!order.length) for (const [k, o] of objs) if (/\/Type\s*\/Page\b(?!s)/.test(o.dict)) order.push(k);
  const resFonts = r => { // fonts of a page, looking up through its parents
    let o = objs.get(r), guard = 0;
    while (o && guard++ < 10) {
      const res = key(o.dict, 'Resources');
      if (res) { const rd = getDict(res), fv = key(rd, 'Font'); if (fv) { const fd = getDict(fv), map = {}; for (const m of fd.matchAll(/\/([^\s\/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g)) map[m[1]] = fontOf(Number(m[2])); return map; } return {}; }
      const p = refOf(key(o.dict, 'Parent')); o = p ? objs.get(p) : null;
    }
    return {};
  };
  const pages = [];
  for (const r of order) {
    const o = objs.get(r), cv = key(o.dict, 'Contents'); if (!cv) { pages.push(''); continue; }
    const fonts = resFonts(r); let txt = '';
    for (const cr of refsIn(cv)) { const d = data(objs.get(cr)); if (d) txt += pageText(d.toString('latin1'), fonts) + '\n'; }
    pages.push(txt);
  }
  const text = pages.join('\n\n').replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, pages: pages.length };
}

// Returns the text, or null when the PDF has no real text (scanned) or it would come out garbled.
function readPdf(buf) {
  let r; try { r = extract(buf); } catch (e) { return null; }
  const t = r.text;
  if (t.length < 40) return null;
  const good = (t.match(/[A-Za-z0-9\s.,;:!?'"()\/%+=<>\-]/g) || []).length / t.length;
  const words = (t.match(/[A-Za-z]{3,}/g) || []).length;
  if (good < 0.85 || words < 8) return null;
  return t;
}
// A plain-words reason why readPdf gave nothing, for the admin's library page.
function why(buf) {
  try {
    const head = buf.subarray(0, 1024).toString('latin1');
    if (!/%PDF-/.test(head)) return 'The stored file is not a valid PDF (it may be damaged or a different file type).';
    const raw = buf.toString('latin1');
    if (/\/Encrypt\b/.test(raw)) return 'The PDF is password-protected or encrypted, so its text cannot be opened.';
    const r = extract(buf), t = r.text || '';
    if (t.length < 40) return /\/Subtype\s*\/Image/.test(raw) ? 'It is a scanned picture: every page is an image with no text inside. Use "Scan and gain knowledge".' : 'The PDF has almost no text in it.';
    return 'The text inside uses a special font code that cannot be decoded, so it comes out garbled. Use "Scan and gain knowledge" to read it from the page pictures.';
  } catch (e) { return 'The file looks damaged and could not be opened.'; }
}
module.exports = { readPdf, extract, why };
