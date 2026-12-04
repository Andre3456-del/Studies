'use strict';
const { AccessToken } = require('livekit-server-sdk');

const RING_MS = 45000; // how long a call rings before it counts as missed

function registerCalling(app, { db, crypto, notify, logCall }) {
  db.exec("CREATE TABLE IF NOT EXISTS call_sessions(id TEXT PRIMARY KEY,room_name TEXT UNIQUE NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('audio','video')),group_id INTEGER,created_by INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'active',created_at TEXT DEFAULT CURRENT_TIMESTAMP,ended_at TEXT); CREATE TABLE IF NOT EXISTS call_participants(call_id TEXT NOT NULL,user_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'invited',invited_by INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(call_id,user_id)); CREATE INDEX IF NOT EXISTS call_participants_user_status ON call_participants(user_id,status);");
  const cpCols = db.prepare('PRAGMA table_info(call_participants)').all().map(c => c.name);
  if (!cpCols.includes('joined_at')) db.exec('ALTER TABLE call_participants ADD COLUMN joined_at TEXT');
  // rang_at: the moment the other person's phone (or open page) really received the call. Until then the caller sees "Calling…", not "Ringing…".
  if (!cpCols.includes('rang_at')) db.exec('ALTER TABLE call_participants ADD COLUMN rang_at TEXT');
  const isMember = (g,u) => !!db.prepare('SELECT 1 FROM group_members WHERE group_id=? AND user_id=?').get(g,u);
  const friends = (a,b) => !!db.prepare("SELECT 1 FROM friendships WHERE status='friends' AND ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?))").get(a,b,b,a);
  const callById = id => db.prepare('SELECT * FROM call_sessions WHERE id=?').get(id);
  const participant = (id,u) => db.prepare('SELECT * FROM call_participants WHERE call_id=? AND user_id=?').get(id,u);
  const people = id => db.prepare('SELECT cp.user_id,cp.status,cp.rang_at,u.name FROM call_participants cp JOIN users u ON u.id=cp.user_id WHERE cp.call_id=? ORDER BY u.name').all(id);
  // Ringing on the phone itself: a push notification with Answer / Decline, even when the site is closed. unring() takes it away again.
  function ring(call, ids) {
    if (!notify || !ids.length) return;
    try {
      const caller = db.prepare('SELECT name, avatar_mime FROM users WHERE id=?').get(call.created_by), g = call.group_id ? db.prepare('SELECT name FROM groups WHERE id=?').get(call.group_id) : null;
      notify(ids, { title: g ? g.name : (caller ? caller.name : 'Studies Hub'), body: '\u{1F4DE} Incoming ' + (call.kind === 'video' ? 'video' : 'voice') + ' call' + (g && caller ? ' from ' + caller.name : ''), url: '/chat', tag: 'call-' + call.id, ring: { id: call.id, kind: call.kind, av: '/avatar/' + call.created_by }, ttl: 45 });
    } catch (e) { console.error('Call ring failed:', e.message); }
  }
  function unring(call, ids) {
    if (!notify || !ids.length) return;
    try { notify(ids, { title: 'Call ended', body: '', tag: 'call-' + call.id, ringEnd: true, ttl: 120 }); } catch (e) { /* best effort */ }
  }
  const ready = () => !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
  // One place that ends a call: marks everybody, and for a 1-to-1 call writes the "Video call - 47 sec / Missed / Declined" line into their chat.
  function finishCall(c, reason) {
    const cur = callById(c.id); if (!cur || cur.status !== 'active') return;
    const ps = db.prepare('SELECT * FROM call_participants WHERE call_id=?').all(cur.id);
    db.prepare("UPDATE call_sessions SET status='ended',ended_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'").run(cur.id);
    unring(cur, ps.filter(p => p.status === 'invited').map(p => p.user_id));
    const callee = ps.find(p => p.user_id !== cur.created_by);
    if (!cur.group_id && ps.length === 2 && callee && logCall) {
      let state = reason === 'declined' ? 'declined' : 'missed', secs = 0;
      if (reason === 'ended' && callee.joined_at) { state = 'ended'; secs = Math.max(1, Math.round((Date.now() - Date.parse(callee.joined_at.replace(' ', 'T') + 'Z')) / 1000)); }
      try { logCall(cur.created_by, callee.user_id, cur.kind, state, secs); } catch (e) { console.error('Call log failed:', e.message); }
    }
    db.prepare("UPDATE call_participants SET status=CASE WHEN status='invited' THEN ? ELSE 'left' END,updated_at=CURRENT_TIMESTAMP WHERE call_id=? AND status IN ('invited','joined')").run(reason === 'declined' ? 'declined' : 'missed', cur.id);
  }
  // Every few seconds: invitations that rang too long become "missed" and end a 1-to-1 call; very old calls are closed.
  function sweep() {
    try {
      const stale = db.prepare("SELECT cp.call_id,cp.user_id FROM call_participants cp JOIN call_sessions c ON c.id=cp.call_id WHERE cp.status='invited' AND c.status='active' AND (strftime('%s','now')-strftime('%s',COALESCE(cp.updated_at,cp.created_at)))*1000>?").all(RING_MS);
      for (const r of stale) {
        db.prepare("UPDATE call_participants SET status='missed',updated_at=CURRENT_TIMESTAMP WHERE call_id=? AND user_id=? AND status='invited'").run(r.call_id, r.user_id);
        const c = callById(r.call_id); if (c) unring(c, [r.user_id]); if (c && !c.group_id) finishCall(c, 'missed');
      }
      for (const c of db.prepare("SELECT * FROM call_sessions WHERE status='active' AND created_at < datetime('now','-6 hours')").all()) finishCall(c, 'ended');
    } catch (e) { console.error('Call sweep failed:', e.message); }
  }
  setInterval(sweep, 5000).unref();
  function eligible(call, uid) {
    let rows;
    if (call.group_id) rows = db.prepare('SELECT u.id,u.name FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=? AND u.id<>? ORDER BY u.name').all(call.group_id,uid);
    else rows = db.prepare("SELECT u.id,u.name FROM friendships f JOIN users u ON u.id=CASE WHEN f.requester_id=? THEN f.addressee_id ELSE f.requester_id END WHERE f.status='friends' AND (f.requester_id=? OR f.addressee_id=?) AND u.id<>? ORDER BY u.name").all(uid,uid,uid,uid);
    return rows.filter(p => { const x=participant(call.id,p.id); return !x || x.status==='left' || x.status==='declined'; });
  }
  function mayInvite(call, uid, target) {
    if (uid===target || !db.prepare('SELECT id FROM users WHERE id=?').get(target)) return false;
    return call.group_id ? isMember(call.group_id,uid) && isMember(call.group_id,target) : friends(uid,target);
  }
  const callTitle = (c, uid) => {
    if (c.group_id) return (db.prepare('SELECT name FROM groups WHERE id=?').get(c.group_id) || {}).name || 'Group call';
    const o = db.prepare('SELECT u.name FROM call_participants cp JOIN users u ON u.id=cp.user_id WHERE cp.call_id=? AND cp.user_id<>?').get(c.id, uid);
    return o ? o.name : 'Call';
  };
  app.post('/api/calls/start',(req,res)=>{
    if(!req.user)return res.sendStatus(401);
    const uid=req.user.id, kind=req.body&&req.body.kind==='video'?'video':'audio', gid=Number(req.body&&req.body.group_id)||null, peer=Number(req.body&&req.body.peer_id)||null;
    if(gid ? !isMember(gid,uid) : (!peer || peer===uid || !friends(uid,peer))) return res.status(403).json({error:'You must be a group member or friend to start this call.'});
    const ids=Array.isArray(req.body&&req.body.invited_user_ids)?[...new Set(req.body.invited_user_ids.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0&&n!==uid))]:[];
    if(!gid&&peer)ids.push(peer);
    // Tapping the call button several times only ever makes ONE call: if this person already has a call to the same people that nobody has joined yet, that same call is returned.
    const dupe=db.prepare("SELECT c.id,c.kind FROM call_sessions c WHERE c.created_by=? AND c.status='active' AND c.group_id IS ? AND c.created_at>datetime('now','-120 seconds') AND NOT EXISTS(SELECT 1 FROM call_participants x WHERE x.call_id=c.id AND x.user_id<>? AND x.status='joined') AND (?=0 OR EXISTS(SELECT 1 FROM call_participants y WHERE y.call_id=c.id AND y.user_id=?)) ORDER BY c.created_at DESC LIMIT 1").get(uid,gid,uid,gid?0:peer,gid?0:peer);
    if(dupe)return res.status(200).json({id:dupe.id,kind:dupe.kind,url:'/call/'+encodeURIComponent(dupe.id)});
    const id=crypto.randomUUID(), room='studieshub-'+id;
    db.prepare('INSERT INTO call_sessions(id,room_name,kind,group_id,created_by,status) VALUES(?,?,?,?,?,?)').run(id,room,kind,gid,uid,'active');
    db.prepare("INSERT INTO call_participants(call_id,user_id,status,invited_by) VALUES(?,?,?,?)").run(id,uid,'joined',uid);
    const add=db.prepare("INSERT OR IGNORE INTO call_participants(call_id,user_id,status,invited_by) VALUES(?,?,?,?)");
    const rung=[];for(const target of ids)if(mayInvite({id,group_id:gid},uid,target)){add.run(id,target,'invited',uid);rung.push(target);}
    ring({id,kind,group_id:gid,created_by:uid},rung);
    res.status(201).json({id,kind,url:'/call/'+encodeURIComponent(id)});
  });
  app.get('/api/calls/incoming',(req,res)=>{
    if(!req.user)return res.sendStatus(401);
    // this phone/page just asked for its calls, so it has the ringing call: tell the caller it is ringing
    db.prepare("UPDATE call_participants SET rang_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='invited' AND rang_at IS NULL AND call_id IN (SELECT id FROM call_sessions WHERE status='active')").run(req.user.id);
    res.json({calls:db.prepare("SELECT c.id,c.kind,c.created_at,u.id caller_id,u.name caller_name,g.name group_name FROM call_participants cp JOIN call_sessions c ON c.id=cp.call_id JOIN users u ON u.id=c.created_by LEFT JOIN groups g ON g.id=c.group_id WHERE cp.user_id=? AND cp.status='invited' AND c.status='active' AND (strftime('%s','now')-strftime('%s',COALESCE(cp.updated_at,cp.created_at)))*1000<=? ORDER BY c.created_at DESC LIMIT 5").all(req.user.id,RING_MS)});
  });
  app.get('/api/calls/eligible',(req,res)=>{
    if(!req.user)return res.sendStatus(401);
    const id=String(req.query.call_id||''), call=id?callById(id):null;
    if(call){if(call.status!=='active'||!participant(id,req.user.id))return res.status(404).json({error:'Call not found.'});return res.json({people:eligible(call,req.user.id)});}
    const gid=Number(req.query.group_id)||null;
    if(!gid||!isMember(gid,req.user.id))return res.status(400).json({error:'Choose a valid group.'});
    res.json({people:db.prepare('SELECT u.id,u.name FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=? AND u.id<>? ORDER BY u.name').all(gid,req.user.id)});
  });
  app.get('/api/calls/:id',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id)),p=c&&participant(c.id,req.user.id);
    if(!c||!p)return res.status(404).json({error:'Call not found.'});
    res.json({id:c.id,kind:c.kind,group_id:c.group_id,created_by:c.created_by,status:c.status,people:people(c.id),me:p.status,title:callTitle(c,req.user.id),livekit_configured:ready()});
  });
  // The phone calls this the moment the ring reaches it (even when the app is closed).
  app.post('/api/calls/:id/ringing',(req,res)=>{
    if(!req.user)return res.sendStatus(401);
    db.prepare("UPDATE call_participants SET rang_at=CURRENT_TIMESTAMP WHERE call_id=? AND user_id=? AND status='invited' AND rang_at IS NULL").run(String(req.params.id),req.user.id);
    res.sendStatus(204);
  });
  app.post('/api/calls/:id/accept',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id)),p=c&&participant(c.id,req.user.id);
    if(!c||c.status!=='active'||!p||!['invited','joined'].includes(p.status))return res.status(404).json({error:'This call invitation is no longer available.'});
    db.prepare("UPDATE call_participants SET status='joined',joined_at=COALESCE(joined_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP WHERE call_id=? AND user_id=?").run(c.id,req.user.id);unring(c,[req.user.id]);res.json({ok:true,url:'/call/'+encodeURIComponent(c.id)});
  });
  app.post('/api/calls/:id/decline',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id));
    if(!c||!participant(c.id,req.user.id))return res.status(404).json({error:'Call not found.'});
    db.prepare("UPDATE call_participants SET status='declined',updated_at=CURRENT_TIMESTAMP WHERE call_id=? AND user_id=? AND status='invited'").run(c.id,req.user.id);unring(c,[req.user.id]);if(!c.group_id)finishCall(c,'declined');res.json({ok:true});
  });
  app.post('/api/calls/:id/invite',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id));
    if(!c||c.status!=='active'||!participant(c.id,req.user.id))return res.status(404).json({error:'Call not found.'});
    const ids=Array.isArray(req.body&&req.body.user_ids)?[...new Set(req.body.user_ids.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))]:[];
    if(!ids.length||ids.length>30)return res.status(400).json({error:'Choose 1–30 people.'});
    const add=db.prepare("INSERT INTO call_participants(call_id,user_id,status,invited_by) VALUES(?,?,?,?) ON CONFLICT(call_id,user_id) DO UPDATE SET status='invited',invited_by=excluded.invited_by,updated_at=CURRENT_TIMESTAMP WHERE call_participants.status IN ('declined','left')");
    let n=0;const rung=[];for(const target of ids)if(mayInvite(c,req.user.id,target)){add.run(c.id,target,'invited',req.user.id);n++;rung.push(target);}
    ring(c,rung);
    if(!n)return res.status(400).json({error:'No eligible people selected.'});res.json({ok:true,invited:n});
  });
  app.post('/api/calls/:id/token',async(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id)),p=c&&participant(c.id,req.user.id);
    if(!c||c.status!=='active'||!p||!['invited','joined'].includes(p.status))return res.status(404).json({error:'This call is no longer available.'});
    if(!ready())return res.status(503).json({error:'Calling needs LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in Railway Variables.'});
    try{const t=new AccessToken(process.env.LIVEKIT_API_KEY,process.env.LIVEKIT_API_SECRET,{identity:'user-'+req.user.id,name:String(req.user.name||'StudiesHub member').slice(0,80),ttl:'1h'});t.addGrant({roomJoin:true,room:c.room_name,canPublish:true,canSubscribe:true,canPublishData:true});res.json({serverUrl:process.env.LIVEKIT_URL,token:await t.toJwt(),kind:c.kind});}
    catch(e){console.error('LiveKit token generation failed:',e.message);res.status(503).json({error:'Could not prepare the call. Check LiveKit settings.'});}
  });
  // Sharing a screen turns a voice call into a video call for everybody (new joiners get the video screen too).
  app.post('/api/calls/:id/video',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id)),p=c&&participant(c.id,req.user.id);
    if(!c||c.status!=='active'||!p||p.status!=='joined')return res.status(404).json({error:'Call not found.'});
    db.prepare("UPDATE call_sessions SET kind='video' WHERE id=?").run(c.id);res.json({ok:true,kind:'video'});
  });
  app.post('/api/calls/:id/audio',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id)),p=c&&participant(c.id,req.user.id);
    if(!c||c.status!=='active'||!p||p.status!=='joined')return res.status(404).json({error:'Call not found.'});
    db.prepare("UPDATE call_sessions SET kind='audio' WHERE id=?").run(c.id);res.json({ok:true,kind:'audio'});
  });
  app.post('/api/calls/:id/leave',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id));
    if(!c||!participant(c.id,req.user.id))return res.status(404).json({error:'Call not found.'});
    db.prepare("UPDATE call_participants SET status='left',updated_at=CURRENT_TIMESTAMP WHERE call_id=? AND user_id=?").run(c.id,req.user.id);
    if(!c.group_id||!db.prepare("SELECT 1 FROM call_participants WHERE call_id=? AND status='joined'").get(c.id))finishCall(c,'ended');res.json({ok:true});
  });
  app.post('/api/calls/:id/end',(req,res)=>{
    if(!req.user)return res.sendStatus(401);const c=callById(String(req.params.id));
    if(!c||c.created_by!==req.user.id)return res.status(403).json({error:'Only the call creator can end it for everyone.'});
    finishCall(c,'ended');res.json({ok:true});
  });
  app.get('/call/:id',(req,res)=>{
    if(!req.user)return res.redirect('/login?next='+encodeURIComponent(req.originalUrl));
    const c=callById(String(req.params.id));if(!c||c.status!=='active'||!participant(c.id,req.user.id))return res.status(404).send('This call is no longer available.');
    const video=c.kind==='video', isHost=c.created_by===req.user.id, id=JSON.stringify(c.id), kind=JSON.stringify(c.kind);
    const others=people(c.id).filter(x=>x.user_id!==req.user.id);
    let home='/chat';try{const u=new URL(req.get('referer')||'');if(u.host===req.get('host')&&!u.pathname.startsWith('/call')&&!u.pathname.startsWith('/api'))home=u.pathname+u.search}catch(e){}
    res.type('html').send(callPage({id:c.id,kind:c.kind,host:isHost,me:req.user.id,group:c.group_id||0,peer:c.group_id?0:(others[0]&&others[0].user_id)||0,invited:others.map(x=>x.user_id),title:callTitle(c,req.user.id),home}));
  });
}

