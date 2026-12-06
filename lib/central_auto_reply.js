// When someone messages the central (owner) account, the assistant answers for the owner.
// If the owner writes to that person himself, the assistant stays quiet for 12 hours in that chat.
let deps = null;
function setup(d) {
  deps = d;
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_auto_msgs(message_id INTEGER PRIMARY KEY, to_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  d.db.exec("CREATE TABLE IF NOT EXISTS ai_requests(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic TEXT, said TEXT, status TEXT DEFAULT 'open', at TEXT DEFAULT CURRENT_TIMESTAMP)");
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_typing(user_id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP)');
}

// Someone is typing to the owner: remember it (once every 10 minutes per person) so the status report can mention it.
function typed(u) {
  if (!deps) return;
  const r = deps.db.prepare("SELECT 1 FROM ai_typing WHERE user_id=? AND datetime(at) > datetime('now','-10 minutes')").get(u.id);
  if (!r) deps.db.prepare("INSERT INTO ai_typing(user_id,at) VALUES(?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET at=datetime('now')").run(u.id);
}

// What the owner's status report shows: people who asked to reach him, and people who were typing to him. Only the one message they sent to reach him, never other chats.
function digest() {
  if (!deps) return [];
  const { db } = deps, out = [];
  for (const r of db.prepare("SELECT r.id, r.topic, r.said, r.at, u.name FROM ai_requests r LEFT JOIN users u ON u.id=r.user_id WHERE r.status='open' ORDER BY r.id DESC LIMIT 10").all())
    out.push('#' + r.id + ' ' + (r.name || 'A member') + ' (' + r.at + ' UTC) wants to reach you about: ' + r.topic + '. They wrote: "' + String(r.said || '').slice(0, 200) + '"');
  for (const t of db.prepare("SELECT t.at, u.name FROM ai_typing t LEFT JOIN users u ON u.id=t.user_id WHERE datetime(t.at) > datetime('now','-24 hours') ORDER BY t.at DESC LIMIT 5").all())
    out.push((t.name || 'Someone') + ' was typing to you at ' + t.at + ' UTC (no message was sent)');
  return out;
}

// Called after a normal one-to-one text message has been saved. helpers come from the messages route.
function fire(sender, target, text, helpers) {
  try {
    if (!deps || process.env.AUTO_REPLY_OFF || !target || target.group_id || !target.recipient_id || target.recipient_id === sender.id) return;
    const { db, ai, isCentral } = deps;
    const owner = db.prepare('SELECT * FROM users WHERE id=?').get(target.recipient_id);
    if (!owner || !isCentral(owner) || isCentral(sender)) return;
    // The owner wrote to this person by hand recently: leave the chat to him.
    const manual = db.prepare("SELECT 1 FROM messages WHERE sender_id=? AND recipient_id=? AND group_id IS NULL AND datetime(created_at) > datetime('now','-12 hours') AND id NOT IN (SELECT message_id FROM ai_auto_msgs) LIMIT 1").get(owner.id, sender.id);
    if (manual) return;
    const recent = db.prepare("SELECT COUNT(*) n FROM ai_auto_msgs WHERE to_id=? AND datetime(at) > datetime('now','-1 hour')").get(sender.id).n;
    if (recent >= 20) return;
    const first = !db.prepare("SELECT 1 FROM ai_auto_msgs WHERE to_id=? AND datetime(at) > datetime('now','-24 hours') LIMIT 1").get(sender.id);
    const persona = 'You are answering a direct chat message sent to the owner of Studies Hub, because he is not replying himself. Answer helpfully and briefly in plain text.'
      + (first ? ' Start with: "Hi, this is the Studies Hub assistant replying for the admin."' : '')
      + ' If the person wants to talk to the owner himself, has a complaint, a payment or account problem, or a personal or social issue that needs the owner, add as the very last line: NOTE: {"topic":"six words or fewer on what it is about"} (nothing else after it). Otherwise add no NOTE line.'
      + ' Never claim to be the owner in person. Do not promise refunds, approvals, bans, prices or anything only the owner can decide; for those say the owner will see the message and reply himself.';
    setTimeout(async () => {
      try {
        let reply = await ai.chatReply(sender, text, -sender.id, persona);
        if (!reply || !reply.trim()) return;
        let note = null;
        reply = String(reply).split('\n').filter(l => { const m = l.match(/^\s*NOTE:\s*(\{.*\})\s*$/); if (m) { try { note = JSON.parse(m[1]); } catch (e) { /* ignore */ } return false; } return true; }).join('\n').trim();
        if (note && note.topic) {
          const topic = String(note.topic).slice(0, 80), said = String(text).slice(0, 300);
          db.prepare('INSERT INTO ai_requests(user_id,topic,said) VALUES(?,?,?)').run(sender.id, topic, said);
          try { deps.notify([owner.id], { title: (sender.name || 'Someone') + ' wants to reach you', body: topic, url: '/chat', tag: 'ai-request' }); } catch (e) { /* best effort */ }
        }
        if (!reply) return;
        const body = String(reply).slice(0, 2000);
        const enc = helpers.encryptMsg(body);
        const id = Number(db.prepare('INSERT INTO messages(sender_id,recipient_id,group_id,body_enc,iv) VALUES(?,?,NULL,?,?)').run(owner.id, sender.id, enc.body_enc, enc.iv).lastInsertRowid);
        db.prepare('INSERT OR IGNORE INTO ai_auto_msgs(message_id,to_id) VALUES(?,?)').run(id, sender.id);
        helpers.notifyNewMessage(owner, { recipient_id: sender.id, group_id: null }, body.slice(0, 120), id);
      } catch (e) { console.error('Auto reply failed:', e.message); }
    }, 2500);
  } catch (e) { console.error('Auto reply failed:', e.message); }
}

module.exports = { setup, fire, digest, typed };
