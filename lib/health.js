// What is going on inside the server, for the owner's assistant: recent errors (captured from the logs), memory, disk, database size, uptime.
// Nothing here is guessed: if a number cannot be read it is left out.
const fs = require('fs'), path = require('path');
const errs = []; let installed = false;
const when = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'short', timeStyle: 'short' });
function note(args) {
  try {
    const t = args.map(a => (a && a.stack) || (typeof a === 'string' ? a : (a && a.message) || '')).join(' ').replace(/\s+/g, ' ').trim().slice(0, 220);
    if (!t) return;
    const last = errs[0];
    if (last && last.t === t) { last.n++; last.at = when(); return; }
    errs.unshift({ t, n: 1, at: when() }); errs.length = Math.min(errs.length, 40);
  } catch (e) { /* never break logging */ }
}
function install() {
  if (installed) return; installed = true;
  const orig = console.error;
  console.error = function () { note([].slice.call(arguments)); return orig.apply(console, arguments); };
}
// How late the server is in answering its own timer: a sign it is overloaded.
let lagMax = 0, lagPrev = 0, lastTick = Date.now();
const tick = setInterval(() => { const d = Date.now() - lastTick - 500; lastTick = Date.now(); if (d > lagMax) lagMax = d; }, 500); if (tick.unref) tick.unref();
const roll = setInterval(() => { lagPrev = lagMax; lagMax = 0; }, 60000); if (roll.unref) roll.unref();
const lag = () => Math.max(lagMax, lagPrev);
const mb = b => Math.round(b / 1048576);
function report(db) {
  const out = [], dir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', 'data');
  const up = process.uptime(); out.push('Server has been running for ' + (up < 3600 ? Math.round(up / 60) + ' minutes' : up < 172800 ? Math.round(up / 3600) + ' hours' : Math.round(up / 86400) + ' days') + ' since its last restart.');
  try { const m = process.memoryUsage(); out.push('Memory in use: ' + mb(m.rss) + ' MB.'); } catch (e) { /* skip */ }
  try { const st = fs.statSync(path.join(dir, 'site.db')); out.push('Database size: ' + mb(st.size) + ' MB.'); } catch (e) { /* skip */ }
  try { const s = fs.statfsSync(dir), free = s.bavail * s.bsize, total = s.blocks * s.bsize; if (total) out.push('Storage: ' + mb(free) + ' MB left of ' + mb(total) + ' MB (' + Math.round(100 * free / total) + '% free).' + (free / total < 0.1 ? ' THIS IS RUNNING LOW.' : '')); } catch (e) { /* skip */ }
  try { db.prepare('SELECT 1').get(); out.push('Database answers normally.'); } catch (e) { out.push('DATABASE PROBLEM: ' + String(e.message).slice(0, 120)); }
  const recent = errs.filter(x => true).slice(0, 8);
  out.push(recent.length ? 'Errors the server logged since its last restart (newest first):\n' + recent.map(x => '- ' + x.at + (x.n > 1 ? ' (x' + x.n + ')' : '') + ': ' + x.t).join('\n') : 'No errors logged since the last restart.');
  return out;
}
module.exports = { install, report, lag, errors: () => errs.slice() };