// ---------- the call screen (runs in the browser; kept as a real function so node can syntax-check it) ----------
function callScreen() {
  const C = window.__CALL, $ = x => document.getElementById(x);
  let room, lp, voiceOn = false, sharing = false, micOn = true, camOn = C.kind === 'video', startedAt = 0, everConnected = false, facing = 'user', ended = false, status = {}, toastT;
  const api = (url, body) => fetch(url, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'Request failed'); return j; });
  const toast = (t, ms) => { const e = $('toast'); e.textContent = t; e.style.opacity = '1'; clearTimeout(toastT); toastT = setTimeout(() => { e.style.opacity = '0'; }, ms || 2200); };
  const pad = n => String(n).padStart(2, '0');
  window.__inCall = true;
  // Pressing Back while on a call minimises it (the call keeps running and the rest of the site opens) instead of leaving and ending it.
  try { history.pushState({ call: 1 }, ''); window.addEventListener('popstate', () => { if (ended) return; history.pushState({ call: 1 }, ''); if (!document.body.classList.contains('mini')) minimise(); }); } catch (e) { /* no history */ }
  // On a laptop the call lives in its own small window (like WhatsApp's), so the site stays free to use. When the call is over, that window just closes.
  const POP = window.name === 'shcall' && !!window.opener;
  if (POP) document.addEventListener('DOMContentLoaded', () => { const m = document.getElementById('minBtn'); if (m) m.hidden = true; });
  function goBack() { if (POP) { window.close(); return; } try { const f = $('site'); if (f && !f.hidden && f.contentWindow.location.href) { location.href = f.contentWindow.location.href; return; } } catch (e) { /* use the default */ } location.href = '/chat'; }
  // Minimise: the call keeps running in this page while the rest of the site loads inside it, so you can browse anywhere.
  function minimise() {
    if (ended) return; const f = $('site');
    if (f.getAttribute('data-ready') !== '1') { f.src = C.home || '/chat'; f.setAttribute('data-ready', '1'); }
    f.hidden = false; $('miniBar').hidden = false; document.body.classList.add('mini'); $('moreMenu').hidden = true; tickTimer();
  }
  function expand() { document.body.classList.remove('mini'); $('site').hidden = true; $('miniBar').hidden = true; }
  function tickTimer() { if (!startedAt || ended) return; const s = Math.floor((Date.now() - startedAt) / 1000), t = (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); $('sub').textContent = t; $('miniText').textContent = 'Tap to return to call · ' + t; }
  // The Android app shows the call in the notification area too ("Calling…", then "Ringing…", then the running time) with a Hang up button.
  function tellApp() { try { if (!window.StudiesApp || !window.StudiesApp.callOngoing || ended) return; window.StudiesApp.callOngoing(C.id, $('peerName').textContent || C.title || 'Call', startedAt ? 'On call' : ($('sub').textContent || 'Calling\u2026'), startedAt || 0, C.kind === 'video'); } catch (e) { /* not the app */ } }
  function callGone() { try { if (window.StudiesApp && window.StudiesApp.callOngoingEnd) window.StudiesApp.callOngoingEnd(C.id); } catch (e) { /* not the app */ } }
  function setSub(t) { if (!startedAt) { $('sub').textContent = t; tellApp(); } }
  function tile(id, name) {
    let e = $('r-' + id);
    if (!e) {
      e = document.createElement('div'); e.id = 'r-' + id; e.className = 'rtile';
      const av = document.createElement('div'); av.className = 'avatar'; av.textContent = (name || '?').trim().charAt(0).toUpperCase();
      const photo = document.createElement('img'); photo.alt = ''; photo.src = '/avatar/' + String(id).replace('user-', '').replace('-screen', ''); photo.onload = () => { av.textContent = ''; av.appendChild(photo); }; photo.onerror = () => photo.remove();
      const nm = document.createElement('div'); nm.className = 'rname'; nm.textContent = name || 'Participant';
      const mu = document.createElement('span'); mu.className = 'rmute'; mu.textContent = '\u{1F507}'; mu.hidden = true; nm.appendChild(mu);
      e.append(av, nm); $('remote').appendChild(e); layoutTiles();
    }
    return e;
  }
  function layoutTiles() {
    const r = $('remote'), n = r.children.length, hasScreen = !!r.querySelector('.rtile.screen'); r.setAttribute('data-n', Math.min(n, 4));
    if (hasScreen) r.setAttribute('data-screen', '1'); else r.removeAttribute('data-screen');
    let i = 0; Array.prototype.forEach.call(r.children, t => { t.style.top = t.classList.contains('screen') ? '' : (76 + 118 * i++) + 'px'; });
  }
  function showFailed(why) {
    if (ended) return; ended = true; callGone(); if (room) room.disconnect(); expand();
    $('whyText').textContent = why || ''; $('failed').hidden = false;
  }
  function finish(msg) {
    ringback(false);
    if (ended) return; ended = true; callGone(); if (room) room.disconnect();
    if (!everConnected) { ended = false; showFailed(msg || 'Call ended'); return; }
    $('sub').textContent = 'Call ended'; setTimeout(() => { goBack(); }, 1200);
  }
  function whyFromPeople(people) {
    const others = people.filter(p => p.user_id !== C.me);
    if (others.some(p => p.status === 'declined')) return 'Declined';
    if (others.some(p => p.status === 'missed')) return 'No answer';
    return 'Call ended';
  }
  // The ring-ring the caller hears: only while the other person's phone is really ringing (they are online). While it only says "Calling..." there is silence.
  let rbT = null, rbCtx = null;
  function ringback(on) {
    if (!on) { if (rbT) { clearInterval(rbT); rbT = null; } return; }
    if (rbT) return;
    const beep = () => { try { rbCtx = rbCtx || new (window.AudioContext || window.webkitAudioContext)(); if (rbCtx.state === 'suspended') rbCtx.resume().catch(() => {}); [440, 480].forEach(f => { const o = rbCtx.createOscillator(), g = rbCtx.createGain(); o.frequency.value = f; g.gain.value = 0.05; o.connect(g); g.connect(rbCtx.destination); o.start(); o.stop(rbCtx.currentTime + 2); }); } catch (e) { /* no sound */ } };
    beep(); rbT = setInterval(beep, 4000);
  }
  function refresh() {
    if (ended) return;
    api('/api/calls/' + C.id).then(j => {
      status = j;
      if (j.status !== 'active') return finish(whyFromPeople(j.people));
      const others = j.people.filter(p => p.user_id !== C.me), joined = others.filter(p => p.status === 'joined').length;
      const alone = !room || room.remoteParticipants.size === 0, ringingNow = alone && others.some(p => p.status === 'invited' && p.rang_at);
      ringback(ringingNow && !ended);
      if (alone) setSub(ringingNow ? 'Ringing…' : 'Calling…');
      $('peerName').textContent = j.title || 'Call';
    }).catch(e => { if (!ended) { if (/not found|no longer/i.test(e.message)) finish('Call ended'); } });
  }
  const isScreen = pub => !!pub && pub.source === 'screen_share';
  function attach(track, p, pub) {
    if (track.kind === 'audio') { const a = track.attach(); a.autoplay = true; a.style.display = 'none'; a.setAttribute('data-aid', track.sid); document.body.appendChild(a); return; }
    const screen = isScreen(pub), key = p.identity + (screen ? '-screen' : ''), box = tile(key, (p.name || p.identity) + (screen ? ' (screen)' : '')), old = box.querySelector('video'); if (old) old.remove();
    const v = track.attach(); v.autoplay = true; v.playsInline = true; box.insertBefore(v, box.firstChild); box.classList.add('hasvideo'); if (screen) { box.classList.add('screen'); toast((p.name || 'Someone') + ' is sharing their screen'); upgradeToVideo(false, 'screen'); } else if (C.kind !== 'video') upgradeToVideo(false, 'camera');
    layoutTiles();
  }
  function detach(track, p, pub) {
    track.detach().forEach(e => e.remove());
    if (track.kind === 'video' && p) { if (isScreen(pub)) { const sb = $('r-' + p.identity + '-screen'); if (sb) { sb.remove(); layoutTiles(); } } else { const b = $('r-' + p.identity); if (b) b.classList.remove('hasvideo'); } }
  }
  function setRemoteMute(p, muted, announce) {
    const b = $('r-' + p.identity); if (b) b.querySelector('.rmute').hidden = !muted;
    if (!C.group) $('peerMute').hidden = !muted;
    if (announce) toast((p.name || 'Someone') + (muted ? ' is muted' : ' unmuted'));
  }
  function updateButtons() {
    $('miniMic').classList.toggle('off', !micOn); $('micBtn').classList.toggle('off', !micOn); $('micBtn').title = micOn ? 'Mute' : 'Unmute';
    $('camBtn').classList.toggle('off', !camOn); $('camBtn').title = camOn ? 'Turn camera off' : 'Turn camera on';
    $('selfWin').hidden = C.kind !== 'video' || !camOn; $('selfWin').classList.toggle('mirror', facing === 'user');
    $('selfMute').hidden = micOn;
    $('shareQuick').classList.toggle('dim', !startedAt && !sharing); $('shareQuick').classList.toggle('on', sharing); $('shareQuick').title = sharing ? 'Stop sharing' : 'Share your screen';
    $('vidBtn').hidden = C.kind === 'video'; $('vidBtn').classList.toggle('dim', !startedAt);
    $('shareBar').hidden = !sharing; $('shareBtn').textContent = sharing ? 'Stop sharing your screen' : 'Share your screen';
  }
  async function applyVoice() {
    if (voiceOn || !lp || !window.makeCleanVoice) return;
    let proc = null;
    try {
      const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Microphone), t = pub && pub.audioTrack;
      if (!t || !t.setProcessor || !window.AudioWorkletNode) return;
      proc = window.makeCleanVoice(); await proc.prepare();
      if (proc.state() !== 'running') { proc.close(); return; } // the browser wants a tap first; we try again on the first tap, and meanwhile the plain microphone is used
      await t.setProcessor(proc); voiceOn = true;
      proc.onHowl(() => toast('Echo detected. Use earphones, or move the phones apart.'));
      proc.onLost(() => { voiceOn = false; t.stopProcessor().catch(() => {}); });
    } catch (e) { voiceOn = false; if (proc) proc.close(); }
  }
  // Keeps the call going while you use other apps: the phone treats it like a media player (lock-screen controls), and a video call can pop out into a small floating window.
  function popOut() {
    const v = document.querySelector('#remote .rtile.screen video') || document.querySelector('#remote video');
    if (v && v.requestPictureInPicture) return v.requestPictureInPicture().catch(() => toast('Your browser did not allow a pop-out window'));
    toast('Pop-out is not available in this browser'); return Promise.resolve();
  }
  function keepAlive() {
    try {
      const ms = navigator.mediaSession; if (!ms) return;
      ms.metadata = new MediaMetadata({ title: 'Studies Hub ' + (C.kind === 'video' ? 'video' : 'voice') + ' call', artist: C.title || 'Call in progress', artwork: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      ms.playbackState = 'playing';
      const on = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* not supported here */ } };
      on('hangup', () => leave()); on('togglemicrophone', () => $('micBtn').onclick()); on('togglecamera', () => $('camBtn').onclick());
      on('enterpictureinpicture', () => { popOut(); });
    } catch (e) { /* optional */ }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (C.kind === 'video' && document.pictureInPictureEnabled && !document.pictureInPictureElement) popOut(); }
      else { if (document.pictureInPictureElement && document.exitPictureInPicture) document.exitPictureInPicture().catch(() => {}); if (room) room.startAudio().catch(() => {}); }
    });
  }
  async function start() {
    try {
      if (!window.LivekitClient) throw Error('Calling client did not load. Check your connection.');
      const c = await api('/api/calls/' + C.id + '/token', {});
      const L = window.LivekitClient;
      room = new L.Room({
        adaptiveStream: true, dynacast: true,
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: true, channelCount: 1, sampleRate: 48000 },
        publishDefaults: { dtx: true, red: true, forceStereo: false, audioPreset: { maxBitrate: 32000 } }
      });
      lp = room.localParticipant;
      room.on(L.RoomEvent.TrackSubscribed, (t, pub, p) => { attach(t, p, pub); if (pub && pub.kind === 'audio') setRemoteMute(p, !!pub.isMuted, false); });
      room.on(L.RoomEvent.TrackUnsubscribed, (t, pub, p) => detach(t, p, pub));
      room.on(L.RoomEvent.LocalTrackUnpublished, pub => { if (isScreen(pub)) { sharing = false; updateButtons(); } });
      room.on(L.RoomEvent.TrackMuted, (pub, p) => { if (p !== lp && pub.kind === 'audio') setRemoteMute(p, true, true); });
      room.on(L.RoomEvent.TrackUnmuted, (pub, p) => { if (p !== lp && pub.kind === 'audio') setRemoteMute(p, false, false); });
      room.on(L.RoomEvent.ParticipantConnected, p => { tile(p.identity, p.name || p.identity); if (!startedAt) { startedAt = Date.now(); everConnected = true; ringback(false); tickTimer(); tellApp(); updateButtons(); } });
      room.on(L.RoomEvent.ParticipantDisconnected, p => {
        const b = $('r-' + p.identity), sb = $('r-' + p.identity + '-screen'); if (b) b.remove(); if (sb) sb.remove(); layoutTiles();
        if (!C.group && room.remoteParticipants.size === 0) { api('/api/calls/' + C.id + '/leave', {}).catch(() => {}); finish('Call ended'); }
      });
      room.on(L.RoomEvent.Reconnecting, () => { $('sub').textContent = 'Reconnecting…'; });
      room.on(L.RoomEvent.Reconnected, () => { tickTimer(); });
      room.on(L.RoomEvent.AudioPlaybackStatusChanged, () => { if (!room.canPlaybackAudio) toast('Tap the screen to turn on sound'); });
      room.on(L.RoomEvent.Disconnected, () => { if (!ended) finish('Disconnected from the call'); });
      await room.connect(c.serverUrl, c.token);
      const unlock = () => { if (room) room.startAudio().catch(() => {}); applyVoice(); };
      unlock(); document.addEventListener('click', unlock); document.addEventListener('touchend', unlock);
      await lp.setMicrophoneEnabled(true);
      applyVoice();
      if (C.kind === 'video') {
        await lp.setCameraEnabled(true);
        const pub = lp.getTrackPublication(L.Track.Source.Camera);
        if (pub && pub.videoTrack) { pub.videoTrack.attach($('selfVid')); }
      }
      room.remoteParticipants.forEach(p => { tile(p.identity, p.name || p.identity); p.trackPublications.forEach(pub => { if (pub.track) attach(pub.track, p, pub); }); if (!startedAt) { startedAt = Date.now(); everConnected = true; tellApp(); } });
      updateButtons(); refresh();
      setInterval(refresh, 2000); setInterval(tickTimer, 1000);
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch (e) { /* optional */ }
      keepAlive();
    } catch (e) { showFailed(e.message || 'Could not join the call.'); }
  }
  async function leave() { try { await api('/api/calls/' + C.id + '/leave', {}); } catch (e) { /* already gone */ } ended = true; callGone(); if (room) room.disconnect(); goBack(); }
  window.__shHangup = () => leave(); // the Hang up button in the phone's notification area
  $('endBtn').onclick = leave; $('miniEnd').onclick = e => { e.stopPropagation(); leave(); };
  window.addEventListener('message', e => { if (e.data === 'sh-expand-call' && document.body.classList.contains('mini')) expand(); }); $('minBtn').onclick = minimise; $('miniBar').onclick = expand; $('remote').addEventListener('click', () => { if (document.body.classList.contains('mini')) expand(); });
  $('miniMic').onclick = e => { e.stopPropagation(); $('micBtn').onclick(); };
  $('cancelBtn').onclick = () => { api('/api/calls/' + C.id + '/leave', {}).catch(() => {}); goBack(); };
  $('againBtn').onclick = async () => {
    if ($('againBtn').__busy) return; $('againBtn').__busy = true; setTimeout(() => { $('againBtn').__busy = false; }, 5000);
    try { const body = { kind: C.kind }; if (C.group) { body.group_id = C.group; body.invited_user_ids = C.invited; } else body.peer_id = C.peer; const j = await api('/api/calls/start', body); location.href = j.url; }
    catch (e) { $('whyText').textContent = e.message; }
  };
  $('micBtn').onclick = async () => { if (!lp) return; micOn = !micOn; await lp.setMicrophoneEnabled(micOn); updateButtons(); if (!micOn) toast("You're muted"); };
  $('camBtn').onclick = async () => {
    if (!lp) return; camOn = !camOn; await lp.setCameraEnabled(camOn);
    if (camOn) { const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Camera); if (pub && pub.videoTrack) pub.videoTrack.attach($('selfVid')); }
    updateButtons();
  };
  $('flipBtn').onclick = async () => {
    if (!lp) return; const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Camera), t = pub && pub.videoTrack; if (!t) return;
    facing = facing === 'user' ? 'environment' : 'user';
    try { await t.restartTrack({ facingMode: facing }); }
    catch (e) {
      try { const ds = await window.LivekitClient.Room.getLocalDevices('videoinput'); if (ds.length > 1) { const cur = t.mediaStreamTrack.getSettings().deviceId, i = ds.findIndex(d => d.deviceId === cur); await room.switchActiveDevice('videoinput', ds[(i + 1) % ds.length].deviceId); } else toast('No other camera found'); }
      catch (e2) { toast('Could not switch camera'); }
    }
    updateButtons();
  };
  $('moreBtn').onclick = e => { e.stopPropagation(); $('moreMenu').hidden = !$('moreMenu').hidden; };
  document.addEventListener('click', e => { if (!$('moreMenu').contains(e.target)) $('moreMenu').hidden = true; });
  async function fillDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try { const d = await navigator.mediaDevices.enumerateDevices(); [['audioinput', 'audioDevice'], ['videoinput', 'videoDevice']].forEach(([k, id]) => { const s = $(id); s.length = 1; d.filter(x => x.kind === k).forEach(x => { const o = document.createElement('option'); o.value = x.deviceId; o.textContent = x.label || 'Device'; s.appendChild(o); }); }); } catch (e) { /* optional */ }
  }
  $('moreBtn').addEventListener('click', fillDevices);
  $('audioDevice').onchange = e => room && e.target.value && room.switchActiveDevice('audioinput', e.target.value).catch(() => {});
  $('videoDevice').onchange = e => room && e.target.value && room.switchActiveDevice('videoinput', e.target.value).catch(() => {});
  // A voice call becomes a video call (for everybody) the moment somebody shares their screen.
  function upgradeToVideo(tell, why) {
    if (C.kind === 'video') return; C.kind = 'video'; document.body.classList.remove('audio'); document.body.classList.add('video');
    $('camBtn').hidden = false; $('videoDevice').hidden = false; if (tell) api('/api/calls/' + C.id + '/video', {}).catch(() => {});
    updateButtons(); toast(tell ? 'This call is now a video call' : 'The call switched to video' + (why === 'screen' ? ' for the screen share' : ''));
  }
  // ----- Android app: screen sharing and voice <-> video switching -----
  const NATIVE = !!(window.StudiesApp && window.StudiesApp.shareStart);
  let scr = {};
  async function stopNativeShare(tellApp) {
    try { if (tellApp) window.StudiesApp.shareStop(); } catch (e) { /* ignore */ }
    try { if (scr.track) await lp.unpublishTrack(scr.track); } catch (e) { /* ignore */ }
    try { if (scr.track) scr.track.stop(); } catch (e) { /* ignore */ }
    scr = {}; sharing = false; updateButtons();
  }
  window.__scrState = async st => {
    if (st === 'started') {
      try {
        const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 1280;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 720, 1280);
        const track = canvas.captureStream(10).getVideoTracks()[0]; scr = { canvas, ctx, track };
        await lp.publishTrack(track, { source: window.LivekitClient.Track.Source.ScreenShare, name: 'screen' });
        sharing = true; upgradeToVideo(true, 'screen'); toast('You are sharing your screen. Switch to what you want to show; the call keeps going.', 6000);
      } catch (e) { try { window.StudiesApp.shareStop(); } catch (e2) { /* ignore */ } scr = {}; sharing = false; toast('Could not share your screen'); }
      updateButtons();
    } else if (st === 'cancelled') { sharing = false; toast('Screen sharing was cancelled'); updateButtons(); }
    else if (st === 'stopped') { await stopNativeShare(false); }
  };
  window.__scrFrame = d => {
    if (!scr.canvas) return; const im = new Image();
    im.onload = () => { if (scr.canvas.width !== im.width || scr.canvas.height !== im.height) { scr.canvas.width = im.width; scr.canvas.height = im.height; } scr.ctx.drawImage(im, 0, 0); };
    im.src = d;
  };
  async function switchKind(toVideo) {
    if (!startedAt) { toast('You can switch once the other person has joined the call'); $('moreMenu').hidden = true; return; }
    $('moreMenu').hidden = true; if (!lp) return;
    if (toVideo) {
      upgradeToVideo(true);
      try { camOn = true; await lp.setCameraEnabled(true); const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Camera); if (pub && pub.videoTrack) pub.videoTrack.attach($('selfVid')); }
      catch (e) { camOn = false; toast('Could not turn on the camera'); }
    } else {
      camOn = false; try { await lp.setCameraEnabled(false); } catch (e) { /* ignore */ }
      if (sharing) await toggleShare();
      C.kind = 'audio'; document.body.classList.remove('video'); document.body.classList.add('audio');
      $('camBtn').hidden = true; $('videoDevice').hidden = true; api('/api/calls/' + C.id + '/audio', {}).catch(() => {}); toast('This call is now a voice call');
    }
    updateButtons();
  }
  async function toggleShare() {
    if (!lp) return; if (!startedAt && !sharing) { toast('You can share your screen once the other person has joined the call'); $('moreMenu').hidden = true; return; } $('moreMenu').hidden = true;
    if (NATIVE) { // the Android app: the phone itself captures the screen
      if (!sharing) { try { window.StudiesApp.shareStart(); } catch (e) { toast('Could not start screen sharing'); } } else await stopNativeShare(true);
      return;
    }
    if (!sharing && !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) { toast('This phone’s browser does not allow sharing the screen. Open the call on a laptop or computer to share, or turn on your camera to show something.', 7000); return; }
    try {
      sharing = !sharing;
      if (sharing) await lp.setScreenShareEnabled(true, { contentHint: 'detail', resolution: { width: 1920, height: 1080, frameRate: 15 } }); else await lp.setScreenShareEnabled(false);
      if (sharing) { upgradeToVideo(true); toast('You are sharing your screen. Switch to what you want to show; the call keeps going.', 6000); }
    }
    catch (e) { sharing = false; toast(e && e.name === 'NotAllowedError' ? 'Screen sharing was cancelled' : 'Could not share your screen'); }
    updateButtons();
  }
  $('popBtn').onclick = () => { $('moreMenu').hidden = true; popOut(); };
  $('vidBtn').onclick = () => switchKind(true);
  $('msgBtn').onclick = () => { $('moreMenu').hidden = true; const f = $('site'); f.src = C.group ? '/chat/group/' + C.group : (C.peer ? '/chat/' + C.peer : (C.home || '/chat')); f.setAttribute('data-ready', '1'); minimise(); };
  // Speaker: on the phone app it switches between the ear speaker (or earphones) and the loud speaker, like WhatsApp.
  let spkOn = C.kind === 'video';
  if (window.StudiesApp && window.StudiesApp.setSpeaker) { $('spkBtn').hidden = false; try { window.StudiesApp.setSpeaker(spkOn); } catch (e) { /* no audio control */ } }
  $('spkBtn').onclick = () => { spkOn = !spkOn; try { window.StudiesApp.setSpeaker(spkOn); } catch (e) { /* ignore */ } $('spkBtn').classList.toggle('on', spkOn); toast(spkOn ? 'Speaker on' : 'Speaker off', 1200); };
  $('spkBtn').classList.toggle('on', spkOn);
  $('toVideo').onclick = () => switchKind(true); $('toAudio').onclick = () => switchKind(false);
  if (!NATIVE && !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) { $('shareBtn').hidden = true; $('shareQuick').hidden = true; } // a phone's browser cannot share its screen; the app can
  $('shareBtn').onclick = toggleShare; $('stopShare').onclick = toggleShare; $('shareQuick').onclick = toggleShare;
  $('endAllBtn').onclick = async () => { if (!confirm('End this call for everyone?')) return; try { await api('/api/calls/' + C.id + '/end', {}); } catch (e) { toast(e.message); } ended = true; callGone(); if (room) room.disconnect(); goBack(); };
  async function openInvite() {
    try {
      const j = await api('/api/calls/eligible?call_id=' + encodeURIComponent(C.id)), box = $('choices'); box.textContent = '';
      if (!j.people.length) box.textContent = 'No one else to add.';
      j.people.forEach(p => { const l = document.createElement('label'); l.className = 'pick'; const c = document.createElement('input'); c.type = 'checkbox'; c.value = p.id; const n = document.createElement('span'); n.textContent = p.name; l.append(c, n); box.appendChild(l); });
      $('inviteBox').hidden = false;
    } catch (e) { toast(e.message); }
  }
  $('addBtn').onclick = openInvite; $('inviteMenu').onclick = () => { $('moreMenu').hidden = true; openInvite(); };
  $('cancelInvites').onclick = () => { $('inviteBox').hidden = true; };
  $('sendInvites').onclick = async () => {
    const ids = Array.from($('choices').querySelectorAll('input:checked')).map(x => Number(x.value)); if (!ids.length) return;
    try { const j = await api('/api/calls/' + C.id + '/invite', { user_ids: ids }); toast('Added ' + j.invited + ' to the call'); $('inviteBox').hidden = true; refresh(); } catch (e) { toast(e.message); }
  };
  window.addEventListener('beforeunload', () => { callGone(); if (room && !ended) room.disconnect(); });
  $('peerName').textContent = C.title; $('sub').textContent = 'Calling…'; updateButtons(); tellApp();
  start();
}
// ---------- clean voice: only the speaker's voice goes out, not the room ----------
// Runs on the microphone before it is sent: cuts rumble and hiss, closes a gate when nobody is speaking (it learns how noisy the room is),
// and evens out loudness. It works at 48 kHz, the same rate the call uses, so the voice is never resampled (that is what makes pitch wobble).
function voiceGateWorklet() {
  class VoiceGate extends AudioWorkletProcessor {
    constructor() { super(); this.floor = 0.004; this.gain = 0; this.open = false; this.hold = 0; }
    process(inputs, outputs) {
      const i = inputs[0] && inputs[0][0], o = outputs[0] && outputs[0][0];
      if (!i || !o) return true;
      let sum = 0; for (let k = 0; k < i.length; k++) sum += i[k] * i[k];
      const rms = Math.sqrt(sum / i.length);
      this.floor = Math.min(0.03, Math.max(0.0005, rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * (this.open ? 1.0002 : 1.0006) + 1e-7)); // learns the room's noise level; speech barely moves it
      const openAt = Math.max(0.01, this.floor * 4), closeAt = Math.max(0.006, this.floor * 2.5);
      if (rms > (this.open ? closeAt : openAt)) { this.open = true; this.hold = 130; }
      else if (this.open && --this.hold <= 0) this.open = false;
      const target = this.open ? 1 : 0.02, next = target > this.gain ? this.gain + (target - this.gain) * 0.6 : this.gain + (target - this.gain) * 0.04;
      for (let k = 0; k < o.length; k++) o[k] = i[k] * (this.gain + (next - this.gain) * (k / o.length));
      this.gain = next; return true;
    }
  }
  registerProcessor('voice-gate', VoiceGate);
}
function makeCleanVoice() {
  let ctx = null, nodes = [], lost = () => {}, howlTimer = null, howlCb = () => {};
  const api = {
    name: 'clean-voice', processedTrack: undefined,
    async prepare() {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000, latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob(['(' + voiceGateWorklet.toString() + ')()'], { type: 'application/javascript' })));
      try { await ctx.resume(); } catch (e) { /* needs a tap first */ }
      ctx.onstatechange = () => { if (ctx && ctx.state !== 'running') lost(); };
    },
    state() { return ctx ? ctx.state : 'closed'; },
    onLost(f) { lost = f; },
    onHowl(f) { howlCb = f; },
    async init(opts) {
      const src = ctx.createMediaStreamSource(new MediaStream([opts.track]));
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90; hp.Q.value = 0.7;
      const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 7600; lo.Q.value = 0.7;
      const gate = new AudioWorkletNode(ctx, 'voice-gate');
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -26; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
      const makeup = ctx.createGain(); makeup.gain.value = 1.5;
      const dst = ctx.createMediaStreamDestination();
      // Feedback guard: when two devices are close, one's speaker feeds the other's microphone and a howl builds up. A howl is a loud, very narrow, steady tone;
      // when we see one we cut just that frequency (up to 3 at once) for a few seconds, which breaks the loop.
      const notches = [0, 1, 2].map(() => { const n = ctx.createBiquadFilter(); n.type = 'notch'; n.frequency.value = 24000; n.Q.value = 14; return n; });
      const an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0;
      src.connect(hp); hp.connect(lo); lo.connect(gate); gate.connect(an);
      let prev = gate; notches.forEach(n => { prev.connect(n); prev = n; }); prev.connect(comp); comp.connect(makeup); makeup.connect(dst);
      nodes = [src, hp, lo, gate, an, ...notches, comp, makeup, dst];
      const bins = new Float32Array(an.frequencyBinCount), hz = ctx.sampleRate / an.fftSize, from = Math.floor(400 / hz), to = Math.floor(5000 / hz), until = [0, 0, 0], at = [0, 0, 0];
      let lastBin = -9, run = 0, lastTell = 0;
      clearInterval(howlTimer);
      howlTimer = setInterval(() => {
        if (!ctx || ctx.state !== 'running') return;
        const now = Date.now(); an.getFloatFrequencyData(bins);
        const part = Array.from(bins.subarray(from, to)), sorted = part.slice().sort((a, b) => a - b), median = sorted[sorted.length >> 1];
        let k = 0; for (let i = 1; i < part.length; i++) if (part[i] > part[k]) k = i;
        if (part[k] - median > 30 && part[k] > -55) {
          run = Math.abs(k - lastBin) <= 1 ? run + 1 : 1; lastBin = k;
          if (run >= 6) { // the same loud narrow tone for about half a second
            const f = (from + k) * hz; let slot = at.findIndex((x, i) => until[i] > now && Math.abs(x - f) < 70);
            if (slot < 0) { slot = 0; for (let i = 1; i < 3; i++) if (until[i] < until[slot]) slot = i; notches[slot].frequency.setTargetAtTime(f, ctx.currentTime, 0.01); at[slot] = f; }
            until[slot] = now + 6000;
            if (now - lastTell > 20000) { lastTell = now; try { howlCb(); } catch (e) { /* optional */ } }
          }
        } else run = 0;
        for (let i = 0; i < 3; i++) if (until[i] && until[i] < now) { until[i] = 0; notches[i].frequency.setTargetAtTime(24000, ctx.currentTime, 0.05); }
      }, 80); api.processedTrack = dst.stream.getAudioTracks()[0];
    },
    async restart(opts) { clearInterval(howlTimer); nodes.forEach(n => { try { n.disconnect(); } catch (e) { /* already gone */ } }); await api.init(opts); },
    async destroy() { clearInterval(howlTimer); lost = () => {}; nodes.forEach(n => { try { n.disconnect(); } catch (e) { /* already gone */ } }); nodes = []; if (ctx) { try { await ctx.close(); } catch (e) { /* already closed */ } ctx = null; } },
    close() { api.destroy(); }
  };
  return api;
}
const callCss = '*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0b141a;color:#e9edef;font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}'
  + '#stage{position:fixed;left:0;top:0;right:0;bottom:0;display:flex;flex-direction:column}'
  + '.top{position:absolute;left:0;right:0;top:0;z-index:5;display:flex;align-items:center;gap:10px;padding:calc(12px + env(safe-area-inset-top,0px)) 14px 28px;background:linear-gradient(#000a,#0000)}'
  + '.who{flex:1;text-align:center}.who b{display:block;font-size:20px}.who span{font-size:14px;opacity:.85}'
  + '.ibtn{width:46px;height:46px;border-radius:50%;border:0;background:#ffffff1f;color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}.ibtn:hover{background:#ffffff33}.ibtn.off{background:#fff;color:#111}.ibtn.red{background:#e53935;color:#fff}'
  + '#remote{flex:1;display:grid;grid-template-columns:1fr;gap:2px;width:100%}#remote[data-n="2"]{grid-template-rows:1fr 1fr}#remote[data-n="3"],#remote[data-n="4"]{grid-template-columns:1fr 1fr}'
  + '.rtile{position:relative;display:flex;align-items:center;justify-content:center;background:#111b21;overflow:hidden;min-height:0}.rtile video{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;background:#000}'
  + '.avatar{width:min(34vw,150px);height:min(34vw,150px);border-radius:50%;background:#2a3942;display:flex;align-items:center;justify-content:center;font-size:min(14vw,64px);color:#cfd8dc}.hasvideo .avatar{display:none}'
  + '.rname{display:none;position:absolute;left:12px;bottom:110px;font-size:14px;background:#0007;padding:3px 10px;border-radius:99px}.rmute{margin-left:6px}'
  + '#remote:not([data-n="1"]) .rname{display:block}.avatar img{width:100%;height:100%;border-radius:50%;object-fit:cover}'
  + '#site{position:absolute;left:0;right:0;bottom:0;top:calc(44px + env(safe-area-inset-top,0px));width:100%;height:calc(100% - 44px - env(safe-area-inset-top,0px));border:0;background:#fff}'
  + '#miniBar{position:absolute;left:0;right:0;top:0;height:calc(44px + env(safe-area-inset-top,0px));padding:env(safe-area-inset-top,0px) 10px 0;z-index:30;display:flex;align-items:center;gap:8px;background:#00a884;color:#fff;cursor:pointer;font-size:15px}#miniBar span{flex:1;font-weight:600}.ibtn.sm{width:34px;height:34px;background:#0003}.ibtn.sm.off{background:#fff;color:#111}.ibtn.sm.red{background:#e53935}'
  + '.ibtn.dim{opacity:.4}.ibtn.on{background:#25d366!important;color:#06240f!important}body:not(.mini) #remote[data-screen="1"]{display:block;position:relative}body:not(.mini) #remote[data-screen="1"] .rtile.screen{position:absolute;inset:0;z-index:1;background:#000}body:not(.mini) #remote[data-screen="1"] .rtile:not(.screen){position:absolute;right:8px;width:84px;height:112px;z-index:3;border-radius:12px;overflow:hidden;box-shadow:0 4px 14px #0008}body:not(.mini) #remote[data-screen="1"] .rtile:not(.screen) .rname{display:none}'
  + 'body.mini #stage{pointer-events:none;background:transparent}body.mini .top,body.mini .pill,body.mini #shareBar,body.mini #moreMenu,body.mini .selfwin,body.mini #toast{display:none!important}body.mini #miniBar,body.mini #remote{pointer-events:auto}'
  + 'body.mini #remote{position:fixed;right:12px;bottom:calc(90px + env(safe-area-inset-bottom,0px));width:112px;height:168px;flex:none;display:block;z-index:25;border-radius:14px;overflow:hidden;box-shadow:0 6px 20px #000a;border:1px solid #ffffff44;cursor:pointer}body.mini .rtile{height:100%}body.mini .rname,body.mini .avatar{display:none!important}body.mini.audio #remote{display:none}'
  + '.rtile.screen video{object-fit:contain}#shareBar{position:absolute;left:50%;transform:translateX(-50%);top:calc(84px + env(safe-area-inset-top,0px));z-index:9;display:flex;align-items:center;gap:12px;background:#00a884;color:#fff;padding:6px 8px 6px 16px;border-radius:99px;font-size:14px}#shareBar button{background:#0003;border:0;color:#fff;border-radius:99px;padding:6px 14px;font:inherit;cursor:pointer}'
  + '.selfwin{position:absolute;right:12px;top:calc(88px + env(safe-area-inset-top,0px));z-index:6;width:min(28vw,120px);aspect-ratio:3/4;border-radius:14px;overflow:hidden;background:#000;box-shadow:0 4px 16px #0008;border:1px solid #ffffff33}'
  + '.selfwin video{width:100%;height:100%;object-fit:cover}.selfwin.mirror video{transform:scaleX(-1)}.selfwin .ibtn{position:absolute;right:4px;bottom:4px;width:32px;height:32px;background:#0009}#selfMute{position:absolute;left:6px;top:6px;font-size:14px}'
  + '.pill{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(22px + env(safe-area-inset-bottom,0px));z-index:7;display:flex;gap:12px;padding:10px 14px;background:#1f2c34f2;border-radius:99px;box-shadow:0 6px 24px #0009}'
  + '#toast{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(110px + env(safe-area-inset-bottom,0px));z-index:9;background:#000b;color:#fff;padding:8px 16px;border-radius:99px;font-size:14px;opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap}'
  + '#moreMenu{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(100px + env(safe-area-inset-bottom,0px));z-index:8;width:min(320px,92vw);background:#1f2c34;border-radius:16px;padding:10px;box-shadow:0 8px 30px #000a}'
  + '#moreMenu button.row{display:block;width:100%;text-align:left;background:none;border:0;color:#fff;padding:12px;border-radius:10px;font:inherit;cursor:pointer}#moreMenu button.row:hover{background:#ffffff14}#moreMenu label{display:block;font-size:13px;opacity:.8;margin:8px 4px 0}#moreMenu select{width:100%;padding:9px;border-radius:10px;border:1px solid #ffffff33;background:#111b21;color:#fff;font:inherit;margin-top:4px}'
  + '#failed,#inviteBox{position:absolute;left:0;top:0;right:0;bottom:0;z-index:20;background:#0b141aee;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}[hidden]{display:none!important}'
  + '#failed h2{margin:0;font-size:24px}#failed p{margin:0;opacity:.8}.btnrow{display:flex;gap:12px;margin-top:10px}.tbtn{padding:12px 26px;border-radius:99px;border:1px solid #ffffff44;background:#1f2c34;color:#fff;font:inherit;cursor:pointer}.tbtn.go{background:#00a884;border-color:#00a884}'
  + '#inviteBox .card{background:#1f2c34;border-radius:16px;padding:16px;width:min(420px,100%);max-height:70vh;overflow:auto;text-align:left}label.pick{display:flex;gap:12px;padding:10px 4px;align-items:center}label.pick input{width:auto}'
  + 'html,body{background:radial-gradient(120% 80% at 50% 0%,#12336b 0%,#0a1430 55%,#060b1a 100%)}.rtile{background:transparent}.avatar{width:min(46vw,190px);height:min(46vw,190px);font-size:min(18vw,76px);background:linear-gradient(135deg,#2a7be4,#7a4fd6);color:#fff;box-shadow:0 0 0 9px #38b0f826,0 0 0 20px #38b0f811}'
  + '.who b{font-size:24px}.who span{font-size:15px;opacity:.8}.pill{background:#0f1f45f2;gap:18px;padding:12px 20px;border:1px solid #ffffff14}.pill .ibtn{width:56px;height:56px}.ibtn{background:#ffffff22}.ibtn.red{background:#e5393b;width:62px!important;height:62px!important}.ibtn.on{background:#38b0f8!important;color:#04122b!important}'
  + '#miniBar{background:#1d5fb5}.tbtn{background:#16295a}.tbtn.go{background:#2a7be4;border-color:#2a7be4}#moreMenu,#inviteBox .card{background:#0f1f45}#failed,#inviteBox{background:#0a1430ee}';
