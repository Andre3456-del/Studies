// When someone messages the central (owner) account, the assistant answers for the owner.
// If the owner writes to that person himself, the assistant stays quiet for 12 hours in that chat.
let deps = null;
function setup(d) {
  deps = d;
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_auto_msgs(message_id INTEGER PRIMARY KEY, to_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP)');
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
      + ' Never claim to be the owner in person. Do not promise refunds, approvals, bans, prices or anything only the owner can decide; for those say the owner will see the message and reply himself.';
    setTimeout(async () => {
      try {
        const reply = await ai.chatReply(sender, text, -sender.id, persona);
        if (!reply || !reply.trim()) return;
        const body = String(reply).slice(0, 2000);
        const enc = helpers.encryptMsg(body);
        const id = Number(db.prepare('INSERT INTO messages(sender_id,recipient_id,group_id,body_enc,iv) VALUES(?,?,NULL,?,?)').run(owner.id, sender.id, enc.body_enc, enc.iv).lastInsertRowid);
        db.prepare('INSERT OR IGNORE INTO ai_auto_msgs(message_id,to_id) VALUES(?,?)').run(id, sender.id);
        helpers.notifyNewMessage(owner, { recipient_id: sender.id, group_id: null }, body.slice(0, 120), id);
      } catch (e) { console.error('Auto reply failed:', e.message); }
    }, 2500);
  } catch (e) { console.error('Auto reply failed:', e.message); }
}

module.exports = { setup, fire };
