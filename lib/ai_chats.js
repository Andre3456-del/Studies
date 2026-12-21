'use strict';
// The assistant as its own page (/assistant): a list of earlier chats you can open from the menu, a fresh chat each day,
// and the same question box as the chat apps. Chats are kept per person on the server (table ai_convos + ai_chat_log.conv).
module.exports = function (app, { db, layout, esc, on }) {
  db.exec('CREATE TABLE IF NOT EXISTS ai_convos(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS ai_convos_user ON ai_convos(user_id, updated_at)');
  try { db.exec('ALTER TABLE ai_chat_log ADD COLUMN conv INTEGER'); } catch (e) { /* already there */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS ai_chat_log_conv ON ai_chat_log(conv, id)'); } catch (e) { /* fine */ }

  // The chat a new question belongs to: the one the page names, or a new chat named after the question.
  function resolve(uid, convId, firstQ) {
    const now = Date.now(), id = Number(convId) || 0;
    if (id) { const c = db.prepare('SELECT id FROM ai_convos WHERE id=? AND user_id=?').get(id, uid); if (c) { db.prepare('UPDATE ai_convos SET updated_at=? WHERE id=?').run(now, id); return id; } }
    const title = String(firstQ || 'New chat').replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat';
    return Number(db.prepare('INSERT INTO ai_convos(user_id,title,created_at,updated_at) VALUES(?,?,?,?)').run(uid, title, now, now).lastInsertRowid);
  }

  // Chats from before this page existed become one chat called "Earlier chat", once.
  function adoptOld(uid) {
    if (db.prepare('SELECT 1 FROM ai_convos WHERE user_id=? LIMIT 1').get(uid)) return;
    const o = db.prepare('SELECT COUNT(*) n, MAX(created_at) b FROM ai_chat_log WHERE user_id=? AND conv IS NULL').get(uid);
    if (!o || !o.n) return;
    const first = db.prepare("SELECT content FROM ai_chat_log WHERE user_id=? AND conv IS NULL AND role='user' ORDER BY id LIMIT 1").get(uid);
    const id = Number(db.prepare('INSERT INTO ai_convos(user_id,title,created_at,updated_at) VALUES(?,?,?,?)').run(uid, first ? String(first.content).slice(0, 60) : 'Earlier chat', o.b, o.b).lastInsertRowid);
    db.prepare('UPDATE ai_chat_log SET conv=? WHERE user_id=? AND conv IS NULL').run(id, uid);
  }

  app.get('/api/convos', (req, res) => {
    if (!req.user) return res.status(401).json({ chats: [] });
    adoptOld(req.user.id);
    res.json({ chats: db.prepare('SELECT id, title, updated_at at FROM ai_convos WHERE user_id=? ORDER BY updated_at DESC LIMIT 120').all(req.user.id) });
  });
  app.get('/api/convos/:id(\\d+)', (req, res) => {
    if (!req.user) return res.status(401).json({ messages: [] });
    const c = db.prepare('SELECT id, title FROM ai_convos WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
    if (!c) return res.status(404).json({ messages: [] });
    res.json({ title: c.title, messages: db.prepare('SELECT id, role, content FROM ai_chat_log WHERE user_id=? AND conv=? ORDER BY id LIMIT 400').all(req.user.id, c.id) });
  });
  app.post('/api/convos/:id(\\d+)/delete', (req, res) => {
    if (!req.user) return res.status(401).json({});
    const id = Number(req.params.id);
    if (db.prepare('SELECT 1 FROM ai_convos WHERE id=? AND user_id=?').get(id, req.user.id)) {
      db.prepare('DELETE FROM ai_chat_log WHERE user_id=? AND conv=?').run(req.user.id, id);
      db.prepare('DELETE FROM ai_convos WHERE id=?').run(id);
    }
    res.json({ ok: true });
  });
  app.post('/api/convos/:id(\\d+)/rename', (req, res) => {
    if (!req.user) return res.status(401).json({});
    const t = String((req.body && req.body.title) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (t) db.prepare('UPDATE ai_convos SET title=? WHERE id=? AND user_id=?').run(t, Number(req.params.id), req.user.id);
    res.json({ ok: true });
  });

  app.get('/assistant', (req, res) => {
    if (!req.user) return res.redirect('/login?next=/assistant');
    res.set('Cache-Control', 'no-store');
    const first = esc(String(req.user.name || '').trim().split(/\s+/)[0] || '');
    const body = on() ? `<div class="apg" id="ap" data-first="${first}">
<header class="aph"><button type="button" id="apMenu" aria-label="Chats"><svg viewBox="0 0 24 24"><path d="M4 8h16M4 16h10"/></svg></button><b id="apTitle">New chat</b><span><button type="button" id="apNew" aria-label="New chat"><svg viewBox="0 0 24 24"><path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/></svg></button><button type="button" id="apBack" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span></header>
<main id="apLog"></main>
<form id="apForm" class="apc"><div id="apChip" hidden></div><textarea id="apIn" rows="1" placeholder="Ask Studies Hub" maxlength="1000"></textarea><div class="apr"><button type="button" id="apAtt" aria-label="Attach"><svg viewBox="0 0 24 24"><path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3L14.5 7"/></svg></button><input type="file" id="apFile" hidden accept="image/*,.pdf,.docx,.pptx,.xlsx,.txt,.csv"><button type="button" id="apMic" aria-label="Voice"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><button type="submit" id="apSend" aria-label="Send" disabled><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></div></form>
<div id="apScrim" hidden></div>
<aside id="apDrawer"><div class="apdh">Studies Hub</div><div class="apdl" id="apList"></div><div class="apdf"><input id="apSearch" placeholder="Search" autocomplete="off"><button type="button" id="apNew2" aria-label="New chat"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button></div></aside>
</div>` : '<div class="apg"><main style="padding:40px 24px;text-align:center">The assistant is not set up yet.</main></div>';
    res.send(layout('Assistant', `<style>${CSS}</style>${body}<script>${on() ? CLIENT : ''}</script>`, req.user, { hideTop: true, noAI: true, noPushBar: true, noFeedback: true }));
  });

  return { resolve };
};

const CSS = String.raw`
html,body{height:100%;overscroll-behavior:none}
.apg{position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font-size:16px}
.apg svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.apg button{background:none;border:0;color:inherit;font:inherit;padding:0;box-shadow:none;cursor:pointer}
.aph{display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top,0px));border-bottom:1px solid var(--line);flex:none}
.aph>button,.aph span button{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.aph>button:active,.aph span button:active{background:var(--panel)}
.aph b{flex:1;min-width:0;font-size:17px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aph span{display:flex;gap:2px}
#apLog{flex:1;overflow-y:auto;padding:16px 16px 8px;display:flex;flex-direction:column;gap:18px;-webkit-overflow-scrolling:touch}
.apw{flex:1;display:flex;align-items:center;justify-content:center;text-align:center;font-size:30px;font-weight:600;opacity:.92;padding-bottom:12vh}
.apu{align-self:flex-end;max-width:86%;background:rgba(58,160,240,.22);border:1px solid var(--line);border-radius:18px 18px 4px 18px;padding:10px 14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45}
.apb{align-self:stretch;line-height:1.6;overflow-wrap:anywhere;max-width:760px}
.apb p{margin:0 0 .75em}.apb ul,.apb ol{margin:0 0 .75em;padding-left:1.4em}.apb li{margin:.2em 0}.apb h3,.apb h4{margin:.9em 0 .4em;font-size:1.05em}
.apb code{background:var(--panel);padding:1px 6px;border-radius:6px;font-size:.92em}
.apb pre{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px;overflow-x:auto;margin:0 0 .75em}.apb pre code{background:none;padding:0}
.apb img{display:block;max-width:100%;height:auto;margin:8px 0;border-radius:12px;background:#fff}
.apt{display:flex;gap:4px;margin-top:6px}.apt button{width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;opacity:.65}.apt button:active{background:var(--panel)}.apt svg{width:18px;height:18px}
.apd{display:inline-flex;gap:5px;padding:8px 0}.apd i{width:8px;height:8px;border-radius:50%;background:var(--mut);animation:apd 1s infinite ease-in-out}.apd i:nth-child(2){animation-delay:.15s}.apd i:nth-child(3){animation-delay:.3s}
@keyframes apd{0%,80%,100%{opacity:.25}40%{opacity:1}}
.ape{color:#ff8a8a}
.apc{flex:none;margin:8px 12px;margin-bottom:max(12px,env(safe-area-inset-bottom,0px));background:var(--panel);border:1px solid var(--line);border-radius:24px;padding:10px 12px 8px;display:flex;flex-direction:column;gap:4px}
#apIn{width:100%;box-sizing:border-box;background:transparent;border:0;outline:0;color:inherit;font:inherit;resize:none;max-height:150px;padding:4px 2px;box-shadow:none}
#apIn::placeholder{color:var(--mut)}
.apr{display:flex;justify-content:flex-end;gap:8px;align-items:center}
.apr button{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center}
#apMic.on{background:#e5484d;color:#fff}
#apAtt{margin-right:auto}
${require('./mathfmt').css}
#apChip{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:14px;padding:6px 6px 6px 12px;font-size:14px;align-self:flex-start;max-width:100%;box-sizing:border-box}#apChip[hidden]{display:none}#apChip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#apChip button{width:24px;height:24px;flex:none;opacity:.7}#apChip svg{width:15px;height:15px}
.apt button.on{opacity:1;color:var(--blue)}
#apSend{background:var(--blue);color:#fff}#apSend:disabled{opacity:.35}
#apScrim{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2}#apScrim[hidden]{display:none}
#apDrawer{position:fixed;top:0;bottom:0;left:0;width:min(84vw,330px);background:var(--bg);border-right:1px solid var(--line);z-index:3;display:flex;flex-direction:column;transform:translateX(-102%);transition:transform .22s ease;padding-top:env(safe-area-inset-top,0px)}
#apDrawer.on{transform:none}
@media (min-width:1024px){
.apg{left:var(--side,0px);padding-left:300px}
#apDrawer{position:absolute;width:300px;transform:none;transition:none;z-index:1;background:transparent}
#apScrim{display:none!important}#apMenu{display:none}
.aph{padding-left:20px}
#apLog{padding-inline:max(24px,calc((100% - 780px)/2))}
.apc{width:min(780px,calc(100% - 48px));margin-inline:auto;box-sizing:border-box;margin-bottom:20px}
.apw{font-size:36px}
.apdh{padding-top:20px}
}
.apdh{padding:18px 18px 8px;font-size:20px;font-weight:700}
.apdl{flex:1;overflow-y:auto;padding:4px 10px}
.apdl h5{margin:16px 8px 6px;font-size:13px;font-weight:600;color:var(--mut)}
.apdi{display:flex;align-items:center;border-radius:12px}.apdi.on{background:var(--panel)}
.apdi button.t{flex:1;min-width:0;text-align:left;padding:11px 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.apdi button.x{width:36px;height:36px;opacity:.5;flex:none}.apdi svg{width:17px;height:17px}
.apdf{display:flex;gap:8px;padding:10px 12px;padding-bottom:max(12px,env(safe-area-inset-bottom,0px));border-top:1px solid var(--line)}
#apSearch{flex:1;min-width:0;box-sizing:border-box;background:var(--panel);border:1px solid var(--line);border-radius:22px;padding:10px 14px;color:inherit;font:inherit;outline:0}
#apNew2{width:44px;height:44px;border-radius:50%;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;flex:none}
`;

const CLIENT = String.raw`(function(){
var ap=document.getElementById('ap');if(!ap)return;
var log=document.getElementById('apLog'),inp=document.getElementById('apIn'),send=document.getElementById('apSend'),mic=document.getElementById('apMic'),attBtn=document.getElementById('apAtt'),fileIn=document.getElementById('apFile'),chip=document.getElementById('apChip'),title=document.getElementById('apTitle'),drawer=document.getElementById('apDrawer'),scrim=document.getElementById('apScrim'),list=document.getElementById('apList'),search=document.getElementById('apSearch');
var conv=0,h=[],busy=false,att=null,pendingAtt=0,speakBtn=null,chats=[],R=null,FIRST=ap.getAttribute('data-first')||'';
var COPY='<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',BIN='<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
var SPK='<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',CLOSE='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
// Read an answer aloud with the phone's own voice (Nigerian English when it has one). Tap again to stop.
function stopSpeak(){try{window.speechSynthesis&&speechSynthesis.cancel()}catch(e){}if(speakBtn)speakBtn.classList.remove('on');speakBtn=null}
function speak(text,btn){if(speakBtn===btn){stopSpeak();return}stopSpeak();
 var t=String(text||'').replace(/\s+/g,' ').trim();if(!t)return;
 var parts=t.match(/[^.!?\n]+[.!?]*\s*/g)||[t],chunks=[],cur='';parts.forEach(function(p){if((cur+p).length>180&&cur){chunks.push(cur);cur=p}else cur+=p});if(cur)chunks.push(cur);
 var vs=speechSynthesis.getVoices()||[],v=null;['en-NG','en-GB','en-US','en'].some(function(l){return v=vs.filter(function(x){return (x.lang||'').replace('_','-').indexOf(l)===0})[0]});
 speakBtn=btn;btn.classList.add('on');
 chunks.forEach(function(c,i){var u=new SpeechSynthesisUtterance(c);if(v){u.voice=v;u.lang=v.lang}else u.lang='en-NG';u.rate=1;
  if(i===chunks.length-1){u.onend=u.onerror=function(){if(speakBtn===btn){btn.classList.remove('on');speakBtn=null}}}else u.onerror=function(){stopSpeak()};
  speechSynthesis.speak(u)})}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function down(){log.scrollTop=log.scrollHeight}
function J(u,o){return fetch(u,Object.assign({credentials:'same-origin',headers:{'Content-Type':'application/json'}},o||{}))}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function inl(s){return esc(s).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g,'$1<i>$2</i>').replace(/\x60([^\x60]+)\x60/g,'<code>$1</code>')}
// A small, safe formatter: paragraphs, bullet and numbered lists, headings, bold, code and pictures. Everything is escaped first.
var MF=${require('./mathfmt').clientSrc};
function fmt(t){var imgs=[],mq=MF.protect(String(t));t=mq.text;t=String(t).replace(/\[\[img:(\d+)\]\]/g,function(_,n){imgs.push(n);return ''});
 var out='',parts=t.split('\x60\x60\x60');
 parts.forEach(function(seg,i){
  if(i%2){out+='<pre><code>'+esc(seg.replace(/^[a-z]*\n/,'').replace(/\n$/,''))+'</code></pre>';return}
  var lines=seg.split('\n'),mode='',buf=[];
  function flush(){if(mode==='p'&&buf.length)out+='<p>'+buf.join('<br>')+'</p>';else if(mode==='ul'||mode==='ol')out+='<'+mode+'>'+buf.map(function(x){return '<li>'+x+'</li>'}).join('')+'</'+mode+'>';buf=[];mode=''}
  lines.forEach(function(l){var m;
   if(!l.trim()){flush();return}
   if((m=l.match(/^\s*#{1,4}\s+(.*)$/))){flush();out+='<h3>'+inl(m[1])+'</h3>';return}
   if((m=l.match(/^\s*[-*•]\s+(.*)$/))){if(mode!=='ul'){flush();mode='ul'}buf.push(inl(m[1]));return}
   if((m=l.match(/^\s*\d+[.)]\s+(.*)$/))){if(mode!=='ol'){flush();mode='ol'}buf.push(inl(m[1]));return}
   if(mode!=='p'){flush();mode='p'}buf.push(inl(l))});
  flush()});
 imgs.forEach(function(n){out+='<img src="/ai-img/'+n+'" alt="Picture from the assistant" loading="lazy">'});
 return mq.back(out)}
function welcome(){log.innerHTML='';var w=el('div','apw',FIRST?'Hi '+FIRST:'Hi');log.appendChild(w)}
function addMe(t){var w=log.querySelector('.apw');if(w)w.remove();var d=el('div','apu',t);log.appendChild(d);down()}
function addBot(t){var w=log.querySelector('.apw');if(w)w.remove();var d=el('div','apb'),b=el('div');b.innerHTML=fmt(t);d.appendChild(b);var a=el('div','apt'),c=el('button');c.type='button';c.innerHTML=COPY;c.setAttribute('aria-label','Copy');c.onclick=function(){var x=b.innerText;if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(x).catch(function(){})};a.appendChild(c);if(window.speechSynthesis&&window.SpeechSynthesisUtterance){var sp=el('button');sp.type='button';sp.innerHTML=SPK;sp.setAttribute('aria-label','Listen');sp.onclick=function(){speak(b.innerText,sp)};a.appendChild(sp)}d.appendChild(a);[].forEach.call(b.querySelectorAll('img'),function(i){i.onload=down});log.appendChild(d);down();return d}
function dots(){var d=el('div','apb'),s=el('span','apd');s.appendChild(el('i'));s.appendChild(el('i'));s.appendChild(el('i'));d.appendChild(s);log.appendChild(d);down();return d}
function setTitle(t){title.textContent=t||'New chat'}
function gate(){send.disabled=busy||!(inp.value.trim()||att)}
function grow(){inp.style.height='auto';inp.style.height=Math.min(150,inp.scrollHeight)+'px'}
inp.addEventListener('input',function(){grow();gate()});
inp.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone|iPad/i.test(navigator.userAgent)){e.preventDefault();ap.querySelector('#apForm').requestSubmit()}});
function newChat(){stopSpeak();dropAtt();conv=0;h=[];setTitle('New chat');welcome();closeMenu();inp.value='';grow();gate();markOn();try{history.replaceState(null,'','/assistant')}catch(e){}}
function openChat(id){stopSpeak();closeMenu();J('/api/convos/'+id).then(function(r){return r.json()}).then(function(j){conv=id;h=[];log.innerHTML='';setTitle(j.title);(j.messages||[]).forEach(function(m){h.push({role:m.role,content:m.content});if(m.role==='user')addMe(m.content);else addBot(m.content)});if(!h.length)welcome();down();markOn();try{history.replaceState(null,'','/assistant?c='+id)}catch(e){}}).catch(function(){})}
function ask(q,tries){var w=dots();busy=true;gate();
 J('/api/chat',{method:'POST',body:JSON.stringify({messages:h.slice(-10),conv:conv,attach:pendingAtt||undefined})}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{ok:r.ok,j:j}})}).then(function(x){var j=x.j||{};w.remove();
  if(j.reply){h.push({role:'assistant',content:j.reply});if(j.conv&&j.conv!==conv){conv=j.conv;try{history.replaceState(null,'','/assistant?c='+conv)}catch(e){}}pendingAtt=0;addBot(j.reply);busy=false;gate();loadList();return}
  if(tries<1&&!j.error){return ask(q,tries+1)}
  fail(j.error||'I could not get an answer just now.',q)}).catch(function(){w.remove();if(tries<1)return ask(q,tries+1);fail('No connection. Check your internet and try again.',q)})}
function fail(t,q){h.pop();var d=el('div','apb ape',t),a=el('div','apt'),b=el('button',null,'Try again');b.type='button';b.style.cssText='width:auto;padding:0 12px;border-radius:17px;border:1px solid var(--line);opacity:1';b.onclick=function(){d.remove();h.push({role:'user',content:q});ask(q,0)};a.appendChild(b);d.appendChild(a);log.appendChild(d);down();busy=false;gate()}
function go(q,attId){if(busy||!q)return;pendingAtt=attId||0;h.push({role:'user',content:q});if(!conv&&h.length===1)setTitle(q.slice(0,60));addMe(q);ask(q,0)}
function dropAtt(){att=null;chip.hidden=true;chip.innerHTML='';gate()}
function showChip(){chip.hidden=false;chip.innerHTML='';chip.appendChild(el('span',null,'\uD83D\uDCCE '+att.name));var x=el('button');x.type='button';x.innerHTML=CLOSE;x.setAttribute('aria-label','Remove');x.onclick=dropAtt;chip.appendChild(x);gate()}
attBtn.onclick=function(){if(!busy)fileIn.click()};
fileIn.onchange=function(){var f=fileIn.files&&fileIn.files[0];fileIn.value='';if(!f)return;
 if(f.size>15*1024*1024){chip.hidden=false;chip.textContent='That file is too big';setTimeout(function(){if(!att)dropAtt()},2500);return}
 att=null;busy=true;gate();chip.hidden=false;chip.textContent='Reading '+f.name+'...';
 fetch('/api/chat/file?conv='+conv,{method:'POST',credentials:'same-origin',headers:{'Content-Type':f.type||'application/octet-stream','X-File-Name':encodeURIComponent(f.name)},body:f}).then(function(r){return r.json().catch(function(){return{}})}).then(function(j){busy=false;if(j&&j.id){att={id:j.id,name:j.name||f.name};showChip()}else{chip.textContent=(j&&j.error)||'I could not read that file';setTimeout(function(){if(!att)dropAtt()},3500);gate()}}).catch(function(){busy=false;chip.textContent='No connection. Try again.';setTimeout(function(){if(!att)dropAtt()},3000);gate()})};
ap.querySelector('#apForm').onsubmit=function(e){e.preventDefault();var q=inp.value.trim();if(busy||(!q&&!att))return;var a=att;if(a){q='\uD83D\uDCCE '+a.name+'\n'+(q||'Explain this');dropAtt()}inp.value='';grow();gate();go(q,a?a.id:0)};
// Voice: record, send to the site, and ask the words that come back like a typed question.
function stopTracks(){if(R&&R.stream)R.stream.getTracks().forEach(function(t){t.stop()})}
function say(t){addBot(t)}
mic.onclick=function(){
 if(R&&R.mr&&R.mr.state==='recording'){R.send=true;R.mr.stop();return}
 if(busy)return;
 if(!navigator.mediaDevices||!window.MediaRecorder){say('Voice notes are not supported on this device.');return}
 navigator.mediaDevices.getUserMedia({audio:true}).then(function(stream){
  var types=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'],mt='';for(var i=0;i<types.length;i++){if(MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(types[i])){mt=types[i];break}}
  var mr=mt?new MediaRecorder(stream,{mimeType:mt}):new MediaRecorder(stream),chunks=[],t0=Date.now();
  R={mr:mr,stream:stream,send:false,tick:setInterval(function(){var s=Math.floor((Date.now()-t0)/1000);inp.placeholder='Recording '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' - tap the mic to send';if(s>=120&&mr.state==='recording'){R.send=true;mr.stop()}},500)};
  mr.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data)};
  mr.onstop=function(){var doit=R.send;stopTracks();clearInterval(R.tick);mic.classList.remove('on');inp.placeholder='Ask Studies Hub';if(!doit)return;var blob=new Blob(chunks,{type:mr.mimeType||mt||'audio/webm'});
   if(blob.size<1500){say('That was too short. Try again.');return}
   var w=dots();busy=true;gate();
   fetch('/api/chat/voice',{method:'POST',credentials:'same-origin',headers:{'Content-Type':blob.type},body:blob}).then(function(r){return r.json().catch(function(){return{}})}).then(function(j){w.remove();busy=false;gate();if(j.text){go(j.text)}else{say(j.error||'I could not listen to that voice note. Please try again.')}}).catch(function(){w.remove();busy=false;gate();say('No connection. Check your internet and try again.')})};
  mr.start();mic.classList.add('on');inp.placeholder='Recording 0:00 - tap the mic to send';
 }).catch(function(){say('Allow the microphone and try again.')})};
// The menu: earlier chats, newest first, grouped by day.
function openMenu(){drawer.classList.add('on');scrim.hidden=false;loadList()}
function closeMenu(){drawer.classList.remove('on');scrim.hidden=true}
document.getElementById('apMenu').onclick=openMenu;scrim.onclick=closeMenu;
document.getElementById('apNew').onclick=newChat;document.getElementById('apNew2').onclick=newChat;
document.getElementById('apBack').onclick=function(){if(history.length>1&&document.referrer)history.back();else location.href='/dashboard'};
function dayKey(t){var d=new Date(t);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate()}
function group(t){var now=new Date(),d=new Date(t),a=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime(),b=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(),n=Math.round((a-b)/864e5);return n<=0?'Today':n===1?'Yesterday':n<8?'Previous 7 days':'Older'}
function markOn(){[].forEach.call(list.querySelectorAll('.apdi'),function(r){r.classList.toggle('on',Number(r.getAttribute('data-id'))===conv)})}
function draw(){var q=search.value.trim().toLowerCase(),last='';list.innerHTML='';
 chats.filter(function(c){return !q||c.title.toLowerCase().indexOf(q)>=0}).forEach(function(c){var g=group(c.at);if(g!==last){last=g;list.appendChild(el('h5',null,g))}
  var r=el('div','apdi'),t=el('button','t',c.title),x=el('button','x');r.setAttribute('data-id',c.id);t.type='button';x.type='button';x.innerHTML=BIN;x.setAttribute('aria-label','Delete');
  t.onclick=function(){openChat(c.id)};
  x.onclick=function(){if(x.getAttribute('data-s')!=='1'){x.setAttribute('data-s','1');x.style.opacity='1';x.style.color='#e5484d';setTimeout(function(){x.setAttribute('data-s','');x.style.opacity='';x.style.color=''},2500);return}
   J('/api/convos/'+c.id+'/delete',{method:'POST',body:'{}'}).then(function(){chats=chats.filter(function(z){return z.id!==c.id});if(c.id===conv)newChat();draw()})};
  r.appendChild(t);r.appendChild(x);list.appendChild(r)});markOn()}
function loadList(cb){J('/api/convos').then(function(r){return r.json()}).then(function(j){chats=j.chats||[];draw();if(cb)cb()}).catch(function(){if(cb)cb()})}
search.addEventListener('input',draw);
if(window.visualViewport){var fit=function(){ap.style.height=visualViewport.height+'px';down()};visualViewport.addEventListener('resize',fit);fit()}
// Opening: a chat named in the address, else today's latest chat, else a fresh one (a new chat every day).
welcome();
var want=Number((location.search.match(/[?&]c=(\d+)/)||[])[1])||0;
loadList(function(){
 if(want){openChat(want);return}
 var c=chats[0];if(c&&dayKey(c.at)===dayKey(Date.now()))openChat(c.id)});
})()`;