const ICON = {
  spk: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  cam: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M12 12V8M9.5 10.5L12 8l2.5 2.5"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  end: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M12 9c-3.2 0-6.2 1-8.6 2.8a1.5 1.5 0 0 0-.2 2.2l1.4 1.5a1.5 1.5 0 0 0 2 .1l2-1.5a1.5 1.5 0 0 0 .6-1.3V12a11 11 0 0 1 6.8 0v.8a1.5 1.5 0 0 0 .6 1.3l2 1.5a1.5 1.5 0 0 0 2-.1l1.4-1.5a1.5 1.5 0 0 0-.2-2.2C18.200 10 15.200 9 12 9z"/></svg>',
  add: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="8" r="4"/><path d="M2.500 20a7.500 7.500 0 0 1 15 0M19 8v6M16 11h6"/></svg>',
  min: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  flip: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.500-6.200L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.500 6.200L3 16M3 21v-5h5"/></svg>'
};
function callPage(data) {
  const video = data.kind === 'video';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a1430"><title>StudiesHub call</title><style>' + callCss + '</style></head><body class="' + (video ? 'video' : 'audio') + '"><iframe id="site" title="StudiesHub" hidden></iframe><div id="stage">'
    + '<div id="miniBar" hidden><span id="miniText">Tap to return to call</span><button type="button" class="ibtn sm" id="miniMic" title="Mute">' + ICON.mic + '</button><button type="button" class="ibtn sm red" id="miniEnd" title="End call">' + ICON.end + '</button></div>'
    + '<div class="top"><button type="button" class="ibtn" id="minBtn" title="Minimise">' + ICON.min + '</button><div class="who"><b><span id="peerName"></span><span id="peerMute" hidden> 🔇</span></b><span id="sub">Connecting…</span></div><button type="button" class="ibtn" id="addBtn" title="Add people">' + ICON.add + '</button></div>'
    + '<div id="remote" data-n="0"></div>'
    + (video ? '<div id="selfWin" class="selfwin mirror"><video id="selfVid" autoplay playsinline muted></video><span id="selfMute" hidden>🔇</span><button type="button" class="ibtn" id="flipBtn" title="Flip camera">' + ICON.flip + '</button></div>' : '<div id="selfWin" class="selfwin mirror" hidden><video id="selfVid" autoplay playsinline muted></video><span id="selfMute" hidden>🔇</span><button type="button" class="ibtn" id="flipBtn" title="Flip camera">' + ICON.flip + '</button></div>')
    + '<div id="toast"></div>'
    + '<div id="shareBar" hidden><span>You’re sharing your screen</span><button type="button" id="stopShare">Stop</button></div>'
    + '<div id="moreMenu" hidden><button type="button" class="row" id="msgBtn">Send message</button><div hidden><button type="button" id="inviteMenu"></button><button type="button" id="shareBtn"></button><button type="button" id="toVideo"></button><button type="button" id="toAudio"></button><button type="button" id="popBtn"></button><button type="button" id="endAllBtn"></button><select id="audioDevice"><option value="">Default</option></select><select id="videoDevice"></select></div></div>'
    + '<div class="pill"><button type="button" class="ibtn" id="moreBtn" title="More">' + ICON.more + '</button><button type="button" class="ibtn" id="shareQuick" title="Share your screen">' + ICON.share + '</button>' + (video ? '<button type="button" class="ibtn" id="camBtn" title="Camera">' + ICON.cam + '</button><button type="button" class="ibtn" id="vidBtn" title="Switch to video call" hidden>' + ICON.cam + '</button>' : '<button type="button" class="ibtn" id="camBtn" title="Camera" hidden>' + ICON.cam + '</button><button type="button" class="ibtn dim" id="vidBtn" title="Switch to video call">' + ICON.cam + '</button>')
    + '<button type="button" class="ibtn" id="spkBtn" title="Speaker" hidden>' + ICON.spk + '</button><button type="button" class="ibtn" id="micBtn" title="Mute">' + ICON.mic + '</button><button type="button" class="ibtn red" id="endBtn" title="End call">' + ICON.end + '</button></div>'
    + '<div id="failed" hidden><h2>Couldn’t make call</h2><p id="whyText"></p><div class="btnrow"><button type="button" class="tbtn" id="cancelBtn">Cancel</button><button type="button" class="tbtn go" id="againBtn">Call again</button></div></div>'
    + '<div id="inviteBox" hidden><div class="card"><b>Add people</b><div id="choices"></div><div class="btnrow"><button type="button" class="tbtn" id="cancelInvites">Cancel</button><button type="button" class="tbtn go" id="sendInvites">Add</button></div></div></div>'
    + '</div><script>window.__CALL=' + JSON.stringify(data).replace(/</g, '\\u003c') + ';</script><script>' + voiceGateWorklet.toString() + makeCleanVoice.toString() + ';window.makeCleanVoice=makeCleanVoice;</script><script src="https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.umd.min.js"></script><script>(' + callScreen.toString() + ')();</script></body></html>';
}

