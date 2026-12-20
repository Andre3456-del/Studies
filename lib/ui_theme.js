// The look of the whole site, in one place: true black, thin lines, round pictures, big images, icons first, little text.
// It is added after the normal styles, so it only changes colours, spacing and shapes (nothing else is touched).
exports.css = require('./chat_theme').css + `
/* ===== New look: black, flat, picture-first ===== */
:root{--bg:#0a1530;--panel:rgba(26,52,104,.34);--line:rgba(130,185,255,.18);--fg:#f2f6ff;--mut:#9aa9c7;--blue:#3aa0f0;--blue2:#2488dc;--bar:rgba(8,16,36,.88);--W1:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%2090Q100%2030%20200%2090T400%2090T600%2090T800%2090V200H0Z%22%20fill=%22%232f86e8%22%20fill-opacity=%220.2%22/%3E%3C/svg%3E");--W2:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%20110Q100%2060%20200%20110T400%20110T600%20110T800%20110V200H0Z%22%20fill=%22%232f86e8%22%20fill-opacity=%220.32%22/%3E%3C/svg%3E");--W3:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%20130Q100%2086%20200%20130T400%20130T600%20130T800%20130V200H0Z%22%20fill=%22%233aa0f0%22%20fill-opacity=%220.3%22/%3E%3C/svg%3E");--bg2:#050c1c}
:root[data-theme="light"]{--bg:#f3f7fd;--panel:rgba(56,130,220,.08);--line:rgba(15,40,90,.14);--fg:#0f1a2e;--mut:#55647f;--blue:#1d82e6;--blue2:#1a72cc;--bar:rgba(255,255,255,.9);--W1:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%2090Q100%2030%20200%2090T400%2090T600%2090T800%2090V200H0Z%22%20fill=%22%237db2ee%22%20fill-opacity=%220.3%22/%3E%3C/svg%3E");--W2:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%20110Q100%2060%20200%20110T400%20110T600%20110T800%20110V200H0Z%22%20fill=%22%236aa6ea%22%20fill-opacity=%220.32%22/%3E%3C/svg%3E");--W3:url("data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%20800%20200%22%20preserveAspectRatio=%22none%22%3E%3Cpath%20d=%22M0%20130Q100%2086%20200%20130T400%20130T600%20130T800%20130V200H0Z%22%20fill=%22%234f93e2%22%20fill-opacity=%220.3%22/%3E%3C/svg%3E");--bg2:#e1ecfb}
html{background:linear-gradient(180deg,var(--bg),var(--bg2)) fixed no-repeat;background-size:100% var(--fullh,100%)}
html.kb .tabbar,html.kb .fab{display:none!important}
body{background:transparent}
.top{background:var(--bar)!important;border-bottom:1px solid var(--line)!important;backdrop-filter:blur(14px)}

.brand{font-weight:800;letter-spacing:-.2px}
/* Helper sentences under titles: gone (things label themselves). */
.hint,main>p.mut:not(:only-child):not(:has(a)),.pushbar span+span{display:none!important}
/* Cards: flat rows with thin lines, like X / Threads */
.card{background:transparent!important;border:0!important;border-bottom:1px solid var(--line)!important;border-radius:0!important;padding:14px 4px!important;margin:0!important}
.news-card{background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;margin:0;padding:14px 0}
.news-img{border-radius:16px;aspect-ratio:16/9;border:1px solid var(--line)}
.news-meta{font-size:13px}
/* Chat list: WhatsApp / Telegram rows, big round pictures */
.chat-item{border-radius:0;padding:10px 12px;border-bottom:1px solid var(--line)}
.chat-item:hover{background:rgba(255,255,255,.05)}
.chat-item .av .avatar,.chat-item .av img{width:54px;height:54px}
.chat-item .meta b{font-size:16px}
.chat-item .meta span{font-size:14px}
.chat-item .av .dot{width:13px;height:13px;border-color:var(--bg)}
/* Pills: like YouTube chips */
.chip-row{gap:8px}.chip{box-shadow:none;background:rgba(120,170,255,.14);border:0;color:var(--fg);padding:7px 14px}
.chip.on{background:var(--blue);color:#fff}
:root[data-theme="light"] .chip{background:rgba(15,25,40,.07)}
:root[data-theme="light"] .chip.on{background:#0f1419;color:#fff}
/* Buttons: round, one accent colour */
button,.btn{border-radius:999px;font-weight:700}
.chip,.chip.on{box-shadow:none!important}
/* Bottom bar: solid black, filled look when selected, small dot badge, no outline */
body.has-tabbar .tabbar{background:var(--bar);border-top:1px solid var(--line);backdrop-filter:none}
.tabbar a,.tabbar button{color:var(--mut);border-radius:0}
.tabbar a.on{color:var(--fg)}.tabbar a.on .ico{stroke-width:2.6;fill:currentColor;fill-opacity:.18}
.tabbar .nbadge{background:#f4212e;color:#fff;border:2px solid var(--bg);min-width:18px;height:18px;line-height:14px}
/* Full-screen phone menu: icon tiles instead of long boxes */
@media (max-width:1023px){
 .drawer{background:var(--bar)}
 .drawer-top{background:var(--bar)}
 .drawer-user{background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;margin:0;padding:16px}
 .drawer-item{background:transparent;border-radius:12px;margin:0 8px;padding:14px 12px;font-size:19px;font-weight:700}
 .drawer-item.active{background:transparent;color:var(--fg)}
 .drawer-item .ico{width:26px;height:26px}
}
@media (min-width:1024px){.drawer{background:var(--bar);border-right:1px solid var(--line)}.drawer-item{font-weight:600}.drawer-item.active{background:transparent;font-weight:800}}
/* Pictures first: round avatars everywhere, no glow */
.avatar{box-shadow:none}
/* Chat bubbles: WhatsApp / Telegram colours */
:root:not([data-theme="light"]) .bubble.me{background:#005c4b;color:#fff}
/* Inputs: dark pill fields */
input:not([type=checkbox]):not([type=radio]),textarea,select{background:rgba(10,24,52,.7);border-color:var(--line)}
:root[data-theme="light"] input:not([type=checkbox]):not([type=radio]),:root[data-theme="light"] textarea,:root[data-theme="light"] select{background:#fff}
/* Page title is already in the top bar: no second big title */
main>h1:first-of-type{display:none}
@media (min-width:1024px){main>h1:first-of-type{display:block}}
/* Settings: round icon + one word, like Telegram */
.card.row .sub{display:none}
.sico{flex:none;width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.09);display:flex;align-items:center;justify-content:center;font-size:20px}
.card.row b{font-size:17px;font-weight:600}
/* Profile header (dashboard): compact like a Threads profile */
.dash-hero{background:transparent!important;border:0!important;border-bottom:1px solid var(--line)!important;border-radius:0!important;box-shadow:none!important;padding:8px 0 18px!important}
.dash-hero:before,.dash-hero:after{display:none!important}
.dash-top .avatar,.dash-top .drawer-av-img{width:64px!important;height:64px!important}
.dash-top h1{font-size:22px}
/* News: "What's happening?" composer row like X */
.composer{padding:10px 4px!important}
.composer summary{list-style:none;display:flex;align-items:center;gap:12px;cursor:pointer}
.composer summary::-webkit-details-marker{display:none}
.composer .avatar,.composer .drawer-av-img{width:42px;height:42px;font-size:16px;border-radius:50%;object-fit:cover;flex:none}
.cpill{flex:1;color:var(--mut);font-size:18px}
.cgo{width:38px;height:38px;border-radius:50%;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px}
/* Study materials: YouTube cards, big picture on top, title under it, no frames */
.box{border:0!important;background:transparent!important;padding:0!important;margin:10px 0!important}
.box>h2{font-size:19px;margin:.9em 0 .5em}
.pv{background:transparent;border:0;border-radius:0}
.pv:hover{transform:none}
.pv-img{border-radius:14px}
.pv-body{padding:10px 2px}
.pv-body h3{font-size:16px;font-weight:700}
@media (max-width:600px){html:not([data-pv="list"]) .pv-grid{grid-template-columns:1fr;gap:20px}}
/* News posts: who + when on top, then headline, text (3 lines), then the picture */
.news-card{gap:0}
.news-body{display:flex;flex-direction:column}
.news-meta{order:-1;margin-bottom:4px;font-size:14px;color:var(--mut)}
.news-meta span:first-child{color:var(--fg);font-weight:700}
.news-body h3{margin:0 0 4px;font-size:18px}
.news-snip{margin:0 0 10px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.news-card .news-img{order:2;margin-top:0}
.news-card .news-img:not([src]){display:none}
/* Chat box: one round pill, plain icons, round send button (WhatsApp / Telegram) */
.chat-bar{background:var(--bar);border-top:1px solid var(--line);align-items:flex-end}
.chat-bar .ic{background:transparent!important;border:0!important;box-shadow:none!important;min-width:38px}
.chat-bar textarea,.chat-bar input{border-radius:22px;background:rgba(40,70,130,.35);border:0}
.chat-bar .sendb{width:46px;height:46px;min-width:46px;padding:0;border-radius:50%;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:none}
.chat-bar .sendb .ico{width:22px;height:22px;stroke:#fff}
.chat-bar>button:not(.ic):not(.sendb){padding:10px 14px}
.adbar{margin:0 0 14px}
.adbar a{display:flex;align-items:center;justify-content:center;gap:8px;padding:11px 14px;border-radius:14px;background:rgba(56,176,248,.14);border:1px solid rgba(91,200,255,.35);color:#5bc8ff;font-weight:700}
.adbar a:hover{text-decoration:none;background:rgba(56,176,248,.22)}
/* Bottom bar: icon + small word, easy to find your way (WhatsApp / Telegram) */
body.has-tabbar .tabbar a,body.has-tabbar .tabbar button{flex-direction:column;gap:2px;height:52px}
body.has-tabbar .tabbar a:after,body.has-tabbar .tabbar button:after{content:attr(aria-label);font-size:11px;font-weight:600;line-height:1}
body.has-tabbar .tabbar .ico{width:25px;height:25px}
body.has-tabbar .tabbar a.on{color:var(--blue)}
body.has-tabbar{padding-bottom:calc(72px + env(safe-area-inset-bottom,0px))}
/* Flowing water: three wave layers drift sideways all the time, each at its own speed */
html::before,body::before,body::after{content:"";position:fixed;left:0;top:calc(var(--fullh,100vh) - var(--wh,34vh));height:var(--wh,34vh);width:200%;z-index:-1;pointer-events:none;background-repeat:repeat-x;background-size:50% 100%;will-change:transform}
html::before{--wh:calc(var(--fullh,100vh)*.34);background-image:var(--W1);animation:shwFlow 46s linear infinite}
body::before{--wh:calc(var(--fullh,100vh)*.26);background-image:var(--W2);animation:shwFlow 31s linear infinite reverse}
body::after{--wh:calc(var(--fullh,100vh)*.18);background-image:var(--W3);animation:shwFlow 21s linear infinite}
@keyframes shwFlow{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}
html::before,body::before,body::after{will-change:transform;backface-visibility:hidden}
@media (prefers-reduced-motion:reduce){html::before{animation-duration:46s!important;animation-iteration-count:infinite!important}body::before{animation-duration:31s!important;animation-iteration-count:infinite!important}body::after{animation-duration:21s!important;animation-iteration-count:infinite!important}.cover:after{animation-duration:18s!important;animation-iteration-count:infinite!important}}
html.has-wall::before,html.has-wall body::before,html.has-wall body::after{display:none}
/* A page shown inside another page (the laptop's big area, the control room) has no waves or background of its own: the outside screen's background shows through, so they never look like two different layers. */
html.embed,html.embed body{background:transparent!important}html.embed::before,html.embed body::before,html.embed body::after{display:none!important}
/* Eye button on every password box */
.pwwrap{position:relative;max-width:100%}
.pwwrap>.pweye{width:38px!important;min-width:38px!important;max-width:38px!important;height:38px!important;left:auto!important;right:6px!important;padding:0!important;flex:none!important}
.pwwrap>input{padding-right:46px!important;width:100%;display:block;margin:0!important}
.pweye{margin:0!important;position:absolute;right:4px;top:50%;transform:translateY(-50%);width:38px;height:38px;min-height:0;padding:0;border:0;border-radius:50%;background:transparent;box-shadow:none;color:var(--mut);display:flex;align-items:center;justify-content:center;cursor:pointer}
.pweye .ico{width:22px;height:22px}
.pweye.on{color:var(--blue)}
/* Chat list: friend circles, time on the right, green unread badge, round new-group button */
.stories{display:flex;gap:14px;padding:6px 2px 12px;overflow-x:auto;scrollbar-width:none}
.stories::-webkit-scrollbar{display:none}
.st{display:flex;flex-direction:column;align-items:center;gap:5px;flex:none;position:relative;color:var(--mut);text-decoration:none;width:62px}
.st:hover{text-decoration:none}
.st .ring{position:relative;padding:3px;border-radius:50%;background:conic-gradient(var(--blue),#8b7bff,var(--blue));display:block}
.st .ring.seen{background:rgba(150,170,205,.45)}
.st .ring.none{background:transparent;padding:3px}
.st .ring .avatar,.st .ring img{width:54px;height:54px;border:2px solid var(--bg);border-radius:50%;object-fit:cover;display:flex;font-size:20px}
.st-on{position:absolute;right:2px;bottom:2px;width:13px;height:13px;border-radius:50%;background:#25d366;border:2px solid var(--bg)}
.st-plus{position:absolute;right:4px;top:40px;width:20px;height:20px;border-radius:50%;background:var(--blue);color:#fff;font-weight:700;font-size:15px;line-height:19px;text-align:center;border:2px solid var(--bg)}
.st-n{font-size:12px;max-width:62px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.st-pick{display:flex;align-items:center;gap:10px;padding:12px;border:1px dashed var(--line);border-radius:14px;cursor:pointer;font-size:18px}
.chat-tools{display:flex;justify-content:flex-end;gap:6px;margin:-4px 0 4px}
.ct{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:transparent;border:0;color:var(--fg);padding:0;box-shadow:none}
.ct:hover{background:rgba(120,170,255,.14);text-decoration:none}
.chat-search.hide{display:none}
.ci-end{flex-direction:column;align-items:flex-end;gap:5px}
.ci-time{font-size:12px;color:var(--mut)}.ci-time.un{color:#25d366}
.ci-row{display:flex;align-items:center;gap:6px;min-height:20px}
.chat-item .nbadge{background:#25d366;color:#04210f;border:0}
.chat-item .nbadge.nb-muted{background:#5d6b86;color:#fff}
.fab{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:30;width:56px;height:56px;border-radius:18px;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 22px rgba(0,0,0,.4)}
.fab:hover{text-decoration:none;filter:brightness(1.08)}
.fab .ico,.fab svg{width:26px;height:26px;stroke:#fff}
@media (min-width:1024px){.fab{bottom:28px}body.has-pane .fab{right:auto;left:calc(var(--side) - 82px)}html.embed .fab{display:none!important}}

/* News posts: icon row (comment, like, share, save) */
.news-post{border-bottom:1px solid var(--line)}
.news-post .news-card{border-bottom:0}
.acts{display:flex;justify-content:space-between;padding:2px 14px 12px 4px;max-width:420px}
.act{display:flex;align-items:center;gap:6px;background:transparent;border:0;box-shadow:none;color:var(--mut);padding:6px 8px;min-height:0;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;border-radius:99px}
.act:hover{background:rgba(120,170,255,.12);text-decoration:none;color:var(--fg)}
.act .ic{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.act.on{color:var(--blue)}
.act[data-a="like"].on{color:#f91880}.act[data-a="like"].on .ic{fill:#f91880}
.act[data-a="save"].on .ic{fill:currentColor}
/* Comments */
.cm{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}
.cm-b{flex:1;min-width:0}.cm-b p{margin:2px 0 0;overflow-wrap:anywhere}
.cm-x{background:transparent;border:0;box-shadow:none;color:var(--mut);font-size:20px;padding:2px 8px;min-height:0}
.cm-form{display:flex;gap:8px;margin-top:14px;position:sticky;bottom:calc(76px + env(safe-area-inset-bottom,0px))}
.cm-form input{flex:1;border-radius:22px}
.cm-form button{width:44px;height:44px;border-radius:50%;padding:0;display:flex;align-items:center;justify-content:center}
.cm-form .ic{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2}
.ct .ic,.fab .ic,.act .ic{fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}

/* Library cards: picture first, kind badge, lock badge, author round photo + title + details */
.pv-th{position:relative;display:block}
.pv-th .pv-img{width:100%;aspect-ratio:16/9;object-fit:cover;display:flex;align-items:center;justify-content:center;font-size:44px}
.pv-badge{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.72);color:#fff;border-radius:6px;font-size:11px;font-weight:700;padding:2px 7px}
.pv-lock{position:absolute;left:8px;top:8px;background:rgba(0,0,0,.65);color:#fff;border-radius:99px;font-size:11px;font-weight:700;padding:3px 9px}
.pv-body{display:flex;gap:10px;align-items:flex-start}
.pv-av{width:36px;height:36px;font-size:14px;flex:none}
.pv-tx{min-width:0}.pv-tx h3{margin:0 0 2px;font-size:15px;line-height:1.3}.pv-tx .mut{font-size:12.5px}
html[data-pv="list"] .pv-th{display:contents}
html[data-pv="list"] .pv-badge,html[data-pv="list"] .pv-lock,html[data-pv="list"] .pv-av{display:none}
html[data-pv="list"] .pv-th .pv-img{width:64px}
.lib-chips{overflow-x:auto;flex-wrap:nowrap;margin:4px 0 6px;scrollbar-width:none}.lib-chips::-webkit-scrollbar{display:none}

/* Profile (dashboard top): wave cover, big round photo, three numbers, icon tiles */
.dash-hero{padding:0!important}
.cover{height:120px;border-radius:18px;background:linear-gradient(160deg,#1d5fb5,#0b2a5c);position:relative;overflow:hidden}
.cover:after{content:"";position:absolute;left:0;right:0;bottom:0;height:60px;background:var(--W3) repeat-x;background-size:50% 100%;animation:shwFlow 18s linear infinite;width:200%}
.prof{display:flex;align-items:flex-end;gap:14px;margin:-38px 8px 0;position:relative}
.prof-av{width:80px!important;height:80px!important;border-radius:50%;border:4px solid var(--bg);object-fit:cover;font-size:30px;flex:none;display:flex;align-items:center;justify-content:center}
.prof-tx{padding-bottom:6px;min-width:0}.prof-tx h1{margin:0;font-size:22px}.prof-tx p{margin:0;font-size:13px}
.prof-pills{margin:12px 4px 0;display:flex;gap:6px;flex-wrap:wrap}
.stats{display:flex;margin:14px 0;border:1px solid var(--line);border-radius:16px;background:var(--panel)}
.stats a{flex:1;text-align:center;padding:10px 4px;color:var(--fg);text-decoration:none}
.stats b{display:block;font-size:20px}.stats span{font-size:12px;color:var(--mut)}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.tile{border-radius:16px;background:var(--panel);border:1px solid var(--line);padding:12px;display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;color:var(--fg);text-decoration:none}
.tile:hover{text-decoration:none;background:rgba(58,160,240,.16)}
.tile .ci{width:38px;height:38px;border-radius:12px;background:rgba(58,160,240,.2);color:var(--blue);display:flex;align-items:center;justify-content:center;flex:none}
.tile .ic{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.prof{align-items:flex-start}.prof-tx{padding:44px 0 0}
.tiles .tile{flex-direction:row;justify-content:flex-start;text-align:left}
.ct .ic,.tile .ic{width:22px;height:22px}
.vtoggle{display:flex;gap:6px;justify-content:flex-end;margin:0 0 6px}
.vtoggle button{width:40px;height:36px;min-height:0;padding:0;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none}
/* Big back arrow at the left of the top bar on every inner page */
.topback{flex:none;width:44px;height:44px;min-height:0;margin:0 4px 0 -8px;padding:0;border:0;border-radius:50%;background:transparent;box-shadow:none;color:var(--fg);display:flex;align-items:center;justify-content:center;cursor:pointer}
.topback:hover{background:rgba(120,170,255,.14)}
.topback svg{width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:2.8;stroke-linecap:round;stroke-linejoin:round}

@media (min-width:1024px){
:root{--rail:92px;--side:92px}body.has-pane{--side:472px}
.drawer-item{width:76px;height:62px;flex-direction:column;font-size:11.5px!important;font-weight:600;gap:4px;border-radius:14px;color:var(--mut)}
.drawer-item.active{background:rgba(56,176,248,.14);color:var(--blue)}
.drawer-item span{width:auto;display:flex;justify-content:center}.drawer-item .ico{width:25px;height:25px}
.drawer-out{font-size:11.5px!important}
}

@media (max-width:700px){.grid>a.tile{display:grid!important;grid-template-columns:50px 1fr;column-gap:14px;align-items:center;text-align:left!important;padding:12px 14px!important}
.grid>a.tile .stat{grid-row:1/3;width:50px;height:50px;border-radius:14px;background:rgba(56,176,248,.14);display:flex;align-items:center;justify-content:center;font-size:25px!important;margin:0!important}
.grid>a.tile h3{margin:0!important;font-size:16px}.grid>a.tile .go{font-size:12.5px;color:var(--mut)!important;margin:0}}

.sset{font-size:20px;margin:20px 0 12px}
.apc{display:flex;flex-direction:column;gap:10px;margin-bottom:18px}
.apc label{display:flex;align-items:center;gap:14px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;cursor:pointer;margin:0;position:relative}
.apc label.on{border-color:var(--blue);background:rgba(56,176,248,.10)}
.apc input{position:absolute;opacity:0;pointer-events:none}
.apc i{width:20px;height:20px;border-radius:50%;border:2px solid var(--mut);flex:none}
.apc label.on i{border-color:var(--blue);background:radial-gradient(circle,var(--blue) 0 42%,transparent 46%)}
.apc b{display:block;font-size:17px}.apc span span{color:var(--mut);font-size:14px}
.srows{border-top:1px solid var(--line)}
.srow{display:flex;align-items:center;gap:12px;padding:16px 4px;border-bottom:1px solid var(--line);color:inherit;text-decoration:none}
.srow .aic,.arow .aic{width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:rgba(58,160,240,.16);color:var(--blue);flex:none}
.srow .aic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.srow em{font-style:normal;background:var(--blue);color:#fff;border-radius:99px;font-size:12px;font-weight:700;padding:2px 9px}
.srow{padding-block:12px}
.srow div{flex:1;min-width:0}.srow b{display:block;font-size:17px}.srow span{color:var(--mut);font-size:14px}.srow i{color:var(--mut);font-style:normal;font-size:24px}
.signout{width:100%;margin-top:26px;height:50px;background:transparent!important;border:1px solid var(--line);color:var(--fg)!important;border-radius:14px;font-weight:700;box-shadow:none!important}

.bell{margin-left:auto;position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:var(--fg);border-radius:50%;text-decoration:none;flex:none}
.bell svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.bell b{position:absolute;top:3px;right:1px;min-width:18px;height:18px;line-height:18px;border-radius:9px;background:#ff3b6b;color:#fff;font-size:11px;font-weight:700;text-align:center;padding:0 4px}

.news-post.xp{display:flex;gap:12px;padding:14px 0;border-bottom:1px solid var(--line)}
.xp .xa{flex:none;width:46px}.xp .xb{flex:1;min-width:0}
.xp .news-card{display:block!important;padding:0!important;margin:0!important;border:0!important;background:none!important}
.xp .xh{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font-size:15px;line-height:1.3}.xp .xh b{font-weight:800}.xp .xh .mut{font-size:14px}
.xp .news-card h3{margin:4px 0 2px;font-size:16px;font-weight:700}
.xp .news-snip{margin:0;color:var(--fg);font-size:15px;line-height:1.45;-webkit-line-clamp:6}
.xp .news-img{display:block;width:100%;max-height:360px;object-fit:cover;border-radius:16px;margin-top:10px;border:1px solid var(--line)}
.xp .acts{display:flex;justify-content:space-between;max-width:340px;margin:6px 0 0 -8px}

details.folder{margin:14px 0;border:1px solid var(--line);border-radius:16px;background:var(--panel);padding:0 14px}
details.folder summary{display:flex;align-items:center;gap:10px;padding:14px 0;cursor:pointer;list-style:none;font-size:16px}
details.folder summary::-webkit-details-marker{display:none}details.folder summary b{flex:1}details.folder .fic{font-size:22px}
details.folder[open] summary{border-bottom:1px solid var(--line);margin-bottom:10px}details.folder>.pv-grid{padding-bottom:14px}
img.fprev{max-width:220px;max-height:220px;border-radius:12px;display:block;margin:8px 0;border:1px solid var(--line)}
.shload{position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--bg) 58%,transparent);opacity:0;pointer-events:all;animation:shLdIn .25s .12s forwards}
.shload svg{width:46px;height:46px;animation:shLdRot 1.4s linear infinite}
.shload circle{fill:none;stroke:var(--fg);stroke-width:2.6;stroke-linecap:round;stroke-dasharray:20 100;animation:shLdArc 1.4s ease-in-out infinite}
@keyframes shLdIn{to{opacity:1}}
@keyframes shLdRot{to{transform:rotate(360deg)}}
@keyframes shLdArc{0%{stroke-dasharray:3 100;stroke-dashoffset:0}50%{stroke-dasharray:60 100;stroke-dashoffset:-14}100%{stroke-dasharray:3 100;stroke-dashoffset:-62}}
.agree{display:flex;align-items:flex-start;gap:12px;margin:14px 2px 6px;font-size:14px;line-height:1.5;color:var(--mut);cursor:pointer;text-align:left}
.agree input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.agree .agbox{flex:none;width:24px;height:24px;margin-top:0;border:2px solid var(--line);border-radius:8px;background:var(--bg2);display:inline-flex;align-items:center;justify-content:center;transition:background .15s,border-color .15s}
.agree input:checked+.agbox{background:linear-gradient(180deg,var(--blue),var(--blue2));border-color:var(--blue)}
.agree input:checked+.agbox::after{content:"";width:6px;height:12px;border:solid #04122b;border-width:0 2.6px 2.6px 0;transform:rotate(45deg) translate(-1px,-1px)}
.agree input:focus-visible+.agbox{outline:2px solid var(--blue);outline-offset:2px}
.agree a{color:var(--blue)}
form button[disabled]{opacity:.45;cursor:not-allowed;box-shadow:none;filter:saturate(.6)}
.chat-bar{gap:8px;align-items:flex-end}
.chat-bar .cb-box{flex:1;min-width:0;display:flex;align-items:flex-end;background:rgba(40,70,130,.35);border-radius:26px;padding:0 4px}
.chat-bar .cb-box textarea{background:transparent!important;border-radius:0!important;border:0!important;box-shadow:none!important;padding:13px 4px!important;min-height:46px;margin:0;flex:1;min-width:0}
.chat-bar .cb-ic{width:40px!important;min-width:40px!important;height:46px;min-height:46px!important;padding:0!important;display:flex;align-items:center;justify-content:center;color:var(--mut);flex:none}
.chat-bar .cb-ic svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.chat-bar .sendb.mic .ico{fill:none;stroke:#fff;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.chat-bar .sendb{flex:none}
/* Stickers/emoji take the keyboard's place (like WhatsApp): the panel sits at the very bottom, the message bar rides on top of it, and only one of keyboard or panel is open at a time. */
.chat-panel{bottom:0!important;height:var(--kbh,290px)!important;padding-bottom:env(safe-area-inset-bottom,0px)}
body.panel-open .chat-bar{bottom:var(--kbh,290px)!important;padding-bottom:10px!important}
body.panel-open .thread{padding-bottom:calc(var(--kbh,290px) + 96px)!important}
.emo-search{display:block;width:100%;box-sizing:border-box;margin:0 0 6px;padding:9px 14px;border-radius:20px;border:1px solid rgba(148,163,200,.35);background:rgba(40,70,130,.25);color:#e8eefc;font-size:15px}
.ecats button.on{background:rgba(56,176,248,.2);border-radius:8px}
.emo-tones{display:flex;gap:6px;align-items:center;margin:0 0 6px;font-size:13px;color:#9fb0d0}.emo-tones button{background:none;box-shadow:none;border:1px solid transparent;border-radius:8px;padding:2px 6px;margin:0;font-size:20px;color:inherit}.emo-tones button.on{border-color:#38b0f8}
.emo-h{font-size:12px;color:#9fb0d0;margin:6px 2px 2px;text-transform:uppercase;letter-spacing:.04em}
.emo-search{display:block;width:100%;box-sizing:border-box;margin:0 0 6px;padding:9px 14px;border-radius:20px;border:1px solid rgba(148,163,200,.35);background:rgba(40,70,130,.25);color:#e8eefc;font-size:15px}
.ecats button.on{background:rgba(56,176,248,.2);border-radius:8px}
.emo-tones{display:flex;gap:6px;align-items:center;margin:0 0 6px;font-size:13px;color:#9fb0d0}.emo-tones button{background:none;box-shadow:none;border:1px solid transparent;border-radius:8px;padding:2px 6px;margin:0;font-size:20px;color:inherit}.emo-tones button.on{border-color:#38b0f8}
.emo-h{font-size:12px;color:#9fb0d0;margin:6px 2px 2px;text-transform:uppercase;letter-spacing:.04em}
/* sticker maker */
.sm-ov{position:fixed;inset:0;z-index:80;background:#0b1530;color:#f1f5ff;display:flex;flex-direction:column;overflow-y:auto;padding-bottom:env(safe-area-inset-bottom,0px)}
.sm-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;padding-top:calc(10px + env(safe-area-inset-top,0px));border-bottom:1px solid rgba(148,163,200,.35);position:sticky;top:0;background:#0b1530;z-index:2}
.sm-x{background:none;box-shadow:none;border:0;color:#e8eefc;font-size:22px;padding:6px 10px;margin:0}.sm-save{margin:0;padding:8px 20px;border-radius:20px}
.sm-wrap{display:flex;justify-content:center;padding:12px}
.sm-cv{width:min(92vw,52vh);height:min(92vw,52vh);border-radius:14px;background:repeating-conic-gradient(#2a2a44 0 25%,#1c1c30 0 50%) 0 0/20px 20px;touch-action:none;box-shadow:0 0 0 1px rgba(148,163,200,.35)}
.sm-tools{display:flex;flex-direction:column;gap:8px;padding:0 14px 20px;max-width:560px;width:100%;margin:0 auto;box-sizing:border-box}
.sm-bar{display:flex;gap:8px}.sm-btn{flex:1;text-align:center;padding:11px 12px;border-radius:12px;border:1px solid rgba(148,163,200,.35);color:#e8eefc;cursor:pointer;margin:0;font-size:15px;background:transparent}
.sm-del{flex:none;color:#ef4444}
.sm-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.sm-l{min-width:84px;font-size:13px;color:#9fb0d0}
.sm-sw{width:30px;height:30px;border-radius:50%;border:2px solid rgba(255,255,255,.55);padding:0;margin:0;box-shadow:none;min-width:30px}.sm-none{background:transparent;color:#e8eefc;font-size:14px;line-height:1}
.sm-rng{flex:1;min-width:120px}.sm-text{display:flex;flex-direction:column;gap:8px}.sm-ta{width:100%;box-sizing:border-box;font-size:16px;padding:10px;border-radius:10px;border:1px solid rgba(148,163,200,.35);background:rgba(40,70,130,.25);color:#e8eefc;resize:none}
body.sm-open{overflow:hidden}
/* grab bar: drag the top of the panel up to see more emoji or stickers at once; it goes back to normal size next time it opens */
.p-grip{flex:none;display:flex;justify-content:center;align-items:center;height:24px;touch-action:none;cursor:ns-resize}.p-grip i{display:block;width:44px;height:5px;border-radius:3px;background:rgba(200,215,255,.5)}
body.emo-search .chat-bar{display:none!important}body.emo-search .chat-panel{height:min(var(--kbh,290px),62vh)!important}
.chat-bar .sendb.snd{display:none}
.chat-bar.hastext .sendb.snd{display:flex}
.chat-bar.hastext .sendb.mic{display:none}
input:not([type=checkbox]):not([type=radio]):focus,textarea:focus,select:focus,[contenteditable]:focus{outline:none!important;-webkit-tap-highlight-color:transparent}
.chat-bar textarea:focus,.chat-bar .cb-box:focus-within{outline:none!important;box-shadow:none!important}
.chat-bar *{-webkit-tap-highlight-color:transparent}
.subname{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut);margin:2px 0 4px;font-weight:600}\n/* ===== Light mode: clearly visible ===== */
:root[data-theme="light"]{--blue:#1262c8;--blue2:#0d4fa6;--mut:#44526b;--line:rgba(15,40,90,.22)}
:root[data-theme="light"] button:not([class]),:root[data-theme="light"] .btn:not(.ghost){color:#fff;background:linear-gradient(135deg,#2f8ef2,#1560c4);box-shadow:0 2px 8px rgba(21,96,196,.35);text-shadow:none}
:root[data-theme="light"] .ai-box{background:#fff;color:#0f1a2e;box-shadow:0 6px 28px rgba(15,40,90,.28)}
:root[data-theme="light"] .ai-m.bot{background:#eaf1fb;color:#0f1a2e;border:1px solid rgba(15,40,90,.18)}
:root[data-theme="light"] .ai-m.me{background:linear-gradient(135deg,#2f8ef2,#1560c4);color:#fff}
:root[data-theme="light"] .ai-head,:root[data-theme="light"] .ai-head b{color:#0f1a2e}
:root[data-theme="light"] .ai-head button.link{color:#0f1a2e}
:root[data-theme="light"] .ai-form input{background:#fff;color:#0e1a2b}
:root[data-theme="light"] .err{color:#c01f2f}
:root[data-theme="light"] .mut{color:#44526b}
:root[data-theme="light"] input:not([type=checkbox]):not([type=radio]),:root[data-theme="light"] textarea,:root[data-theme="light"] select{border:1px solid rgba(15,40,90,.3);color:#0e1a2b}
:root[data-theme="light"] ::placeholder{color:#6a7890;opacity:1}
`;

