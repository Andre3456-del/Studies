// The assistant's chat window: roomy like ChatGPT or Claude, easy to tap, messages can be edited or copied, and no error pop-ups.
const css = `
.ai-box{display:flex;flex-direction:column;overflow:hidden;border-radius:18px;right:16px;bottom:72px;width:min(430px,calc(100vw - 32px));height:min(640px,calc(100vh - 110px));padding:0}
body.has-tabbar .ai-box{bottom:calc(132px + env(safe-area-inset-bottom,0px))}
.ai-box[hidden]{display:none}
.ai-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 6px 6px 18px;min-height:60px;border-bottom:1px solid var(--line);flex:none}
.ai-head b{font-size:17px}
#ai-close{width:52px;height:52px;min-width:52px;border-radius:50%;padding:0;margin:0;font-size:34px;line-height:1;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
#ai-close:active{background:rgba(127,127,140,.22)}
.ai-log{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:16px 14px;gap:14px;scroll-behavior:smooth}
.ai-row{display:flex;flex-direction:column;gap:4px;max-width:92%}
.ai-row.me{align-self:flex-end;align-items:flex-end}.ai-row.bot{align-self:flex-start;align-items:flex-start}
.ai-row .ai-m{max-width:100%;font-size:16px;line-height:1.5;padding:10px 14px;border-radius:18px;margin:0}
.ai-row.me .ai-m{border-bottom-right-radius:6px}.ai-row.bot .ai-m{border-bottom-left-radius:6px}
.ai-act{display:flex;gap:4px}
.ai-act button{min-height:36px;padding:4px 12px;border-radius:99px;font-size:13px;margin:0;background:transparent;border:0;color:var(--muted,#8f9bb3);cursor:pointer}
.ai-act button:active{background:rgba(127,127,140,.22)}
.ai-dots{display:inline-flex;gap:5px;align-items:center;height:22px}.ai-dots i{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.35;animation:aiDot 1.1s infinite}.ai-dots i:nth-child(2){animation-delay:.18s}.ai-dots i:nth-child(3){animation-delay:.36s}
@keyframes aiDot{0%,80%,100%{opacity:.25;transform:none}40%{opacity:1;transform:translateY(-3px)}}
.ai-edit{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 14px;font-size:13px;border-top:1px solid var(--line);flex:none}.ai-edit.on{display:flex}
.ai-edit button{min-height:36px;padding:4px 12px;margin:0;background:transparent;border:0;color:inherit;cursor:pointer;font-weight:600}
.ai-form{display:flex;align-items:flex-end;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line);flex:none}
.ai-form textarea{flex:1;min-height:46px;max-height:150px;resize:none;margin:0;border-radius:23px;padding:12px 16px;font:inherit;font-size:16px;line-height:1.35;box-sizing:border-box}
.ai-mic{background:transparent !important;border:0 !important;color:inherit !important}.ai-mic svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.ai-mic.on{background:#e5484d !important;color:#fff !important}
.ai-rec{display:none;align-items:center;gap:10px;padding:8px 14px;border-top:1px solid var(--line);flex:none;font-size:14px}.ai-rec.on{display:flex}.ai-rec i{width:10px;height:10px;border-radius:50%;background:#e5484d;animation:aiDot 1s infinite}.ai-rec span{flex:1}.ai-rec button{min-height:36px;padding:4px 12px;margin:0;background:transparent;border:0;color:inherit;cursor:pointer;font-weight:600}
.ai-form button{width:48px;height:48px;min-width:48px;border-radius:50%;padding:0;margin:0;font-size:20px;display:flex;align-items:center;justify-content:center}
@media (max-width:700px){
 .ai-box,body.has-tabbar .ai-box{left:8px;right:8px;width:auto;height:min(72vh,600px);bottom:calc(132px + env(safe-area-inset-bottom,0px))}
 .ai-log{padding:14px 12px}.ai-row{max-width:94%}
}
/* Maximised: the whole screen. The person chooses this with the button in the header; it is never forced. */
.ai-box.max,body.has-tabbar .ai-box.max{left:0;right:0;top:0;bottom:0;width:auto;height:var(--aih,100dvh);max-height:none;border-radius:0;border:0;margin:0;padding-top:env(safe-area-inset-top,0px);z-index:90}
.ai-box.max .ai-log{padding:16px max(14px,calc((100% - 820px)/2))}.ai-box.max .ai-form{padding-left:max(12px,calc((100% - 820px)/2));padding-right:max(12px,calc((100% - 820px)/2))}
.ai-tools{display:flex;align-items:center}
#ai-size{width:48px;height:48px;min-width:48px;border-radius:50%;padding:0;margin:0;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
#ai-size:active{background:rgba(127,127,140,.22)}#ai-size svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
html[data-theme="light"] .ai-form textarea{background:#fff;color:#0e1a2b}
/* While a chat is open beside the list, the Ask AI button steps out of the way so it never covers the message box. */
body.in-thread #ai-open{display:none !important}
.ai-img{display:block;max-width:100%;height:auto;margin:8px 0 2px;border-radius:12px;background:#fff}
/* Buttons that float in the corner (new chat, new group, scroll down) sit above the Ask AI button so the two never overlap. */
.fab,.to-btm{bottom:calc(88px + env(safe-area-inset-bottom,0px)) !important}
body.has-tabbar .fab,body.has-tabbar .to-btm{bottom:calc(142px + env(safe-area-inset-bottom,0px)) !important}
@media (min-width:1024px){body.has-tabbar .fab,body.has-tabbar .to-btm{bottom:calc(88px + env(safe-area-inset-bottom,0px)) !important}}
/* The menu's close button is a proper tap target. */
#drawerClose{width:52px;height:52px;min-width:52px;border-radius:50%;padding:0;margin:0 0 0 auto;font-size:34px !important;line-height:1;display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent}
#drawerClose:active{background:rgba(127,127,140,.22)}
.drawer-top{padding-right:6px}
`;

