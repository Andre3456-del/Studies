// When someone messages the central (owner) account, the assistant answers for the owner.
// If the owner writes to that person himself, the assistant stays quiet for 12 hours in that chat.
let deps = null, H = null;
const helpers = h => { H = h; };
function setup(d) {
  deps = d;
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_auto_msgs(message_id INTEGER PRIMARY KEY, to_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  d.db.exec("CREATE TABLE IF NOT EXISTS ai_requests(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic TEXT, said TEXT, status TEXT DEFAULT 'open', at TEXT DEFAULT CURRENT_TIMESTAMP)");
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_proxy(target_id INTEGER PRIMARY KEY, owner_id INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP)');
  try { d.db.exec('ALTER TABLE ai_proxy ADD COLUMN goal TEXT'); } catch (e) { /* already there */ }
  d.db.exec('CREATE TABLE IF NOT EXISTS ai_typing(user_id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP)');
}

// The owner tells the assistant (from the site or Telegram) to chat with a person until told to stop.
function startChat(owner, target, opening, goal) {
  if (!deps || !H) throw new Error('Chat is not ready yet. Try again in a minute.');
  const { db } = deps;
  db.prepare("INSERT INTO ai_proxy(target_id,owner_id,at,goal) VALUES(?,?,datetime('now'),?) ON CONFLICT(target_id) DO UPDATE SET owner_id=excluded.owner_id, at=datetime('now'), goal=excluded.goal").run(target.id, owner.id, String(goal || '').slice(0, 400));
  const body = String(opening || '').trim().slice(0, 500);
  if (!body) return;
  const enc = H.encryptMsg(body);
  const id = Number(db.prepare('INSERT INTO messages(sender_id,recipient_id,group_id,body_enc,iv) VALUES(?,?,NULL,?,?)').run(owner.id, target.id, enc.body_enc, enc.iv).lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO ai_auto_msgs(message_id,to_id) VALUES(?,?)').run(id, target.id);
  db.prepare('INSERT INTO ai_chat_log(user_id,role,content,created_at) VALUES(?,?,?,?)').run(-target.id, 'assistant', body, Date.now());
  H.notifyNewMessage(owner, { recipient_id: target.id, group_id: null }, body.slice(0, 120), id);
}
function stopChat(targetId) {
  if (!deps) return 0;
  return Number(targetId ? deps.db.prepare('DELETE FROM ai_proxy WHERE target_id=?').run(targetId).changes : deps.db.prepare('DELETE FROM ai_proxy').run().changes);
}
// Sends one message from the owner to every verified member (as a normal chat message, with a push), a few at a time so the site is not slowed down.
let casting = false;
function broadcast(owner, text) {
  if (!deps || !H) throw new Error('Chat is not ready yet. Try again in a minute.');
  const { db } = deps, body = String(text || '').trim().slice(0, 1500);
  if (body.length < 2) throw new Error('There is no message to send.');
  if (casting) throw new Error('A broadcast is still being sent. Wait for it to finish.');
  if (db.prepare("SELECT 1 FROM ai_audit WHERE action='broadcast' AND detail=? AND datetime(at) > datetime('now','-1 hour')").get(body.slice(0, 280))) throw new Error('That same broadcast was already sent in the last hour.');
  const ids = db.prepare('SELECT id FROM users WHERE verified=1 AND id != ?').all(owner.id).map(r => r.id);
  db.prepare('INSERT INTO ai_audit(user_id,action,slug,detail) VALUES(?,?,?,?)').run(owner.id, 'broadcast', '', body.slice(0, 280));
  casting = true;
  let i = 0;
  const step = () => {
    try {
      for (const to of ids.slice(i, i + 25)) {
        try {
          const enc = H.encryptMsg(body);
          const id = Number(db.prepare('INSERT INTO messages(sender_id,recipient_id,group_id,body_enc,iv) VALUES(?,?,NULL,?,?)').run(owner.id, to, enc.body_enc, enc.iv).lastInsertRowid);
          db.prepare('INSERT OR IGNORE INTO ai_auto_msgs(message_id,to_id) VALUES(?,?)').run(id, to);
          H.notifyNewMessage(owner, { recipient_id: to, group_id: null }, body.slice(0, 120), id);
        } catch (e) { console.error('Broadcast to one member failed:', e.message); }
      }
    } catch (e) { console.error('Broadcast step failed:', e.message); }
    i += 25;
    if (i < ids.length) setTimeout(step, 500); else casting = false;
  };
  setTimeout(step, 50);
  return ids.length;
}
const chattingWith = () => deps ? deps.db.prepare('SELECT p.target_id id, u.name, u.username FROM ai_proxy p JOIN users u ON u.id=p.target_id').all() : [];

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
function fire(sender, target, text, helpers, audio) {
  try {
    if (!deps || process.env.AUTO_REPLY_OFF || !target || target.group_id || !target.recipient_id || target.recipient_id === sender.id) return;
    const { db, ai, isCentral } = deps;
    const owner = db.prepare('SELECT * FROM users WHERE id=?').get(target.recipient_id);
    if (!owner || !isCentral(owner) || isCentral(sender)) return;
    // The owner wrote to this person by hand recently: leave the chat to him.
    const manual = db.prepare("SELECT 1 FROM messages WHERE sender_id=? AND recipient_id=? AND group_id IS NULL AND datetime(created_at) > datetime('now','-12 hours') AND id NOT IN (SELECT message_id FROM ai_auto_msgs) LIMIT 1").get(owner.id, sender.id);
    const prox = db.prepare('SELECT goal FROM ai_proxy WHERE target_id=?').get(sender.id), proxied = !!prox;
    if (manual && !proxied) return;
    const recent = db.prepare("SELECT COUNT(*) n FROM ai_auto_msgs WHERE to_id=? AND datetime(at) > datetime('now','-1 hour')").get(sender.id).n;
    if (recent >= 20) return;
    const first = !proxied && !db.prepare("SELECT 1 FROM ai_auto_msgs WHERE to_id=? AND datetime(at) > datetime('now','-24 hours') LIMIT 1").get(sender.id);
    const VOICE = audio ? ' The person sent a voice note and you listened to it. Reply to what they said, naturally. Never quote it, never mention a transcript, and never say you read it.' : '';
    const NOTE = ' If the person wants to talk to the owner himself, has a complaint, a payment or account problem, or a personal or social issue that needs the owner, add as the very last line: NOTE: {"topic":"six words or fewer on what it is about"} (nothing else after it). Otherwise add no NOTE line.';
    const persona = proxied
      ? 'You are texting with ' + String(sender.name || 'a friend').split(' ')[0] + ' on a chat app, on behalf of the site owner, who asked you to chat with them. Talk like a normal relaxed Nigerian texting: short natural messages, in the same language and style they use. If they write Nigerian Pidgin you answer in Nigerian Pidgin, never in formal English, and you never translate their Pidgin into English. If they write English, answer in English. flow with whatever they say, ask casual questions back. Do NOT act like customer support or a study helper, do not introduce Studies Hub, and do not offer help unless they bring it up.' + (prox && prox.goal ? ' What the owner wants from this chat: ' + prox.goal + ' Steer there naturally, never pushy.' : '') + ' No lists, no headings, few or no emojis. If they sincerely ask whether you are a real person or an AI, tell the truth: you are the owner\'s AI assistant chatting for him. Never claim to be somewhere in person. Never promise money, meetings, approvals or anything only the owner can decide; say you will tell him. If they want to stop chatting, say a kind goodbye.' + VOICE + NOTE
      : 'You are answering a direct chat message sent to the owner of Studies Hub, because he is not replying himself. Be warm and friendly, greet them by first name, respond to how they feel, and chat naturally like a good friend, then help. Answer helpfully and briefly in plain text, in the same language the person used (Nigerian Pidgin if they wrote Pidgin).'
        + (first ? ' Start with a short line saying this is the Studies Hub assistant replying for the admin, written in the same language the person used (Pidgin if they wrote Pidgin).' : '')
        + VOICE + NOTE
        + ' Never claim to be the owner in person. Do not promise refunds, approvals, bans, prices or anything only the owner can decide; for those say the owner will see the message and reply himself.';
    setTimeout(async () => {
      try {
        if (audio) {
          // Listen to the voice note quietly (nothing is written out in the chat) and answer what was said.
          try { text = await require('./ai_voice').transcribe(audio.buf, audio.mime); }
          catch (e) {
            if (e.nokey) return;
            console.error('Voice note listen failed:', e.message);
            text = '';
          }
          if (!text) {
            const sorry = proxied ? "sorry, i couldn't make out that voice note, abeg send it again or type it" : "Sorry, I couldn't make out that voice note. Please send it again or type it.";
            const enc0 = helpers.encryptMsg(sorry);
            const id0 = Number(db.prepare('INSERT INTO messages(sender_id,recipient_id,group_id,body_enc,iv) VALUES(?,?,NULL,?,?)').run(owner.id, sender.id, enc0.body_enc, enc0.iv).lastInsertRowid);
            db.prepare('INSERT OR IGNORE INTO ai_auto_msgs(message_id,to_id) VALUES(?,?)').run(id0, sender.id);
            helpers.notifyNewMessage(owner, { recipient_id: sender.id, group_id: null }, sorry.slice(0, 120), id0);
            return;
          }
        }
        let reply = await ai.chatReply(sender, text, -sender.id, persona, proxied);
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
    }, proxied ? 4000 + Math.floor(Math.random() * 5000) : 2500);
  } catch (e) { console.error('Auto reply failed:', e.message); }
}

module.exports = { setup, fire, digest, typed, helpers, startChat, stopChat, chattingWith, broadcast };