const clientScript = '(' + function() {
  const path=location.pathname, group=path.match(/^\/chat\/group\/(\d+)$/), peer=path.match(/^\/chat\/(\d+)$/)||(window.__chatPeer?[0,String(window.__chatPeer)]:null), chat=!!(group||peer);
  const post=(url,body)=>fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Request failed');return j;});
  let ring=null,ringT=null,shownId=null;
  // On a laptop a call opens in its own small window (like WhatsApp on a computer) and an incoming call is a small card, so the site is never taken over.
  const LAPTOP=!window.StudiesApp&&!!(window.matchMedia&&matchMedia('(min-width: 900px) and (pointer: fine)').matches);
  let callWin=null;
  function callWinOpen(){return !!(callWin&&!callWin.closed)}
  function openCallWindow(){if(!LAPTOP)return null;try{const w=Math.min(420,screen.availWidth-40),h=Math.min(660,screen.availHeight-80);callWin=window.open('about:blank','shcall','popup=yes,resizable=yes,width='+w+',height='+h+',left='+Math.max(0,screen.availWidth-w-30)+',top=60');if(callWin){try{callWin.document.title='Studies Hub call';callWin.document.body.style.cssText='margin:0;background:#0b141a'}catch(e){}}}catch(e){callWin=null}return callWin}
  function goToCall(url,w){if(LAPTOP&&w&&!w.closed){w.location.href=url;try{w.focus()}catch(e){}return}location.href=url}
  function dropCallWindow(w){try{if(w&&!w.closed)w.close()}catch(e){}}
  function stopRing(){if(ringT){clearInterval(ringT);ringT=null}if(navigator.vibrate)try{navigator.vibrate(0)}catch(e){}}
  function startRing(){stopRing();const buzz=()=>{if(navigator.vibrate)try{navigator.vibrate([400,200,400])}catch(e){}try{ring=ring||new (window.AudioContext||window.webkitAudioContext)();if(ring.state==='suspended')ring.resume().catch(()=>{});[0,0.5].forEach(d=>{const o=ring.createOscillator(),g=ring.createGain();o.frequency.value=d?480:440;g.gain.value=0.08;o.connect(g);g.connect(ring.destination);o.start(ring.currentTime+d);o.stop(ring.currentTime+d+0.4)})}catch(e){}};buzz();ringT=setInterval(buzz,2500)}
  function incoming(){fetch('/api/calls/incoming',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():{calls:[]}).then(j=>{const c=(j.calls||[])[0];let b=document.getElementById('incomingCallBar');
    if(window.StudiesApp&&window.StudiesApp.incomingCall){ /* the Android app: a normal notification banner at the top, no full-screen takeover, no in-page sound */
      if(!c){if(shownId){try{window.StudiesApp.incomingEnd(shownId)}catch(e){}shownId=null}}
      else if(shownId!==c.id){shownId=c.id;try{window.StudiesApp.incomingCall(c.id,c.group_name||c.caller_name,(c.group_name?c.caller_name+' \u00b7 ':'')+'Incoming '+(c.kind==='video'?'video':'voice')+' call','/avatar/'+c.caller_id)}catch(e){}}
      return}
    if(!c){if(b)b.remove();shownId=null;stopRing();return}
    if(b&&shownId===c.id)return;if(b)b.remove();shownId=c.id;
    b=document.createElement('div');b.id='incomingCallBar';b.style.cssText=LAPTOP?'position:fixed;right:20px;top:20px;width:340px;box-sizing:border-box;z-index:99999;background:#0b141a;border:1px solid #2a3942;border-radius:16px;box-shadow:0 12px 40px #000a;color:#e9edef;display:flex;flex-direction:column;align-items:center;padding:22px 18px 20px;text-align:center;font-family:system-ui,-apple-system,sans-serif':'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;background:#0b141af2;color:#e9edef;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:12vh 24px 12vh;text-align:center;font-family:system-ui,-apple-system,sans-serif';
    const top=document.createElement('div');const who=document.createElement('div');who.textContent=c.group_name||c.caller_name;who.style.cssText=LAPTOP?'font-size:20px;font-weight:600':'font-size:28px;font-weight:600';const sub=document.createElement('div');sub.textContent=(c.group_name?c.caller_name+' · ':'')+'Incoming '+(c.kind==='video'?'video':'voice')+' call…';sub.style.cssText='margin-top:8px;opacity:.8;font-size:16px';
    const av=document.createElement('div');av.textContent=(c.caller_name||'?').trim().charAt(0).toUpperCase();av.style.cssText=(LAPTOP?'width:84px;height:84px;margin:14px auto 0;font-size:36px;':'width:140px;height:140px;margin:36px auto 0;font-size:60px;')+'border-radius:50%;background:#2a3942;display:flex;align-items:center;justify-content:center;color:#cfd8dc;overflow:hidden';if(c.caller_id&&!c.group_name){const ph=document.createElement('img');ph.alt='';ph.style.cssText='width:100%;height:100%;object-fit:cover';ph.onload=()=>{av.textContent='';av.appendChild(ph)};ph.src='/avatar/'+c.caller_id}top.append(who,sub,av);
    const row=document.createElement('div');row.style.cssText=LAPTOP?'display:flex;gap:44px;align-items:center;margin-top:20px':'display:flex;gap:64px;align-items:center';
    function round(label,color,yes){const w=document.createElement('div');const x=document.createElement('button');x.type='button';x.setAttribute('aria-label',label);x.style.cssText=(LAPTOP?'width:56px;height:56px;':'width:72px;height:72px;')+'border-radius:50%;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#fff;background:'+color;x.innerHTML=yes?'<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M6.6 3.5h2.7l1.5 3.8-1.9 1.4a11.5 11.5 0 0 0 5.4 5.4l1.4-1.9 3.8 1.5v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg>':'<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" style="transform:rotate(135deg)"><path d="M6.6 3.5h2.7l1.5 3.8-1.9 1.4a11.5 11.5 0 0 0 5.4 5.4l1.4-1.9 3.8 1.5v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg>';
      const l=document.createElement('div');l.textContent=label;l.style.cssText='margin-top:8px;font-size:14px;opacity:.85';x.onclick=()=>{x.disabled=true;stopRing();const aw=yes?openCallWindow():null;post('/api/calls/'+encodeURIComponent(c.id)+'/'+(yes?'accept':'decline'),{}).then(r=>{if(yes){b.remove();goToCall(r.url,aw)}else{b.remove();shownId=null;incoming()}}).catch(e=>{dropCallWindow(aw);alert(e.message);b.remove();shownId=null})};w.append(x,l);row.appendChild(w)}
    round('Decline','#e53935',false);round('Accept','#00a884',true);b.append(top,row);document.body.appendChild(b);startRing()}).catch(()=>{})}
  if(chat&&!document.querySelector('[data-selfchat]')){const h=document.querySelector('.chat-head');if(h&&!document.getElementById('callingBar')){const bar=document.createElement('div');bar.id='callingBar';bar.style.cssText='display:flex;gap:2px;align-items:center;margin-left:auto;flex:none';function btn(label,kind,icon){const b=document.createElement('button');b.type='button';b.setAttribute('aria-label',label);b.title=label;b.innerHTML=icon;b.style.cssText='background:none;border:0;box-shadow:none;margin:0;padding:9px;width:auto;border-radius:50%;line-height:0;color:var(--fg,inherit);cursor:pointer';b.onclick=()=>start(kind);bar.appendChild(b)}btn('Video call','video','<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5z"/></svg>');btn('Voice call','audio','<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M6.6 3.5h2.7l1.5 3.8-1.9 1.4a11.5 11.5 0 0 0 5.4 5.4l1.4-1.9 3.8 1.5v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg>');h.appendChild(bar)}
    var startBusy=false;async function start(kind){if(startBusy)return;startBusy=true;setTimeout(function(){startBusy=false},5000);var inCall=false;try{inCall=window.parent!==window&&!!window.parent.__inCall}catch(e){}if(inCall||callWinOpen()){var bn=document.createElement('div');bn.textContent='You are on a call \u00b7 tap to return to call';bn.style.cssText='position:fixed;left:12px;right:12px;bottom:72px;z-index:99999;background:#00a884;color:#fff;padding:14px;border-radius:12px;text-align:center;font:600 15px system-ui;cursor:pointer';bn.onclick=function(){if(callWinOpen()){try{callWin.focus()}catch(e){}}else{try{window.parent.postMessage('sh-expand-call','*')}catch(e){}}bn.remove()};document.body.appendChild(bn);setTimeout(function(){bn.remove()},5000);return}try{let body={kind};if(group){const r=await fetch('/api/calls/eligible?group_id='+group[1],{credentials:'same-origin'}),j=await r.json();if(!r.ok)throw Error(j.error||'Could not load group members.');if(!j.people.length)throw Error('No other group members to invite.');const overlay=document.createElement('div');overlay.style.cssText='position:fixed;inset:0;z-index:9998;background:#0009;display:grid;place-items:center;padding:16px';const box=document.createElement('div');box.style.cssText='background:var(--card,#101e30);color:var(--fg,inherit);border:1px solid var(--line,#344);border-radius:16px;padding:16px;width:min(440px,100%);max-height:80vh;overflow:auto';const title=document.createElement('h3');title.textContent='Choose participants';box.appendChild(title);const checks=[];j.people.forEach(p=>{const l=document.createElement('label');l.style.cssText='display:flex;gap:10px;padding:8px 0';const c=document.createElement('input');c.type='checkbox';c.checked=true;c.value=p.id;c.style.width='auto';const n=document.createElement('span');n.textContent=p.name;l.append(c,n);box.appendChild(l);checks.push(c)});const go=document.createElement('button');go.textContent='Start call';go.onclick=async()=>{body.group_id=Number(group[1]);body.invited_user_ids=checks.filter(c=>c.checked).map(c=>Number(c.value));if(!body.invited_user_ids.length){alert('Select at least one participant.');return}const gw=openCallWindow();try{const j=await post('/api/calls/start',body);goToCall(j.url,gw)}catch(e){dropCallWindow(gw);alert(e.message)}overlay.remove()};const cancel=document.createElement('button');cancel.textContent='Cancel';cancel.style.marginLeft='8px';cancel.onclick=()=>overlay.remove();box.append(go,cancel);overlay.appendChild(box);overlay.onclick=e=>{if(e.target===overlay)overlay.remove()};document.body.appendChild(overlay)}else{body.peer_id=Number(peer[1]);const pw=openCallWindow();try{const j=await post('/api/calls/start',body);goToCall(j.url,pw)}catch(e){dropCallWindow(pw);throw e}}}catch(e){alert(e.message||'Could not start call.')}}
  }
  if(window.parent===window){incoming();setInterval(incoming,2000);}
  else{try{if(window.parent.__inCall&&!document.getElementById('onCallBar')){const ob=document.createElement('div');ob.id='onCallBar';ob.textContent='You are on a call \u00b7 tap to return to the call';ob.style.cssText='position:fixed;left:0;right:0;top:0;z-index:99998;background:#00a884;color:#fff;padding:8px 12px;text-align:center;font:600 14px system-ui,sans-serif;cursor:pointer';ob.onclick=function(){try{window.parent.postMessage('sh-expand-call','*')}catch(e){}};document.body.appendChild(ob);document.body.style.paddingTop='34px'}}catch(e){}}
}.toString() + ')();';
module.exports = { registerCalling, clientScript };