// Puts an eye button on every password box, so people can see what they typed and fix mistakes.
exports.js = `<script>document.addEventListener('change',function(e){var f=e.target;if(!f||f.type!=='file'||!f.files||!f.files[0])return;var ac=f.getAttribute('accept')||'';if(f.multiple||ac.indexOf('image/')!==0||ac.indexOf('video')>-1||f.hidden||f.closest('.stnew'))return;if(!/^image\\//.test(f.files[0].type))return;var u=URL.createObjectURL(f.files[0]),t=f.getAttribute('data-prev'),im=t&&document.getElementById(t);if(!im){im=f.nextElementSibling;if(!im||!im.classList||!im.classList.contains('fprev')){im=document.createElement('img');im.className='fprev';im.alt='';f.parentNode.insertBefore(im,f.nextSibling)}}im.hidden=false;im.src=u})</script><script>(function(){if(!matchMedia('(pointer:coarse)').matches)return;var d=document.documentElement,max=0,w=innerWidth;function set(){if(innerWidth!==w){w=innerWidth;max=0}var h=innerHeight;if(h>max)max=h;d.style.setProperty('--fullh',max+'px');d.classList.toggle('kb',max-h>140)}set();addEventListener('resize',set)})()</script><script>(function(){var t=document.querySelector('header.top');if(!t||t.hidden||!document.getElementById('drawerOpen')||t.querySelector('.bell'))return;var a=document.createElement('a');a.className='bell';a.href='/notifications';a.setAttribute('aria-label','Notifications');a.innerHTML='<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg><b hidden></b>';t.appendChild(a);var b=a.lastChild,busy=0;function upd(){if(document.hidden||busy)return;busy=1;fetch('/api/notif-count',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(!j)return;b.hidden=!j.n;b.textContent=j.n>9?'9+':j.n}).catch(function(){}).then(function(){busy=0})}upd();setInterval(upd,8000);document.addEventListener('visibilitychange',upd);window.addEventListener('shnet',upd)})()</script><script>(function(){var h=document.documentElement;if(!h.getAttribute('data-auto'))return;var m=matchMedia('(prefers-color-scheme: light)');function a(){h.setAttribute('data-theme',m.matches?'light':'dark')}a();if(m.addEventListener)m.addEventListener('change',a)})()</script><script>if(window.StudiesApp)document.documentElement.classList.add('inapp')</script><script>(function(){
var OPEN='<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
var SHUT='<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.5 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.2-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
function add(i){if(i.__eye||i.type!=='password')return;i.__eye=1;var w=document.createElement('span');w.className='pwwrap';var cs=getComputedStyle(i);w.style.display=cs.display==='block'||i.offsetWidth>=(i.parentNode.clientWidth||0)*.9?'block':'inline-block';
 w.style.margin=cs.margin;w.style.flex=cs.flex;i.style.margin='0';i.parentNode.insertBefore(w,i);w.appendChild(i);var b=document.createElement('button');b.type='button';b.className='pweye';b.tabIndex=-1;b.setAttribute('aria-label','Show password');b.innerHTML=OPEN;w.appendChild(b);
 b.addEventListener('mousedown',function(e){e.preventDefault()});
 b.addEventListener('click',function(){var show=i.type==='password';i.type=show?'text':'password';b.innerHTML=show?SHUT:OPEN;b.className='pweye'+(show?' on':'');b.setAttribute('aria-label',show?'Hide password':'Show password');i.focus()})}
function scan(){Array.prototype.forEach.call(document.querySelectorAll('input[type=password]'),add)}
scan();try{new MutationObserver(scan).observe(document.body,{childList:true,subtree:true})}catch(e){}
})()</script><script>(function(){
var p=location.pathname.replace(/\\/+$/,'')||'/';
var ROOT={'/':1,'/dashboard':1,'/news':1,'/chat':1,'/lecturer':1,'/login':1,'/signup':1,'/welcome':1,'/uni':1,'/admin':1};
if(ROOT[p])return;var t=document.querySelector('header.top');if(!t||t.hidden||t.querySelector('.topback'))return;
var b=document.createElement('button');b.type='button';b.className='topback';b.setAttribute('aria-label','Back');
b.innerHTML='<svg viewBox="0 0 24 24"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>';
b.onclick=function(){if(history.length>1)history.back();else location.href='/dashboard'};
t.insertBefore(b,t.firstChild);[].forEach.call(document.querySelectorAll('main a[href]'),function(a){if(/^\\s*[\\u2190\\u2039\\u00ab]/.test(a.textContent)){var q=a.parentNode;if(q&&q!==document.body&&q.tagName!=='MAIN'&&q.textContent.trim()===a.textContent.trim())q.style.display='none';else a.style.display='none'}})})()</script>
<script>(function(){var el=null,tm=null;function hide(){clearTimeout(tm);if(el){el.remove();el=null}}
function show(){return;if(el)return;el=document.createElement('div');el.className='shload';el.setAttribute('role','status');el.setAttribute('aria-label','Loading');el.innerHTML='<svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="20"/></svg>';document.body.appendChild(el);tm=setTimeout(hide,25000)}
window.addEventListener('pageshow',hide);
document.addEventListener('click',function(e){if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var a=e.target.closest&&e.target.closest('a[href]');if(!a||a.target&&a.target!=='_self'||a.hasAttribute('download'))return;var h=a.getAttribute('href')||'';if(!h||h.charAt(0)==='#'||/^(javascript|mailto|tel|sms|blob|data|intent):/i.test(h))return;var u;try{u=new URL(a.href,location.href)}catch(x){return}if(u.origin!==location.origin||u.pathname===location.pathname&&u.search===location.search&&u.hash)return;if(/^[/](api|assets|files|download|avatar|uploads)([/]|$)|[.](pdf|apk|zip|docx?|pptx?|xlsx?|mp4|mp3|png|jpe?g)$/i.test(u.pathname))return;show()});
document.addEventListener('submit',function(e){if(e.defaultPrevented)return;var f=e.target;if(f.target&&f.target!=='_self'||f.hasAttribute('data-noload'))return;setTimeout(function(){if(!e.defaultPrevented)show()},0)});
})()</script>
<script>(function(){[].forEach.call(document.querySelectorAll('input[data-gate]'),function(c){var f=c.form;if(!f)return;var b=f.querySelector('button:not([type]),button[type=submit]');if(!b)return;function sync(){b.disabled=!c.checked}c.addEventListener('change',sync);sync()})})()</script>
`;

