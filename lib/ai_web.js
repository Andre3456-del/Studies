// The assistant's own web search. Looks things up (Google through a key if one is set, otherwise DuckDuckGo),
// reads the top pages, and keeps what it learned on the server so the same question next time needs no new search.
const KEEP_DAYS = 14;
let ready = false;
function init(db) {
  if (ready) return; ready = true;
  db.exec('CREATE TABLE IF NOT EXISTS ai_web(q TEXT PRIMARY KEY, found TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)');
}
const clean = t => String(t || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/i.test(x.hostname) && x.hostname.includes('.'); } catch (e) { return false; } };

async function get(url, opts, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 7000);
  try { return await fetch(url, Object.assign({ signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StudiesHubAssistant/1.0)' } }, opts || {})); } finally { clearTimeout(t); }
}

async function searchList(q) {
  const env = process.env;
  if (env.SERPER_API_KEY) {
    const r = await get('https://google.serper.dev/search', { method: 'POST', headers: { 'X-API-KEY': env.SERPER_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ q, num: 5 }) });
    const j = await r.json(); return (j.organic || []).map(x => ({ title: x.title, url: x.link, snippet: x.snippet }));
  }
  if (env.GOOGLE_CSE_KEY && env.GOOGLE_CSE_ID) {
    const r = await get('https://www.googleapis.com/customsearch/v1?key=' + encodeURIComponent(env.GOOGLE_CSE_KEY) + '&cx=' + encodeURIComponent(env.GOOGLE_CSE_ID) + '&num=5&q=' + encodeURIComponent(q));
    const j = await r.json(); return (j.items || []).map(x => ({ title: x.title, url: x.link, snippet: x.snippet }));
  }
  if (env.BRAVE_API_KEY) {
    const r = await get('https://api.search.brave.com/res/v1/web/search?count=5&q=' + encodeURIComponent(q), { headers: { 'X-Subscription-Token': env.BRAVE_API_KEY, Accept: 'application/json' } });
    const j = await r.json(); return ((j.web && j.web.results) || []).map(x => ({ title: x.title, url: x.url, snippet: clean(x.description) }));
  }
  const r = await get('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q));
  const html = await r.text(), out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && out.length < 5) {
    let u = m[1].replace(/&amp;/g, '&'); const k = u.match(/[?&]uddg=([^&]+)/); if (k) u = decodeURIComponent(k[1]); if (u.startsWith('//')) u = 'https:' + u;
    out.push({ title: clean(m[2]), url: u, snippet: clean(m[3]) });
  }
  return out;
}

// Returns plain text with what the web says about q (cached), or '' when nothing could be found.
async function find(db, q) {
  init(db);
  q = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 3) return '';
  const key = q.toLowerCase();
  const hit = db.prepare("SELECT found FROM ai_web WHERE q=? AND datetime(at) > datetime('now', ?)").get(key, '-' + KEEP_DAYS + ' days');
  if (hit) return hit.found;
  let list = [];
  try { list = (await searchList(q)).filter(x => x && x.title && safeUrl(x.url)); } catch (e) { console.error('Web search failed:', e.message); return ''; }
  if (!list.length) return '';
  const pages = await Promise.all(list.slice(0, 2).map(async x => {
    try { const r = await get(x.url, {}, 6000); if (!/text\/html|text\/plain/.test(r.headers.get('content-type') || '')) return ''; return clean(await r.text()).slice(0, 1800); } catch (e) { return ''; }
  }));
  const found = list.map((x, i) => (i + 1) + '. ' + x.title + ' (' + x.url + ')\n' + (x.snippet || '') + (pages[i] ? '\nPage text: ' + pages[i] : '')).join('\n\n').slice(0, 6000);
  db.prepare('INSERT OR REPLACE INTO ai_web(q,found,at) VALUES(?,?,datetime(\'now\'))').run(key, found);
  db.prepare("DELETE FROM ai_web WHERE datetime(at) < datetime('now','-60 days')").run();
  return found;
}
module.exports = { find };
