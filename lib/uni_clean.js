// Every member's university must be one on the list (Site structure > Institutions). Anyone saved with something else is moved to the
// closest listed university, or to the one most members already use, so nobody is left on a name that does not exist.
module.exports = function cleanUniversities(db) {
  try {
    const list = db.prepare('SELECT name FROM institutions').all().map(r => r.name);
    if (!list.length) return;
    const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\b(the|of|and|federal|state|university|univ|uni|polytechnic|college|institute|nigeria|nigerian)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const toks = s => new Set(norm(s).split(' ').filter(Boolean));
    const stray = db.prepare("SELECT university n, COUNT(*) c FROM users WHERE university IS NOT NULL AND university!='' AND university NOT IN (SELECT name FROM institutions) GROUP BY university").all();
    const blank = db.prepare("SELECT COUNT(*) c FROM users WHERE role='user' AND (university IS NULL OR university='') AND username IS NOT NULL AND department IS NOT NULL").get().c;
    if (!stray.length && !blank) return;
    const biggest = db.prepare("SELECT university n, COUNT(*) c FROM users WHERE university IN (SELECT name FROM institutions) GROUP BY university ORDER BY c DESC LIMIT 1").get();
    const fallback = list.includes('University of Uyo') ? 'University of Uyo' : biggest ? biggest.n : list.slice().sort()[0];
    const up = db.prepare('UPDATE users SET university=? WHERE university=?');
    let moved = 0;
    for (const r of stray) {
      const a = toks(r.n), an = norm(r.n);
      let best = null, bs = 0;
      for (const name of list) {
        const b = toks(name), bn = norm(name);
        const inter = [...a].filter(x => b.has(x)).length, uni = new Set([...a, ...b]).size || 1;
        let sc = inter / uni;
        if (an && bn && (an === bn || an.includes(bn) || bn.includes(an))) sc = Math.max(sc, 0.9);
        if (sc > bs) { bs = sc; best = name; }
      }
      up.run(bs >= 0.5 ? best : fallback, r.n); moved += r.c;
    }
    // a student who finished signing up with no university at all gets the same fallback
    const e = db.prepare("UPDATE users SET university=? WHERE role='user' AND (university IS NULL OR university='') AND username IS NOT NULL AND department IS NOT NULL").run(fallback);
    console.log('Universities tidied: moved ' + moved + ' member(s) off names that are not on the list, and ' + (e.changes || 0) + ' with none.');
  } catch (err) { console.error('University clean-up failed:', err.message); }
};