// "Device default": the light rules are repeated inside a prefers-color-scheme media query, so the browser itself picks light or dark
// for every page, frame and drawer at the same moment. No script, no wait, no flash.
const LIGHT = ':root[data-theme="light"]', AUTO = ':root[data-auto]:not([data-theme])';
function blocks(css) {
  const out = []; let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i); if (open < 0) break;
    let d = 1, j = open + 1, q = '';
    while (j < css.length && d) { const c = css[j]; if (q) { if (c === q && css[j - 1] !== '\\') q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '{') d++; else if (c === '}') d--; j++; }
    out.push([css.slice(i, open).trim(), css.slice(open + 1, j - 1)]); i = j;
  }
  return out;
}
function lightCopies(css) {
  let r = '';
  for (const [sel, body] of blocks(css)) {
    if (sel.startsWith('@media')) { const inner = lightCopies(body); if (inner) r += sel + '{' + inner + '}'; }
    else if (!sel.startsWith('@') && sel.includes(LIGHT)) r += sel.split(',').filter(x => x.includes(LIGHT)).map(x => x.trim().split(LIGHT).join(AUTO)).join(',') + '{' + body + '}';
  }
  return r;
}
exports.withAuto = css => { const c = lightCopies(css); return c ? css + '@media (prefers-color-scheme: light){' + c + '}' : css; };
// floating study icons behind every page (see lib/floaty.js)
{ const fl = require('./floaty'); exports.css += fl.css; exports.js += fl.js + require('./shortcuts').js; }
// an ad box that Google leaves empty is hidden together with its "Advertisement" label
exports.css += '.ad-card:has(ins[data-ad-status="unfilled"]){display:none!important}';
