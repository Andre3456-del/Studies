// Chat addresses show the person's username (studieshub.org/chat/victory, studieshub.org/u/victory), never their number.
// The real number-based pages stay underneath, so every old link, notification and bookmark keeps working.
const RESERVED = new Set(['starred', 'feedback', 'group', 'new']);

function register(app, ctx) {
  const { db } = ctx;
  const byName = db.prepare('SELECT id FROM users WHERE lower(username)=lower(?)');
  const byId = db.prepare('SELECT username FROM users WHERE id=?');
  // /chat/victory -> the page for that person (handled as /chat/<id> from here on)
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = req.path.match(/^\/(chat|u)\/([A-Za-z0-9._-]{1,40})$/);
    if (!m || /^\d+$/.test(m[2]) || RESERVED.has(m[2].toLowerCase())) return next();
    const u = byName.get(m[2]);
    if (!u) return next();
    const q = req.url.indexOf('?');
    req.url = '/' + m[1] + '/' + u.id + (q >= 0 ? req.url.slice(q) : '');
    next();
  });
  // asks "what is the name for person 2?" so the address bar can show it
  app.get('/api/chat-handle/:id', (req, res) => {
    if (!req.user) return res.status(401).json({});
    const r = byId.get(Number(req.params.id));
    res.json({ u: r && r.username && /^[A-Za-z0-9._-]{1,40}$/.test(r.username) && !RESERVED.has(r.username.toLowerCase()) ? r.username : '' });
  });
}

// Runs in the browser: swaps /chat/2 for /chat/victory in the address bar once the page is open.
const js = `<script>(function(){try{if(window.top!==window.self)return;var busy=0;function pretty(){var m=location.pathname.match(/^[/](chat|u)[/](\\d+)$/);if(!m||busy)return;busy=1;var id=m[2],base='/'+m[1]+'/';fetch('/api/chat-handle/'+id,{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(j){busy=0;if(j&&j.u&&location.pathname===base+id){(window.__pm=window.__pm||{})[base+id]=base+j.u;history.replaceState(history.state,'',base+j.u+location.search+location.hash)}}).catch(function(){busy=0})}
var ps=history.pushState;history.pushState=function(){var r=ps.apply(this,arguments);setTimeout(pretty,0);return r};
window.addEventListener('popstate',function(){setTimeout(pretty,0)});pretty()}catch(e){}})()</script>`;
module.exports = { register, js };