const html = `<button id="ai-open" class="ai-fab" aria-label="Ask the assistant">Ask AI</button><div id="ai-box" class="ai-box" hidden role="dialog" aria-label="Studies Hub assistant"><div class="ai-head"><b>Studies Hub assistant</b><span class="ai-tools"><button id="ai-size" type="button" aria-label="Maximize"></button><button id="ai-close" type="button" aria-label="Close">&times;</button></span></div><div id="ai-log" class="ai-log"></div><div id="ai-edit" class="ai-edit"><span>Editing your message</span><button type="button" id="ai-edit-x">Cancel</button></div><div id="ai-rec" class="ai-rec"><i></i><span id="ai-rec-t">Recording 0:00</span><button type="button" id="ai-rec-x">Cancel</button></div><form id="ai-form" class="ai-form"><button type="button" id="ai-mic" class="ai-mic" aria-label="Record a voice note"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><textarea id="ai-in" rows="1" placeholder="Ask a question" maxlength="1000" autocomplete="off"></textarea><button id="ai-send" aria-label="Send">&#10148;</button></form></div><script>(function(){
var box=document.getElementById('ai-box'),log=document.getElementById('ai-log'),inp=document.getElementById('ai-in'),bar=document.getElementById('ai-edit'),h=[],busy=false,editing=null,loaded=false,SORRY='I could not get an answer just now.';
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function down(){log.scrollTop=log.scrollHeight}
function grow(){inp.style.height='auto';inp.style.height=Math.min(150,inp.scrollHeight)+'px'}
function btn(t,f){var b=el('button',null,t);b.type='button';b.onclick=f;return b}
function row(role,text,id){var tk=[];text=String(text).replace(/\\[\\[img:(\\d+)\\]\\]/g,function(_,n){tk.push(n);return ''}).replace(/\\n{3,}/g,'\\n\\n').trim();var r=el('div','ai-row '+role),m=el('div','ai-m '+role,text),a=el('div','ai-act');tk.forEach(function(n){var im=el('img','ai-img');im.src='/ai-img/'+n;im.alt='Picture from the assistant';im.loading='lazy';im.onload=down;m.appendChild(im)});r.appendChild(m);r.appendChild(a);r.dataset.id=id||'';
 if(role==='me')a.appendChild(btn('Edit',function(){startEdit(r)}));
 else a.appendChild(btn('Copy',function(e){var b=e.target;function ok(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1200)}if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(m.textContent).then(ok,function(){sel(m)});else sel(m)}));
 log.appendChild(r);down();return r}
function sel(m){try{var g=getSelection(),rg=document.createRange();rg.selectNodeContents(m);g.removeAllRanges();g.addRange(rg)}catch(e){}}
function dots(){var r=el('div','ai-row bot'),m=el('div','ai-m bot'),d=el('span','ai-dots');d.appendChild(el('i'));d.appendChild(el('i'));d.appendChild(el('i'));m.appendChild(d);r.appendChild(m);log.appendChild(r);down();return r}
function startEdit(r){if(busy)return;editing=r;inp.value=r.querySelector('.ai-m').textContent;bar.classList.add('on');grow();inp.focus()}
function stopEdit(){editing=null;bar.classList.remove('on')}
document.getElementById('ai-edit-x').onclick=function(){stopEdit();inp.value='';grow()};
function hello(){if(!log.children.length){var r=row('bot','Hi! Ask me anything about the materials and pages here, or ask me to explain a topic or make practice questions.');r.dataset.hello='1';r.querySelector('.ai-act').innerHTML=''}}
function fit(){var v=window.visualViewport;box.style.setProperty('--aih',(v?v.height:window.innerHeight)+'px')}
if(window.visualViewport){visualViewport.addEventListener('resize',function(){fit();down()});visualViewport.addEventListener('scroll',fit)}
var IC_MAX='<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',IC_MIN='<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',sz=document.getElementById('ai-size');
function setMax(on,save){box.classList.toggle('max',on);sz.innerHTML=on?IC_MIN:IC_MAX;sz.setAttribute('aria-label',on?'Minimize':'Maximize');sz.title=on?'Make smaller':'Full screen';if(save){try{localStorage.setItem('sh_ai_max',on?'1':'0')}catch(e){}}setTimeout(down,30)}
sz.onclick=function(){setMax(!box.classList.contains('max'),true)};
try{setMax(localStorage.getItem('sh_ai_max')==='1',false)}catch(e){setMax(false,false)}
function open(){box.hidden=false;fit();document.documentElement.classList.add('ai-open');if(!loaded){loaded=true;fetch('/api/chat/history',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():{messages:[]}}).then(function(j){(j.messages||[]).forEach(function(m){row(m.role==='user'?'me':'bot',m.content,m.id);h.push({role:m.role,content:m.content})});hello();down()}).catch(hello)}else hello();setTimeout(function(){down()},50)}
function close(){if(typeof R!=='undefined'&&R&&R.mr&&R.mr.state==='recording'){R.send=false;R.mr.stop()}box.hidden=true;document.documentElement.classList.remove('ai-open')}
document.getElementById('ai-open').onclick=function(){box.hidden?open():close()};
document.getElementById('ai-close').onclick=close;
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!box.hidden)close()});
inp.addEventListener('input',grow);
inp.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone|iPad/i.test(navigator.userAgent)){e.preventDefault();document.getElementById('ai-form').requestSubmit()}});
function sendText(q){row('me',q);h.push({role:'user',content:q});var w=dots();busy=true;ask(q,w,0)}
var mic=document.getElementById('ai-mic'),rec=document.getElementById('ai-rec'),rt=document.getElementById('ai-rec-t'),R=null;
function stopTracks(){if(R&&R.stream)R.stream.getTracks().forEach(function(t){t.stop()})}
function recEnd(){mic.classList.remove('on');rec.classList.remove('on');clearInterval(R&&R.tick)}
function say(t){var r=row('bot',t);r.querySelector('.ai-act').innerHTML='';return r}
mic.onclick=function(){
 if(R&&R.mr&&R.mr.state==='recording'){R.send=true;R.mr.stop();return}
 if(busy)return;
 if(!navigator.mediaDevices||!window.MediaRecorder){say('Voice notes are not supported on this device. Please type your question.');return}
 navigator.mediaDevices.getUserMedia({audio:true}).then(function(stream){
  var types=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'],mt='';for(var i=0;i<types.length;i++){if(MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(types[i])){mt=types[i];break}}
  var mr=mt?new MediaRecorder(stream,{mimeType:mt}):new MediaRecorder(stream),chunks=[],t0=Date.now();
  R={mr:mr,stream:stream,send:false,tick:setInterval(function(){var s=Math.floor((Date.now()-t0)/1000);rt.textContent='Recording '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0');if(s>=120&&mr.state==='recording'){R.send=true;mr.stop()}},500)};
  mr.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data)};
  mr.onstop=function(){var go=R.send;stopTracks();recEnd();if(!go)return;var blob=new Blob(chunks,{type:mr.mimeType||mt||'audio/webm'});
   if(blob.size<1500){say('That was too short. Hold on a little longer and try again.');return}
   var w=dots();busy=true;
   fetch('/api/chat/voice',{method:'POST',credentials:'same-origin',headers:{'Content-Type':blob.type},body:blob}).then(function(r){return r.json().catch(function(){return{}})}).then(function(j){w.remove();busy=false;if(j.text){sendText(j.text)}else{say(j.error||'I could not listen to that voice note. Please try again.')}}).catch(function(){w.remove();busy=false;say('No connection. Check your internet and try again.')})};
  mr.start();mic.classList.add('on');rec.classList.add('on');rt.textContent='Recording 0:00';
 }).catch(function(){say('I need permission to use the microphone. Allow it and try again.')})};
document.getElementById('ai-rec-x').onclick=function(){if(R&&R.mr&&R.mr.state==='recording'){R.send=false;R.mr.stop()}};
function ask(q,w,tries){fetch('/api/chat',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:h})}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{ok:r.ok,j:j}})}).then(function(x){var j=x.j||{};if(j.reply){finish(w,j.plain||j.reply,j.ids,q);return}
  if(tries<1&&!j.error){return ask(q,w,tries+1)}
  fail(w,j.error||SORRY,q)}).catch(function(){if(tries<1)return ask(q,w,tries+1);fail(w,'No connection. Check your internet and tap Try again.',q)})}
function finish(w,t,ids,q){var r=row('bot',t,ids&&ids[1]);w.remove();h.push({role:'assistant',content:t});var last=[].filter.call(log.querySelectorAll('.ai-row.me'),function(x){return !x.dataset.id}).pop();if(last&&ids)last.dataset.id=ids[0];busy=false;down()}
function fail(w,t,q){h.pop();var r=row('bot',t);var a=r.querySelector('.ai-act');a.innerHTML='';a.appendChild(btn('Try again',function(){r.remove();h.push({role:'user',content:q});var d=dots();busy=true;ask(q,d,0)}));w.remove();busy=false}
document.getElementById('ai-form').onsubmit=function(e){e.preventDefault();if(busy)return;var q=inp.value.trim();if(!q)return;
 function go(){inp.value='';grow();row('me',q);h.push({role:'user',content:q});var w=dots();busy=true;ask(q,w,0)}
 if(editing){var id=editing.dataset.id,idx=[].indexOf.call(log.children,editing);var rm=[].slice.call(log.children,idx);rm.forEach(function(n){n.remove()});stopEdit();
  var keep=[];[].forEach.call(log.querySelectorAll('.ai-row'),function(r){if(r.dataset.hello)return;keep.push({role:r.classList.contains('me')?'user':'assistant',content:r.querySelector('.ai-m').textContent})});h=keep;
  if(id)fetch('/api/chat/rewind',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:Number(id)})}).catch(function(){});go();return}
 go()}
})()</script>
<script>(function(){try{if(sessionStorage.getItem('kn_no'))return}catch(e){}
var T=15*60e3;function J(u,o){return fetch(u,Object.assign({credentials:'same-origin',headers:{'Content-Type':'application/json'}},o||{}))}
function load(src){return new Promise(function(ok,no){var s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=no;document.head.appendChild(s)})}
async function text(buf){var pdf=await pdfjsLib.getDocument({data:buf}).promise,out=[];for(var i=1;i<=pdf.numPages;i++){var pg=await pdf.getPage(i),c=await pg.getTextContent();out.push(c.items.map(function(x){return x.str}).join(' '));if(i%10===0)await new Promise(function(r){setTimeout(r,30)})}return out.join('\\n')}
async function work(){try{var last=0;try{last=Number(localStorage.getItem('kn_at')||0)}catch(e){}
if(Date.now()-last<T||document.hidden)return;try{localStorage.setItem('kn_at',String(Date.now()))}catch(e){}
var r=await J('/api/ai/knowledge/todo');if(r.status===403||r.status===401){try{sessionStorage.setItem('kn_no','1')}catch(e){}return}if(!r.ok)return;
J('/api/ai/knowledge/run-text',{method:'POST',body:'{}'}).catch(function(){});
var d=await r.json();if(!d.todo||!d.todo.length)return;
await load('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.min.js');pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.worker.min.js';
for(var i=0;i<d.todo.length;i++){var p=d.todo[i];try{var f=await fetch('/p/'+p.slug+'/raw',{credentials:'same-origin'});if(!f.ok)continue;var t=await text(await f.arrayBuffer());await J('/api/ai/knowledge/'+p.id,{method:'POST',body:JSON.stringify({text:t})})}catch(e){}await new Promise(function(r){setTimeout(r,800)})}}catch(e){}}
setTimeout(work,20000);setInterval(work,T+5000)})()</script>`;
module.exports = { css: css + `
/* The AI button sits in the middle of the bottom bar. */
.tabbar a.tabai{flex:0 0 66px;height:40px!important;margin:6px 4px;border-radius:20px;background:linear-gradient(135deg,var(--blue),var(--blue2));color:#fff!important;box-shadow:0 2px 10px rgba(36,136,220,.45)}
.tabbar a.tabai:after{display:none!important}.tabbar a.tabai .ico{width:24px!important;height:24px!important;fill:none!important}
`, html, worker: html.slice(html.indexOf("<script>(function(){try{if(sessionStorage.getItem('kn_no'))")) };
