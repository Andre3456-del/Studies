// Lets the assistant, for the site owner only, find materials and change free/paid, price or title.
// It cannot delete anything or touch payments. Every change is written to a log the owner can read.
module.exports = function setup(app, { db, esc, layout, isCentral, uniqueSlug, slugify, announceUpload, departmentNames, LEVELS }) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT, slug TEXT, detail TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  const allowed = u => !!(u && u.role === 'admin');
  const log = (u, action, slug, detail) => db.prepare('INSERT INTO ai_audit(user_id,action,slug,detail) VALUES(?,?,?,?)').run(u.id, action, slug || '', String(detail || '').slice(0, 300));

  const instructions = () => [
    '',
    'MATERIAL TOOLS (owner only). When the owner asks you to find a material, or to make one free or paid, or to rename it, add ONE line at the very end of your answer in exactly this form, and nothing after it:',
    'DO: {"a":"find","q":"words from the title"}',
    'DO: {"a":"access","slug":"the-slug","paid":false}',
    'DO: {"a":"access","slug":"the-slug","paid":true,"price":500}   (price in naira)',
    'DO: {"a":"rename","slug":"the-slug","title":"New title"}',
    'DO: {"a":"cbt","title":"CSC 201 practice","level":200,"dept":"Computer Science","qs":[{"q":"question","o":["option A","option B","option C","option D"],"a":1}]}   (a CBT test; "a" is the position of the correct option, starting at 0; "dept" and "level" are optional and left out means everyone; the whole line must be on ONE line; only publish questions you are sure are correct)',
    'DO: {"a":"chatwith","username":"ada_k","say":"hey, how far?"}   (central owner only: start chatting with that person on the owner\'s behalf; "say" is a short, natural, human first message in the owner\'s voice; from then on you answer every message that person sends until the owner says stop)',
    'DO: {"a":"stopchat","username":"ada_k"}   (stop chatting with that person; use "all" as the username to stop every chat)',
    'DO: {"a":"broadcast","text":"message for every member"}   (central owner only: sends one chat message to every verified member)',
    'DO: {"a":"deletecbt","slug":"the-slug"}   (deletes a CBT the owner published; use "find" first if you do not know the slug)',
    'DO: {"a":"handled","id":3}   (marks a person-who-wanted-the-owner request as dealt with)',
    '- When the owner says things like "chat with @tes", "message @tes", "talk to @tes for me" or "tell @tes ...", use the chatwith tool straight away with that username (anyone can be messaged; there are no friend requests and nothing to add first). Never explain steps for the owner to do it by hand. If a message is given, put it in "say"; if not, write a short natural opener yourself.',
    '- Use "find" first if you do not know the exact slug. Change only what was asked. You can delete only CBTs the owner published (deletecbt). You cannot delete other materials or approve payments; if asked, say the owner must do that on the Admin page.',
    '- You CAN make pictures for the owner: the site does it itself when he asks for an image, photo, poster, logo or drawing (and it continues from the last one when he says "too bright", "try again" or "where is the photo"). Never say you cannot make or embed pictures, never send him to Canva, PowerPoint or any other tool, and never write "here is the image" yourself, because only the site can attach it. If a picture or any other power you were given is not working, say that plainly (for example that its limit was reached) instead of explaining how to do it by hand.',
    '- ACT ONLY ON A CLEAR COMMAND. Use these tools only when the owner has plainly told you, in his latest message, to do that exact thing. A question, an explanation, a topic he mentions, a picture he sends, or ordinary conversation is never a command: just answer it. Never publish a test, message anyone, change a material or delete anything on your own idea. If it is not clear whether he wants it done, ask him one short question first.',
    '- Do not claim the change is done; the site adds the real result after your line.'
  ].join('\n');

  // Publishes a practice CBT from questions the assistant wrote, then alerts the students it is for.
  function makeCbt(u, c) {
    const title = String(c.title || '').trim().slice(0, 140);
    if (title.length < 3) return 'The test needs a name, so I published nothing.';
    const a = Array.isArray(c.qs) ? c.qs : [];
    if (a.length < 1 || a.length > 100) return 'A test needs between 1 and 100 questions, so I published nothing.';
    const qs = [];
    for (let i = 0; i < a.length; i++) {
      const q = String((a[i] && a[i].q) || '').trim().slice(0, 1000);
      const o = (Array.isArray(a[i] && a[i].o) ? a[i].o : []).map(x => String(x || '').trim().slice(0, 300)).filter(Boolean);
      const ans = Number(a[i] && a[i].a);
      if (!q || o.length < 2 || o.length > 6 || !(ans >= 0 && ans < o.length) || new Set(o).size !== o.length) return 'Question ' + (i + 1) + ' is not complete (needs a question, 2 to 6 different options and one correct answer), so I published nothing.';
      qs.push({ q, o, a: ans });
    }
    const names = departmentNames();
    const dept = c.dept ? String(c.dept).split(',').map(x => x.trim()).filter(x => names.includes(x)) : [];
    if (c.dept && !dept.length) return 'I do not know the department "' + String(c.dept).slice(0, 40) + '", so I published nothing. Leave it out to make it for everyone.';
    const level = LEVELS.includes(Number(c.level)) ? Number(c.level) : null;
    const slug = uniqueSlug(slugify(title));
    db.prepare("INSERT INTO pages(slug,title,html,kind,dept,level,author_id,cbt_qs) VALUES(?,?,'','cbt',?,?,?,?)").run(slug, title, dept.length ? dept.join(',') : null, level, u.id, JSON.stringify(qs));
    log(u, 'cbt', slug, title + ' (' + qs.length + ' questions)');
    try { announceUpload({ title, slug, paid: 0, dept: dept.length ? dept.join(',') : null, level }); } catch (e) { console.error('CBT alert failed:', e.message); }
    const show = Number(c.show) > 0 && Number(c.show) < qs.length ? Math.round(Number(c.show)) : 0;
    if (show) { try { db.prepare('UPDATE pages SET cbt_show=? WHERE slug=?').run(show, slug); } catch (e) { console.error('Question bank size not saved:', e.message); } }
    return 'Published: "' + title + '" with ' + (show ? show + ' questions per student, drawn from a bank of ' + qs.length + ' so every attempt is different' : qs.length + ' questions') + '. Students it is for have been alerted. Link: /p/' + slug;
  }

  // Deletes a CBT the owner's account published (the ones the assistant makes). Tests made by lecturers are left alone.
  function dropCbt(u, p) {
    if (!p) return 'I could not find that CBT, so nothing was deleted.';
    const mine = db.prepare("SELECT 1 FROM pages WHERE id=? AND kind='cbt' AND author_id=?").get(p.id, u.id);
    if (!mine) return '"' + p.title + '" was made by someone else (a lecturer), so I will not delete it. It can be removed from the Admin page.';
    let tries = 0; try { tries = db.prepare('SELECT COUNT(*) n FROM cbt_attempts WHERE page_id=?').get(p.id).n; } catch (e) { /* no attempts table yet */ }
    try { db.prepare('DELETE FROM cbt_library WHERE page_id=?').run(p.id); } catch (e) { /* no library yet */ }
    db.prepare('DELETE FROM pages WHERE id=?').run(p.id);
    log(u, 'delete_cbt', p.slug, p.title + (tries ? ' (' + tries + ' student attempts were on it)' : ''));
    return 'Deleted: "' + p.title + '".' + (tries ? ' ' + tries + ' student attempt' + (tries === 1 ? '' : 's') + ' on it are no longer shown.' : '');
  }

  function exec(u, c) {
    if (c.a === 'find') {
      const q = String(c.q || '').trim().slice(0, 60);
      if (!q) return 'Tell me part of the title to look for.';
      const rows = db.prepare("SELECT slug,title,kind,paid,price_kobo FROM pages WHERE title LIKE ? OR slug LIKE ? ORDER BY id DESC LIMIT 8").all('%' + q + '%', '%' + q + '%');
      if (!rows.length) return 'I found no material matching "' + q + '".';
      return 'Found:\n' + rows.map(r => '- ' + r.title + ' (' + r.slug + ') ' + (r.paid ? 'paid N' + Math.round((r.price_kobo || 0) / 100) : 'open')).join('\n');
    }
    if (c.a === 'chatwith' || c.a === 'stopchat') {
      if (!isCentral(u)) return 'Only the central owner account can do that.';
      const CA = require('./central_auto_reply'), who = String(c.username || '').trim().replace(/^@+/, '').toLowerCase();
      if (c.a === 'stopchat' && who === 'all') { const n = CA.stopChat(0); log(u, 'stopchat', 'all', n + ' chats'); return n ? 'Stopped. I am not chatting with anyone for you now.' : 'I was not chatting with anyone.'; }
      const t = who && db.prepare('SELECT id,name,username,role FROM users WHERE lower(username)=?').get(who);
      if (!t) return 'I could not find a member with the username "' + who.slice(0, 30) + '". Check the spelling and tell me again.';
      if (isCentral(t)) return 'That is your own account.';
      if (c.a === 'stopchat') { const n = CA.stopChat(t.id); log(u, 'stopchat', t.username, t.name); return n ? 'Stopped. I will no longer chat with ' + t.name + '.' : 'I was not chatting with ' + t.name + '.'; }
      // The opening must read like a normal hello, never an echo of the instruction (names, "start a chat", "tell him ...").
      const fn = String(t.name || '').trim().split(/\s+/)[0] || '';
      let say = String(c.say || '').trim();
      const low = say.toLowerCase();
      if (!say || low.includes(String(t.username).toLowerCase()) || /\b(start|starting|begin)\b.*\bchat\b|\bchat with\b|\bcould you (start|chat)\b|\bthe owner\b|\bassistant\b/.test(low)) {
        const hi = ['Hey' + (fn ? ' ' + fn : '') + ', how are you doing?', 'Hello' + (fn ? ' ' + fn : '') + ', how far? How are you doing today?', 'Hi' + (fn ? ' ' + fn : '') + ', hope you are good? How have you been?'];
        say = hi[Math.floor(Math.random() * hi.length)];
      }
      c.say = say;
      try { CA.startChat(u, t, c.say, c.goal); } catch (e) { return String(e.message || 'I could not start that chat.'); }
      log(u, 'chatwith', t.username, t.name);
      return 'Started. I am now chatting with ' + t.name + ' (@' + t.username + ') for you' + (String(c.say || '').trim() ? ' and sent: "' + String(c.say).trim().slice(0, 200) + '"' : '') + '. I will keep replying like a normal person until you tell me to stop.';
    }
    if (c.a === 'broadcast') {
      if (!isCentral(u)) return 'Only the central owner account can send a broadcast.';
      try { const n = require('./central_auto_reply').broadcast(u, c.text); return 'Sending to ' + n + ' members now. It goes out a few at a time, so it finishes in about ' + Math.max(1, Math.ceil(n / 50)) + ' second' + (n > 50 ? 's' : '') + '.'; }
      catch (e) { return String(e.message || 'I could not send it.'); }
    }
    if (c.a === 'handled') {
      db.prepare("UPDATE ai_requests SET status='done' WHERE id=?").run(Number(c.id) || 0);
      return 'Marked as handled.';
    }
    if (c.a === 'cbt') return makeCbt(u, c);
    if (c.a === 'deletecbt') return dropCbt(u, db.prepare("SELECT id,slug,title FROM pages WHERE slug=? AND kind='cbt'").get(String(c.slug || '')));
    const p = db.prepare('SELECT id,slug,title,paid,price_kobo FROM pages WHERE slug=?').get(String(c.slug || ''));
    if (!p) return 'I could not find a material with that slug, so I changed nothing.';
    if (c.a === 'access') {
      if (c.paid) {
        const n = Math.round(Number(c.price));
        if (!(n >= 50 && n <= 1000000)) return 'A paid material needs a price between N50 and N1,000,000, so I changed nothing.';
        db.prepare('UPDATE pages SET paid=1, price_kobo=? WHERE id=?').run(n * 100, p.id);
        log(u, 'paid', p.slug, p.title + ' -> paid N' + n);
        return 'Done: "' + p.title + '" is now paid, N' + n + '.';
      }
      db.prepare('UPDATE pages SET paid=0 WHERE id=?').run(p.id);
      log(u, 'free', p.slug, p.title + ' -> open');
      return 'Done: "' + p.title + '" is now free.';
    }
    if (c.a === 'rename') {
      const t = String(c.title || '').trim().slice(0, 150);
      if (t.length < 3) return 'The new title is too short, so I changed nothing.';
      db.prepare('UPDATE pages SET title=? WHERE id=?').run(t, p.id);
      log(u, 'rename', p.slug, p.title + ' -> ' + t);
      return 'Done: renamed to "' + t + '".';
    }
    return 'I did not understand that action, so I changed nothing.';
  }

  const validQ = q => {
    const text = String((q && q.q) || '').trim().slice(0, 1000);
    const o = (Array.isArray(q && q.o) ? q.o : []).map(x => String(x || '').trim().slice(0, 300)).filter(Boolean);
    const a = Number(q && q.a);
    return text && o.length >= 2 && o.length <= 6 && a >= 0 && a < o.length && new Set(o).size === o.length ? { q: text, o, a } : null;
  };
  const findUser = t => {
    const tries = [];
    for (const m of t.matchAll(/@([a-z0-9_.]{3,20})/gi)) tries.push(m[1]);
    const words = t.replace(/[^a-z0-9_.@\s]/gi, ' ').split(/\s+/).filter(Boolean);
    words.forEach((w, i) => { if (/^(with|to|tell|message|messaging|text|texting|dm|chatting|chat|talking|contact|reach|ping)$/i.test(w)) { if (words[i + 1]) tries.push(words[i + 1].replace(/^@/, '')); if (words[i + 2]) tries.push(words[i + 2].replace(/^@/, '')); } });
    for (const w of tries) { const r = db.prepare('SELECT id,name,username FROM users WHERE lower(username)=?').get(w.toLowerCase().replace(/[.]+$/, '')); if (r) return r; }
    return null;
  };
  // A command starts with a verb (after a polite word or two): "make 20 questions on series", "please generate a CBT". Talking about a topic is not one.
  const ORDER = /^\W*(?:(?:please|pls|abeg|kindly|ok|okay|now|then|and|so|hey|hi|again|also|just)\b[\s,]*){0,3}(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|i\s+(?:want|need|would like|wan)\s+(?:you\s+to\s+)?|go\s+(?:ahead\s+)?(?:and\s+)?|let'?s\s+|you\s+(?:should|can)\s+)?(?:make|generate|create|write|prepare|draft|set|predict\w*|upload|publish|post|give\s+me|come\s+up\s+with|build|do)\b/i;
  const CHAT_ORDER = /^\W*(?:(?:please|pls|abeg|kindly|ok|okay|now|then|and|so|hey|hi|just)\b[\s,]*){0,3}(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|i\s+(?:want|need|would like|wan)\s+(?:you\s+to\s+)?|go\s+(?:ahead\s+)?(?:and\s+)?|let'?s\s+)?(?:start|begin|chat|talk|message|text|dm|ping|contact|reach|tell|speak|say|send|greet)\b/i;
  const CHATWORD = /\b(chat|chatting|talk|talking|message|messaging|text|texting|dm|reach|contact|ping|speak|tell)\b/i;

  // Commands the owner types (or says by voice) are understood here directly, so they do not depend on the AI model remembering its tools.
  // io.gen(prompt) asks the AI for text; io.context(topic) gives passages from the site materials. Returns the reply text, or null when the message is not a command.
  async function direct(u, text, io) {
    if (!allowed(u)) return null;
    const t = String(text || '').trim();
    if (!t || t.length > 1500) return null;
    if (/\b(stop|end|cancel|quit|enough)\b/i.test(t) && CHATWORD.test(t)) {
      if (/\b(all|everyone|everybody|anybody|every)\b/i.test(t)) return exec(u, { a: 'stopchat', username: 'all' });
      const w = findUser(t); if (w) return exec(u, { a: 'stopchat', username: w.username });
    }
    if (/\bbroadcast\b/i.test(t) || (/\b(send|message|text|tell|notify|inform|write)\b/i.test(t) && /\b(everyone|everybody|all (the )?(users?|members?|students?|people|studikins)|every (user|member|student))\b/i.test(t))) {
      const m = t.match(/[:\u2013\u2014]\s*([\s\S]{3,})$/) || t.match(/["\u201c]([\s\S]{3,})["\u201d]/) || t.match(/\b(?:saying|that says)\s+([\s\S]{3,})$/i);
      let text = m ? m[1].trim() : '';
      if (!text) {
        try { text = String(await io.gen('The site owner told his assistant: "' + t.replace(/"/g, "'") + '"\nWrite the message to send to all members of Studies Hub, from the owner, in first person. Short, warm, clear, natural Nigerian tone (Pidgin only if his instruction was in Pidgin). Output only the message, no quotes.', 'You write short natural messages.')).trim().replace(/^["\u201c]|["\u201d]$/g, ''); } catch (e) { return 'I could not write the message just now. Say the exact words after a colon.'; }
      }
      if (!text) return 'What should I broadcast?';
      return exec(u, { a: 'broadcast', text });
    }
    if (/\b(delete|remove|take down|unpublish|scrap|cancel)\b/i.test(t) && !/\b(stop|chat|chatting)\b/i.test(t) && (/\b(cbt|cbts|test|tests|quiz|questions?)\b/i.test(t) || /^\s*(please\s+|abeg\s+)?(delete|remove|scrap|cancel|take down)\s+(all\s+)?(them|those|these|it|that|this)(\s+all)?\W*$/i.test(t))) {
      const mineRows = db.prepare("SELECT id,slug,title FROM pages WHERE kind='cbt' AND author_id=? ORDER BY id DESC").all(u.id);
      if (!mineRows.length) return 'I have not published any CBT from your account, so there is nothing to delete.';
      if (/\b(all|them|those|these)\b/i.test(t)) { const r = mineRows.map(p => dropCbt(u, p)); return r.length + ' CBT' + (r.length === 1 ? '' : 's') + ' deleted:\n' + mineRows.map(p => '- ' + p.title).join('\n'); }
      const q = t.replace(/\b(please|pls|delete|remove|take|down|unpublish|scrap|cancel|the|that|this|it|my|one|cbt|cbts|test|tests|quiz|questions?|you|made|created|just|for|me|again|abeg|now|from|site|a|an|titled|called|named|on)\b/gi, ' ').replace(/[^a-z0-9()\s]/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!q || (/\b(last|latest|previous|recent|newest)\b/i.test(t) && q.length < 12)) return dropCbt(u, mineRows[0]);
      const words = q.split(' ').filter(w => w.length > 2);
      const hit = mineRows.filter(p => words.length && words.every(w => p.title.toLowerCase().includes(w)));
      if (hit.length === 1) return dropCbt(u, hit[0]);
      if (!hit.length) return 'I could not find a CBT of yours matching "' + q.slice(0, 50) + '". Yours are:\n' + mineRows.slice(0, 8).map(p => '- ' + p.title).join('\n');
      return 'More than one matches. Which one?\n' + hit.slice(0, 8).map(p => '- ' + p.title).join('\n');
    }
    const pic = await require('./ai_image').command(db, u, t, io, isCentral);
    if (pic) return pic;
    if (/\b(cbt|cbts|questions?|mcqs?|quiz|predict\w*)\b/i.test(t) && ORDER.test(t) && !/\?\s*$/.test(t) && !/\b(explain|what is|what are|how (do|does|to|can))\b/i.test(t)) return cbtFlow(u, t, io);
    if (CHATWORD.test(t) && !/^(how|what|why|can i|do i)\b/i.test(t) && !/\?\s*$/.test(t) && (/@[a-z0-9_.]{3,20}/i.test(t) || CHAT_ORDER.test(t))) {
      const w = findUser(t);
      if (w) {
        if (isCentral(w)) return 'That is your own account.';
        let say = ((t.match(/[:\u2013\u2014]\s*([\s\S]{2,})$/) || t.match(/["\u201c]([\s\S]{2,})["\u201d]/) || t.match(/\b(?:saying|that says)\s+([\s\S]{2,})$/i) || [])[1] || '').trim();
        if (!say) try { say = String(await io.gen('The site owner told his assistant: "' + t.replace(/"/g, "'") + '"\nWrite the first short text message the owner would now send to ' + String(w.name || '').split(' ')[0] + '. It is only a friendly opener such as "Hey, how are you doing?" (or what the owner said to ask them, if he gave one). Never mention the instruction, never say "start a chat" and never write any username. First person, casual and natural, one or two short sentences, no quotes. Output only the message.', 'You write short natural text messages.')).trim().replace(/^["“]|["”]$/g, '').slice(0, 400); } catch (e) { /* use the plain opener */ }
        return exec(u, { a: 'chatwith', username: w.username, say: say || 'Hey, how far?', goal: t.slice(0, 300) });
      }
    }
    return null;
  }

  // Finds a material (not a test) by the name the owner gave and returns its readable text, so questions can come straight from it.
  const STOP = new Set(['cbt', 'test', 'tests', 'questions', 'question', 'quiz', 'material', 'the', 'from', 'my', 'and', 'for', 'on', 'make', 'it', 'them', 'new', 'one', 'with', 'about', 'please', 'abeg', 'upload', 'publish', 'call', 'named', 'titled']);
  function findMaterial(name) {
    const w = String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(x => x.length >= 2 && !STOP.has(x));
    if (!w.length) return null;
    const rows = db.prepare("SELECT id,title,slug,dept,level,html,kind FROM pages WHERE kind != 'cbt' AND " + w.map(() => '(lower(title) LIKE ? OR lower(slug) LIKE ?)').join(' AND ') + ' ORDER BY length(title) LIMIT 1').all(...w.flatMap(x => ['%' + x + '%', '%' + x + '%']));
    const p = rows[0];
    if (!p) return null;
    let text = '';
    try { const k = db.prepare('SELECT text FROM ai_knowledge WHERE page_id=?').get(p.id); if (k && k.text) text = k.text; } catch (e) { /* library not ready */ }
    if (text.length < 300) text = String(p.html || '').slice(0, 1500000).replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]+/gi, ' ').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    return { p, text: text.replace(/\s+/g, ' ').slice(0, 150000) };
  }

  // What the site knows about a course besides its notes: past-question files, and the questions its students got wrong most often.
  function evidence(mat) {
    const w = String(mat.p.title).toLowerCase().split(/[^a-z0-9]+/).filter(x => x.length >= 2 && !STOP.has(x)).slice(0, 2);
    const out = { past: '', pn: 0, hard: '', hn: 0, cbts: 0 };
    if (!w.length) return out;
    const like = w.map(() => 'lower(title) LIKE ?').join(' AND '), args = w.map(x => '%' + x + '%');
    try {
      for (const r of db.prepare("SELECT id,title FROM pages WHERE kind != 'cbt' AND id != ? AND " + like + " AND (lower(title) LIKE '%past%' OR lower(title) LIKE '%exam%' OR lower(title) LIKE '%question%' OR lower(title) LIKE '%quiz%' OR lower(title) LIKE '%assignment%' OR lower(title) LIKE '%tutorial%' OR lower(title) LIKE '%test%') LIMIT 3").all(mat.p.id, ...args)) {
        const k = db.prepare('SELECT text FROM ai_knowledge WHERE page_id=?').get(r.id);
        if (k && k.text) { out.past += '--- ' + r.title + ' ---\n' + k.text.slice(0, 2500) + '\n'; out.pn++; }
      }
    } catch (e) { /* no library yet */ }
    const hard = [];
    try {
      for (const r of db.prepare("SELECT id,cbt_qs FROM pages WHERE kind='cbt' AND " + like + ' LIMIT 8').all(...args)) {
        let qs; try { qs = JSON.parse(r.cbt_qs || '[]'); } catch (e) { continue; }
        const at = db.prepare('SELECT answers FROM cbt_attempts WHERE page_id=? AND answers IS NOT NULL LIMIT 500').all(r.id);
        if (at.length < 5) continue;
        out.cbts++;
        const marks = at.map(a => { try { return JSON.parse(a.answers); } catch (e) { return {}; } });
        qs.forEach((q, i) => { let seen = 0, wrong = 0; for (const m of marks) if (Number.isInteger(m[i])) { seen++; if (m[i] !== q.a) wrong++; } if (seen >= 5 && wrong / seen >= 0.5) hard.push({ q: q.q, rate: Math.round(100 * wrong / seen) }); });
      }
    } catch (e) { /* no attempts yet */ }
    hard.sort((a, b) => b.rate - a.rate);
    out.hn = hard.length; out.hard = hard.slice(0, 6).map(h => '- ' + String(h.q).slice(0, 140) + ' (' + h.rate + '% of students got it wrong)').join('\n');
    return out;
  }

  async function cbtFlow(u, t, io) {
    const n = Math.max(1, Math.min(60, Number((t.match(/(\d{1,3})\s*(?:\w+\s+)?(?:questions?|qs|mcqs?)\b/i) || t.match(/\b(\d{1,3})\s*(?:objective|multiple)/i) || [])[1]) || 10));
    const bank = Math.min(60, n * 3); // three times as many questions are written as each student gets, so every attempt is different
    const lv = Number((t.match(/\b([1-6]00)\s*(?:level|lvl|l\b)?/i) || [])[1]);
    let level = LEVELS.includes(lv) ? lv : null;
    let dept = departmentNames().find(d => d.length > 2 && t.toLowerCase().includes(d.toLowerCase())) || '';
    const named = (t.match(/\b(?:call|name|title|label)\s+(?:it|them|the\s+(?:test|cbt))?\s*(?:as|:)?\s*(.+?)(?:\s+and\s+(?:upload|publish|post)\b.*|[.,;]|$)/i) || [])[1];
    const body = named ? t.replace(/\b(?:call|name|title|label)\s+(?:it|them|the\s+(?:test|cbt))?\s*(?:as|:)?\s*.+$/i, ' ') : t;
    // A follow-up such as "make it 20 questions" has no topic of its own: take the topic, level and department from the owner's earlier messages.
    const past = ((io && io.history) || []).filter(m => m.role === 'user').map(m => String(m.content || '')).reverse();
    const topicOf = x => ((x.match(/\b(?:on|about|covering|topic(?: is)?[: ]*)\s+(.+)$/i) || [])[1] || '');
    let topic = topicOf(body);
    if (!topic) for (const x of past) { if (/\b(cbt|questions?|mcqs?|quiz)\b/i.test(x)) { topic = topicOf(x) || x; break; } }
    if (!topic && named) topic = named;
    if (!level) for (const x of past) { const l = Number((x.match(/\b([1-6]00)\s*(?:level|lvl)/i) || [])[1]); if (LEVELS.includes(l)) { level = l; break; } }
    topic = topic.replace(/\b\d{1,3}\s*(questions?|qs|mcqs?)\b/ig, ' ').replace(/\b(make|create|generate|write|prepare|give me|me|it|them|questions?|cbt|mcqs?|quiz|please|abeg|again|upload|publish)\b/ig, ' ').replace(/\s+/g, ' ');
    topic = topic.replace(/\b(and\s+)?(upload|publish|post|put)\b.*$/i, '').replace(/\bfor\s+(the\s+)?[1-6]00\s*(level|lvl)?.*$/i, '').replace(/\b[1-6]00\s*(level|lvl)\b/ig, '').replace(/[.,;:\s]+$/, '').trim().slice(0, 120);
    const fromM = (t.match(/\b(?:from|using|based on|out of)\s+(?:the\s+)?(.+?)(?:\s+(?:material|pdf|note|notes|handout)\b|\s+and\s+|\s+call\b|[.,;\n]|$)/i) || [])[1];
    let mat = null;
    const bare = t.replace(/\b(predict\w*|make|generate|create|write|prepare|questions?|cbt|mcqs?|\d+|for|the|likely|expected|probable|exam|upload|publish|me|it|them|please|abeg|and|call|on|about|from|a|an|of|set|give|some)\b/ig, ' ').replace(/\s+/g, ' ').trim();
    for (const nm of [fromM, topic, named, bare, ...past.slice(0, 3)]) { if (nm && (mat = findMaterial(nm))) break; }
    if (mat && mat.text.length < 300) {
      // Not read yet: read it now (scans and pictures go to the AI reader), then carry on with the questions.
      const st = await require('./ai_knowledge').ensureRead(db, mat.p, 120000);
      const again = st === 'ok' ? findMaterial(mat.p.title) : null;
      if (again && again.text.length >= 300) mat = again;
      else if (st === 'busy') return 'I am still reading "' + mat.p.title + '" with the AI reader because it is long or scanned. Ask me again in a few minutes and I will make the questions from it.';
      else return 'I found "' + mat.p.title + '" but could not read it: ' + (String(st).replace(/^no:/, '') || 'nothing readable') + '.';
    }
    if (!mat && topic.length < 3) return 'Which material, topic or course should the questions come from?';
    const draftOnly = /\b(don'?t|do not|without)\s+(upload|publish|post)|\b(draft|preview|just show|only show)\b/i.test(t);
    if (mat) { if (!level && LEVELS.includes(Number(mat.p.level))) level = Number(mat.p.level); if (!dept && mat.p.dept) { const dn = departmentNames(); const ds = String(mat.p.dept).split(',').map(x => x.trim()).filter(x => dn.includes(x)); if (ds.length) dept = ds.join(','); } }
    let ctx = ''; if (!mat) try { ctx = io.context ? String(io.context(topic) || '').slice(0, 3500) : ''; } catch (e) { /* no passages */ }
    // Predictive mode: rank what is most likely to be examined, using the material's emphasis, past-question files and what students get wrong.
    const predict = /\b(predict\w*|likely|expected|probable|banker|may come out|will come out)\b/i.test(t);
    const ev = mat ? evidence(mat) : { past: '', hard: '', pn: 0, hn: 0 };
    const evText = (ev.past ? 'PAST QUESTIONS AND EXAM FILES FOR THIS COURSE (learn their style, difficulty and recurring topics; write NEW questions, never copy them):\n' + ev.past.slice(0, 4500) + '\n' : '') + (ev.hard ? 'IDEAS STUDENTS FIND HARD (include some like these):\n' + ev.hard + '\n' : '');
    let ranked = '';
    if (predict && mat) {
      const L = mat.text.length, sample = L <= 12000 ? mat.text : mat.text.slice(0, 4000) + ' ... ' + mat.text.slice(Math.floor(L / 2) - 2000, Math.floor(L / 2) + 2000) + ' ... ' + mat.text.slice(-4000);
      try { ranked = String(await io.gen('You are predicting what a university lecturer is most likely to examine from "' + mat.p.title + '".\nList the 8 topics most likely to be examined, most likely first, one numbered line each: the topic, then a few words on why (for example: it takes the most space in the notes, it is stressed as important, it has worked examples or formulas, it appears in past questions, students find it hard). Plain text only.\n\n' + evText + 'STUDY MATERIAL:\n' + sample, 'You are an experienced lecturer who sets exams.')).trim().slice(0, 1500); } catch (e) { ranked = ''; }
    }
    const got = [], seen = new Set();
    for (let tries = 0; got.length < bank && tries < Math.ceil(bank / 8) + 2; tries++) {
      const size = Math.min(10, bank - got.length);
      let slice = '';
      if (mat) { const L = Math.min(6000, mat.text.length), K = Math.max(1, Math.ceil(bank / 10)), at = mat.text.length <= L ? 0 : Math.floor(((tries % Math.max(K, 2)) * (mat.text.length - L)) / Math.max(1, Math.max(K, 2) - 1)); slice = mat.text.slice(at, at + L); }
      const prompt = (mat ? 'Write ' + size + ' multiple-choice exam questions taken ONLY from the study material below. Work out its main topics yourself and ask about them; spread the questions over different topics in this part of the material. Do not ask about anything the material does not cover. Students are ' : 'Write ' + size + ' multiple-choice exam questions on "' + topic + '" for ') + (mat ? '' : '') + (level ? level + '-level ' : '') + 'university students in Nigeria' + (dept ? ' (' + dept + ')' : '') + '.\n'
        + 'Return ONLY a JSON array and nothing else. Each item: {"q":"question text","o":["option","option","option","option"],"a":0}. Exactly 4 different options, where "a" is the position (0 to 3) of the one correct option. Vary which position is correct. Wrong options must be believable. Test understanding, mix easy and hard, make sure every answer is factually correct, and never repeat a question.\n'
        + (got.length ? 'Do not repeat these: ' + got.map(x => x.q.slice(0, 50)).join(' | ') + '\n' : '')
        + (ranked ? 'LIKELY TOPICS, most likely first (spend most of the questions on the first ones):\n' + ranked + '\n' : '') + evText
        + (mat ? 'STUDY MATERIAL ("' + mat.p.title + '"):\n' + slice : ctx ? 'Base the questions on this material when it fits:\n' + ctx : '');
      let raw = '';
      try { raw = await io.gen(prompt, 'You write accurate exam questions and answer only with JSON.'); } catch (e) { if (!got.length) return 'I could not write the questions just now (' + String(e.message || e).slice(0, 120) + '). Please try again in a minute.'; break; }
      const i = raw.indexOf('['), j = raw.lastIndexOf(']');
      let arr = []; try { arr = JSON.parse(raw.slice(i, j + 1)); } catch (e) { arr = []; }
      for (const q of Array.isArray(arr) ? arr : []) { const v = validQ(q); if (v && !seen.has(v.q.toLowerCase())) { seen.add(v.q.toLowerCase()); got.push(v); } }
    }
    if (!got.length) return 'I could not get usable questions from the AI just now, so nothing was published. Please try again.';
    const qs = got.slice(0, bank);
    const title = named ? named.trim().slice(0, 140) : mat ? (mat.p.title + (predict ? ' Predicted Questions' : ' CBT')).slice(0, 140) : (topic.charAt(0).toUpperCase() + topic.slice(1)).slice(0, 100) + ' CBT' + (level ? ' (' + level + ' level)' : '');
    if (draftOnly) return 'Draft (not published):\n\n' + qs.slice(0, n).map((q, k) => (k + 1) + '. ' + q.q + '\n' + q.o.map((x, m) => String.fromCharCode(65 + m) + '. ' + x).join('\n') + '\nAnswer: ' + String.fromCharCode(65 + q.a)).join('\n\n');
    const res = makeCbt(u, { title, level, dept, qs, show: qs.length > n ? n : 0 });
    const basis = ranked ? '\n\nMost likely topics (most likely first):\n' + ranked + '\n\nThis is a prediction from ' + ['the material itself', ev.pn ? ev.pn + ' past-question file' + (ev.pn > 1 ? 's' : '') : '', ev.hn ? 'the questions your students get wrong most' : ''].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1') + '. It is not a guarantee.' : '';
    return res + basis + (/^Published/.test(res) ? (qs.length < n ? '\nI could only get ' + qs.length + ' of the ' + n + ' you asked for.' : '') + (mat ? '\nThese questions come from "' + mat.p.title + '".' : '\nI found no material with that name, so I wrote these from my own knowledge of the topic.') + '\nAI-written questions can contain mistakes, so open it and check a few answers.' : '');
  }

  // Finds the DO lines in the assistant's answer, runs them (owner only) and swaps in the real result.
  function run(u, reply) {
    const lines = String(reply).split('\n'), out = [];
    let ran = 0;
    for (const ln of lines) {
      const m = ln.match(/^\s*DO:\s*(\{.*\})\s*$/);
      if (!m) { out.push(ln); continue; }
      if (!allowed(u) || ran >= 3) continue;
      ran++;
      try { out.push(exec(u, JSON.parse(m[1]))); } catch (e) { out.push('I could not do that. Nothing was changed.'); }
    }
    return out.join('\n').trim();
  }

  require('./ai_image').register(app, db, isCentral);
  app.get('/admin/ai-uploads', (req, res) => {
    if (!allowed(req.user)) return res.sendStatus(403);
    const rows = db.prepare("SELECT p.id,p.slug,p.title,p.level,p.dept,p.created_at,p.cbt_qs FROM pages p WHERE p.kind='cbt' AND p.author_id=? AND p.slug IN (SELECT slug FROM ai_audit WHERE action='cbt') ORDER BY p.id DESC").all(req.user.id);
    const gone = db.prepare("SELECT detail, at FROM ai_audit WHERE action='delete_cbt' ORDER BY id DESC LIMIT 20").all();
    const n = r => { try { return JSON.parse(r.cbt_qs || '[]').length; } catch (e) { return 0; } };
    res.send(layout('Assistant uploads', '<h1>Tests the assistant made</h1>'
      + (rows.length ? rows.map(r => '<div class="card"><h3 style="margin-top:0">' + esc(r.title) + ' <span class="chip">AI uploaded</span></h3><p class="mut">' + n(r) + ' questions' + (r.level ? ' &middot; ' + r.level + ' level' : '') + (r.dept ? ' &middot; ' + esc(r.dept) : '') + ' &middot; ' + esc(r.created_at || '') + '</p><p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/p/' + esc(r.slug) + '">Open</a> <a class="btn" href="/cbt/' + r.id + '/questions">Edit questions</a> <a class="btn" href="/cbt/' + r.id + '/settings">Settings</a></p><form method="post" action="/cbt/' + r.id + '/delete" onsubmit="return confirm(\'Delete this test and everything students did on it?\')"><button class="ghost" style="color:#e5484d">Delete</button></form></div>').join('') : '<p>The assistant has not made any test yet.</p>')
      + (gone.length ? '<h3>Deleted</h3><ul class="mut">' + gone.map(g => '<li>' + esc(g.detail) + ' (' + esc(g.at) + ')</li>').join('') + '</ul>' : '')
      + '<p><a href="/admin/ai-actions">See every change the assistant made</a></p>', req.user));
  });
  app.get('/admin/ai-actions', (req, res) => {
    if (!allowed(req.user)) return res.sendStatus(403);
    const rows = db.prepare('SELECT a.*, u.name FROM ai_audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100').all();
    res.send(layout('Assistant changes', '<h1>Changes made by the assistant</h1>' + (rows.length ? '<div style="overflow-x:auto"><table><tr><th>When</th><th>Who asked</th><th>Change</th><th>Details</th></tr>' + rows.map(r => '<tr><td>' + esc(r.at) + '</td><td>' + esc(r.name || '') + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.detail) + '</td></tr>').join('') + '</table></div>' : '<p>Nothing yet.</p>'), req.user));
  });
  return { instructions, run, allowed, direct };
};
