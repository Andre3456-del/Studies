// The Studies Hub assistant inside Telegram.
// Set TELEGRAM_BOT_TOKEN in Railway (from @BotFather). The site then tells Telegram to send messages here by itself.
// To link an account the person sends their username to the bot; a 6-digit code goes to that account's email and
// they send the code back. (The code is what stops someone linking to a username that is not theirs.)
const crypto = require('crypto');
const sha = s => crypto.createHash('sha256').update('tgcode:' + String(s)).digest('hex');

function register(app, ctx) {
  const { db, ai, deliver, emailShell, limited } = ctx;
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  db.exec('CREATE TABLE IF NOT EXISTS telegram_links(chat_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, linked_at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS tg_images(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT, at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS telegram_pending(chat_id TEXT PRIMARY KEY, stage TEXT, user_id INTEGER, code_hash TEXT, expires INTEGER, tries INTEGER DEFAULT 0, sent_at INTEGER)');
  const status = { on: !!TOKEN, username: '' };
  if (!TOKEN) return status;
  const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || sha(TOKEN).slice(0, 40);
  const api = (m, body) => fetch('https://api.telegram.org/bot' + TOKEN + '/' + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(r => r.json()).catch(() => ({}));
  const say = async (chat, text) => {
    const ids = [...String(text || '').matchAll(/\[\[img:(\d+)\]\]/g)].map(m => Number(m[1]));
    const t = String(text || '').replace(/\[\[img:\d+\]\]/g, '').replace(/\n{3,}/g, '\n\n').trim() || '...';
    for (let i = 0; i < t.length; i += 3900) await api('sendMessage', { chat_id: chat, text: t.slice(i, i + 3900), disable_web_page_preview: true });
    // Pictures go as photos; a drawn diagram goes as an SVG file, because Telegram cannot show SVG inline.
    for (const id of ids.slice(0, 2)) {
      try {
        const r = require('./ai_image').get(db, id);
        if (!r) continue;
        const svg = r.mime === 'image/svg+xml';
        if (!svg && !/^image\/(jpeg|png|webp)$/.test(r.mime)) continue;
        const fd = new FormData(); fd.append('chat_id', String(chat));
        if (svg) { fd.append('caption', 'Diagram. Open this file to see it (it also shows in the Studies Hub app).'); fd.append('document', new Blob([r.data], { type: r.mime }), 'diagram.svg'); } else fd.append('photo', new Blob([r.data], { type: r.mime }), 'picture.' + r.mime.split('/')[1]);
        await fetch('https://api.telegram.org/bot' + TOKEN + (svg ? '/sendDocument' : '/sendPhoto'), { method: 'POST', body: fd });
      } catch (e) { console.error('Telegram picture failed:', e.message); }
    }
  };

  // Tell Telegram where to send messages, once the server is up.
  setTimeout(async () => {
    const me = await api('getMe'); if (me.ok) status.username = me.result.username;
    const base = (process.env.PUBLIC_URL || 'https://studieshub.org').replace(/\/+$/, '');
    const r = await api('setWebhook', { url: base + '/telegram/webhook', secret_token: SECRET, allowed_updates: ['message'], drop_pending_updates: false });
    console.log('Telegram bot ' + (r.ok ? 'connected as @' + status.username : 'could not set its webhook: ' + (r.description || 'no answer')));
    await api('setMyCommands', { commands: [{ command: 'start', description: 'Start or link my account' }, { command: 'new', description: 'Start a fresh chat' }, { command: 'unlink', description: 'Disconnect my account' }, { command: 'help', description: 'What I can do' }] });
  }, 6000);

  const HELP = 'I am the Studies Hub assistant. Ask me about your materials, ask me to explain a topic, or ask for practice questions.\n\nCommands:\n/new - start a fresh chat\n/unlink - disconnect your Studies Hub account\n/help - show this message';
  const mask = e => { const [a, b] = String(e || '').split('@'); return b ? a.slice(0, 2) + '***@' + b : 'your email'; };
  const linkedUser = chat => { const l = db.prepare('SELECT user_id FROM telegram_links WHERE chat_id=?').get(chat); return l ? db.prepare('SELECT * FROM users WHERE id=?').get(l.user_id) : null; };

  async function handle(msg) {
    const chat = String(msg.chat.id), voice = msg.voice || msg.audio;
    let text = String(msg.text || '').trim();
    const pic = msg.photo && msg.photo.length ? { file_id: msg.photo[msg.photo.length - 1].file_id, mime: 'image/jpeg' } : (msg.document && (/^image\/(png|jpe?g|webp|heic|heif)$/i.test(msg.document.mime_type || '') || /^application\/pdf$/i.test(msg.document.mime_type || '') || /^text\/(plain|csv|markdown)$/i.test(msg.document.mime_type || '') || /\.(docx|pptx|xlsx|pdf|txt)$/i.test(msg.document.file_name || '')) ? { file_id: msg.document.file_id, mime: msg.document.mime_type || 'application/octet-stream', name: msg.document.file_name || '' } : null);
    if (msg.chat.type !== 'private' || (!text && !voice && !pic)) return;
    if (limited('tg:' + chat, 25, 10 * 60e3)) return say(chat, 'Slow down a little and try again in a few minutes.');
    const user = linkedUser(chat);
    // a picture (a list, notes, a screenshot): read it, remember what it holds, then ask what to do with it. A caption is treated as the question.
    if (pic) {
      const pv = db.prepare('SELECT stage FROM telegram_pending WHERE chat_id=?').get(chat);
      if (!user && !(pv && pv.stage === 'guest')) return say(chat, 'Please type your Studies Hub username first (send /start). After that you can send pictures.');
      try {
        api('sendChatAction', { chat_id: chat, action: 'typing' });
        const fi = await api('getFile', { file_id: pic.file_id });
        if (!fi.ok) throw new Error('getFile failed');
        if (fi.result.file_size > 15 * 1024 * 1024) return say(chat, 'That file is too big. Please send a smaller one.');
        const buf = Buffer.from(await (await fetch('https://api.telegram.org/file/bot' + TOKEN + '/' + fi.result.file_path)).arrayBuffer());
        const seen = await require('./ai_vision').describeFile(buf, pic.mime, pic.name || '');
        if (!seen) return say(chat, 'I could not find anything readable in that. Please try a clearer one.');
        db.prepare('INSERT INTO tg_images(user_id,text,at) VALUES(?,?,?)').run(user ? user.id : -Number(chat), seen.slice(0, 6000), Date.now());
        db.prepare('DELETE FROM tg_images WHERE at < ?').run(Date.now() - 24 * 3600e3);
        const caption = String(msg.caption || '').trim();
        if (!caption) return say(chat, 'I have read it: ' + seen.split('\n')[0].replace(/^[#*\s-]+/, '').slice(0, 120) + '. What would you like me to do with it?');
        text = caption;
      } catch (e) {
        console.error('Telegram picture error:', e.message);
        return say(chat, /GEMINI_API_KEY/.test(e.message) ? 'Reading pictures is not switched on yet. Please type what you need for now.' : 'I could not read that picture. Please try again.');
      }
    }
    // a voice note: turn it into words first, show what was heard, then answer it like a typed question
    if (!text && voice) {
      const pv = db.prepare('SELECT stage FROM telegram_pending WHERE chat_id=?').get(chat);
      if (!user && !(pv && pv.stage === 'guest')) return say(chat, 'Please type your Studies Hub username first (send /start). After that you can send voice notes.');
      if ((voice.duration || 0) > 180) return say(chat, 'That voice note is too long. Please keep it under three minutes.');
      try {
        api('sendChatAction', { chat_id: chat, action: 'typing' });
        const fi = await api('getFile', { file_id: voice.file_id });
        if (!fi.ok) throw new Error('getFile failed');
        const buf = Buffer.from(await (await fetch('https://api.telegram.org/file/bot' + TOKEN + '/' + fi.result.file_path)).arrayBuffer());
        text = await require('./ai_voice').transcribe(buf, voice.mime_type || 'audio/ogg');
      } catch (e) {
        console.error('Telegram voice note error:', e.message);
        return say(chat, e.nokey ? 'Voice notes are not switched on yet. Please type your question for now.' : 'I could not listen to that voice note. Please try again or type it.');
      }
      if (!text) return say(chat, 'I could not hear any words in that. Please try again.');
      await say(chat, 'I heard: "' + text + '"');
    }
    const cmd = text.split(/[\s@]/)[0].toLowerCase();

    if (cmd === '/unlink') {
      db.prepare('DELETE FROM telegram_links WHERE chat_id=?').run(chat); db.prepare('DELETE FROM telegram_pending WHERE chat_id=?').run(chat);
      return say(chat, 'Your account is disconnected. Send /start to link again.');
    }
    if (cmd === '/help') return say(chat, HELP);
    if (cmd === '/new') { ai.forget(user ? user.id : -Number(chat)); db.prepare('DELETE FROM tg_images WHERE user_id=?').run(user ? user.id : -Number(chat)); return say(chat, 'Fresh chat started. What would you like to know?'); }

    if (user) {
      api('sendChatAction', { chat_id: chat, action: 'typing' });
      return say(chat, await ai.chatReply(user, text, user.id));
    }

    // not linked yet
    const pend = db.prepare('SELECT * FROM telegram_pending WHERE chat_id=?').get(chat);
    if (cmd === '/start' || cmd === '/link') {
      db.prepare("INSERT INTO telegram_pending(chat_id,stage) VALUES(?, 'username') ON CONFLICT(chat_id) DO UPDATE SET stage='username', user_id=NULL, code_hash=NULL, tries=0").run(chat);
      return say(chat, 'Welcome to Studies Hub! To use everything with your own account, send me your Studies Hub username (the name after the @ on your profile).\n\nNo account yet? Send /guest to chat without linking.');
    }
    if (cmd === '/guest') {
      db.prepare("INSERT INTO telegram_pending(chat_id,stage) VALUES(?, 'guest') ON CONFLICT(chat_id) DO UPDATE SET stage='guest'").run(chat);
      return say(chat, 'Okay, you are chatting as a guest. I can only talk about the open materials. Send /start any time to link your account.');
    }
    if (pend && pend.stage === 'username') {
      const name = text.replace(/^@/, '').trim();
      const u = /^[A-Za-z0-9._-]{1,40}$/.test(name) ? db.prepare('SELECT id,email,name FROM users WHERE lower(username)=lower(?)').get(name) : null;
      if (!u) return say(chat, 'I cannot find that username. Check it and send it again, or send /guest to continue without linking.');
      if (pend.sent_at && Date.now() - pend.sent_at < 60000) return say(chat, 'Please wait a minute before asking for another code.');
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      try {
        await deliver(u.email, 'Your Studies Hub code for Telegram', 'Your code to link Telegram is ' + code + '. It expires in 10 minutes. If you did not ask for it, ignore this email.',
          emailShell('<h2 style="margin:0 0 18px;font-size:24px;line-height:1.3;color:#1b2430">Link Telegram</h2><p style="margin:0 0 12px">Send this code to the Studies Hub bot:</p><p style="font-size:34px;font-weight:800;letter-spacing:8px;margin:0 0 18px;background:#f3f1ff;border-radius:12px;padding:14px 18px;text-align:center;color:#3b2fc9">' + code + '</p><p style="color:#5b6675;font-size:13px;margin:0">It expires in 10 minutes. If you did not ask for it, ignore this email and nothing changes.</p>'));
      } catch (e) { console.error('Telegram link code email failed:', e.message); return say(chat, 'I could not send the code just now. Please try again in a minute.'); }
      db.prepare("UPDATE telegram_pending SET stage='code', user_id=?, code_hash=?, expires=?, tries=0, sent_at=? WHERE chat_id=?").run(u.id, sha(code), Date.now() + 600e3, Date.now(), chat);
      return say(chat, 'Thanks, ' + u.name.split(' ')[0] + '. I sent a 6-digit code to ' + mask(u.email) + '. Send the code here to finish. (Check spam too.)');
    }
    if (pend && pend.stage === 'code') {
      if (pend.expires < Date.now()) { db.prepare("UPDATE telegram_pending SET stage='username' WHERE chat_id=?").run(chat); return say(chat, 'That code has expired. Send your username again to get a new one.'); }
      if (pend.tries >= 5) { db.prepare("UPDATE telegram_pending SET stage='username' WHERE chat_id=?").run(chat); return say(chat, 'Too many wrong tries. Send your username again to get a new code.'); }
      if (sha(text.replace(/\D/g, '')) !== pend.code_hash) { db.prepare('UPDATE telegram_pending SET tries=tries+1 WHERE chat_id=?').run(chat); return say(chat, 'That code is not right. Try again, or send your username again for a new code.'); }
      db.prepare('INSERT INTO telegram_links(chat_id,user_id,linked_at) VALUES(?,?,?) ON CONFLICT(chat_id) DO UPDATE SET user_id=excluded.user_id, linked_at=excluded.linked_at').run(chat, pend.user_id, Date.now());
      db.prepare('DELETE FROM telegram_pending WHERE chat_id=?').run(chat);
      const who = db.prepare('SELECT name FROM users WHERE id=?').get(pend.user_id);
      return say(chat, 'Linked! Hi ' + (who ? who.name.split(' ')[0] : '') + ' - I now see the materials you can see. Ask me anything.\n\n' + HELP);
    }
    // first message from someone new: ask who they are before anything else
    if (!pend) {
      db.prepare("INSERT INTO telegram_pending(chat_id,stage) VALUES(?, 'username')").run(chat);
      return say(chat, 'Welcome to Studies Hub! To continue, please send me your Studies Hub username (the name after the @ on your profile) so I can link this chat to your account.\n\nNo account yet? Send /guest to chat without linking.');
    }
    // guest chat
    api('sendChatAction', { chat_id: chat, action: 'typing' });
    const guest = { id: -Number(chat), name: 'Guest', role: 'guest' };
    return say(chat, await ai.chatReply(guest, text, guest.id) + '\n\n(Send /start to link your Studies Hub account.)');
  }

  app.post('/telegram/webhook', (req, res) => {
    if (req.get('x-telegram-bot-api-secret-token') !== SECRET) return res.sendStatus(403);
    res.sendStatus(200);
    const m = req.body && req.body.message;
    if (m) handle(m).catch(e => console.error('Telegram bot error:', e.message));
  });
  return status;
}
module.exports = { register };
