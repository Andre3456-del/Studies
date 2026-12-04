// Motion for the whole site and the app: pages ease in, lists rise one after another, taps press down, new chat bubbles pop in.
// Everything is gentle and short, only changes opacity/transform, and switches off for people who ask their phone for less motion.
const css = `
@view-transition{navigation:auto}
::view-transition-old(root){animation:shFo .14s ease both}::view-transition-new(root){animation:shFi .22s ease both}
@keyframes shFo{to{opacity:0}}@keyframes shFi{from{opacity:0}}
@keyframes shRise{from{opacity:0;transform:translateY(10px)}}
@keyframes shPop{0%{opacity:0;transform:translateY(8px) scale(.96)}100%{opacity:1;transform:none}}
@keyframes shDrop{from{opacity:0;transform:translateY(-6px)}}
main{animation:shFi .25s ease both}
main .card,main .tile,main .news-post,main .pv,.pane-body .nl,.pane-body .pv{animation:shRise .38s cubic-bezier(.2,.7,.2,1) backwards}
main .card:nth-child(2),main .tile:nth-child(2),main .news-post:nth-child(2),main .pv:nth-child(2),.pane-body .nl:nth-child(2){animation-delay:.04s}
main .card:nth-child(3),main .tile:nth-child(3),main .news-post:nth-child(3),main .pv:nth-child(3),.pane-body .nl:nth-child(3){animation-delay:.08s}
main .card:nth-child(4),main .tile:nth-child(4),main .news-post:nth-child(4),main .pv:nth-child(4),.pane-body .nl:nth-child(4){animation-delay:.12s}
main .card:nth-child(5),main .tile:nth-child(5),main .news-post:nth-child(5),main .pv:nth-child(5),.pane-body .nl:nth-child(5){animation-delay:.16s}
main .card:nth-child(n+6),main .tile:nth-child(n+6),main .news-post:nth-child(n+6),main .pv:nth-child(n+6),.pane-body .nl:nth-child(n+6){animation-delay:.2s}
.bubble.pop{animation:shPop .26s cubic-bezier(.2,.8,.2,1)}
details[open]>:not(summary){animation:shDrop .22s ease both}
.rv{opacity:0;transform:translateY(14px)}.rv.in{opacity:1;transform:none;transition:opacity .45s ease,transform .45s cubic-bezier(.2,.7,.2,1)}
button,.btn,a.card,.nl,.tab-link,.drawer-item,.ct{transition:transform .14s ease,background-color .2s ease,opacity .2s ease,box-shadow .2s ease}
button:active,.btn:active,a.card:active,.nl:active,.drawer-item:active,.ct:active{transform:scale(.97)}
@media(hover:hover){a.card:hover,.news-post:hover,.pv:hover{transform:translateY(-2px)}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}@view-transition{navigation:none}}
`;
const js = `<script>(function(){try{if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)return;
function pops(root){[].forEach.call(root.querySelectorAll?root.querySelectorAll('.bubble'):[],function(b){if(!b.__p){b.__p=1;b.classList.add('pop')}});if(root.classList&&root.classList.contains('bubble')&&!root.__p){root.__p=1;root.classList.add('pop')}}
function boot(){[].forEach.call(document.querySelectorAll('.bubble'),function(b){b.__p=1});
var th=document.querySelector('.thread');if(th&&window.MutationObserver)new MutationObserver(function(ms){ms.forEach(function(m){[].forEach.call(m.addedNodes,function(n){if(n.nodeType===1)pops(n)})})}).observe(th,{childList:true,subtree:true});
if(!window.IntersectionObserver)return;var h=window.innerHeight||700,io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -6% 0px'});
[].slice.call(document.querySelectorAll('main .card,main .news-post,main .pv')).forEach(function(el){var r=el.getBoundingClientRect();if(r.top>h&&!el.closest('.thread,details,#pane')){el.classList.add('rv');io.observe(el)}})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot()}catch(e){}})()</script>`;
module.exports = { css, js };
