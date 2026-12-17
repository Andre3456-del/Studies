// Floating study icons drifting slowly behind every page, like the waves: books, caps, pencils, atoms, a globe, a lightbulb and so on.
// Built by a small script so each visit scatters them differently. They sit behind the content, never take a tap, and stop for anyone who prefers less motion.
const P = [
  '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5C4.7 20 4 19.3 4 18.5z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/>', // open book
  '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v6"/>', // graduation cap
  '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>', // pencil
  '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>', // atom
  '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', // globe
  '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>', // lightbulb
  '<path d="M9 3h6M10 3v6l-5.5 9.5A1.5 1.5 0 0 0 5.8 21h12.4a1.5 1.5 0 0 0 1.3-2.5L14 9V3"/><path d="M7.5 15h9"/>', // flask
  '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="8" y="6" width="8" height="3"/><path d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 17h.01M12 17h.01M15.5 17h.01"/>', // calculator
  '<path d="M3 17 17 3l4 4L7 21H3z"/><path d="m13 7 2 2M10 10l2 2M7 13l2 2"/>', // ruler
  '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>', // laptop
  '<path d="M12 3l2.4 5.6L20 9.5l-4.3 3.9L17 20l-5-3-5 3 1.3-6.6L4 9.5l5.6-.9z"/>', // star
  '<path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 9h8M8 13h6"/>', // notebook
  '<path d="M5 5h14v14H5z"/><path d="M9 9h6M9 12h6M9 15h3"/>', // paper
  '<path d="M7 3v6a5 5 0 0 0 10 0V3"/><path d="M12 14v4M9 21h6"/>' // test tube
];
exports.css = `#flo{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden}
#flo i{position:absolute;display:block;opacity:.16;color:var(--blue,#2f86e8);animation:floD var(--d,22s) ease-in-out var(--l,0s) infinite alternate;will-change:transform}
#flo svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;animation:floS var(--s,16s) ease-in-out var(--l,0s) infinite alternate}
[data-theme=dark] #flo i{opacity:.13}
@keyframes floD{from{transform:translate(0,0) rotate(var(--r0,-8deg))}to{transform:translate(var(--dx,40px),var(--dy,-70px)) rotate(var(--r1,10deg))}}
@keyframes floS{from{transform:scale(.96)}to{transform:scale(1.04)}}
html.embed #flo,html.floff #flo{display:none}
@media (prefers-reduced-motion:reduce){#flo i,#flo svg{animation:none}}`;
exports.js = `<script>(function(){var d=document.documentElement,p=location.pathname;if(d.classList.contains('embed')||/^\\/(chat|call|assistant)(\\/|$)/.test(p)||document.getElementById('flo'))return;var P=${JSON.stringify(P)};var W=innerWidth,H=innerHeight,cell=W<600?190:250,cols=Math.max(2,Math.round(W/cell)),rows=Math.max(3,Math.round(H/cell)),cw=W/cols,ch=H/rows,S=W<600?46:54,J=Math.min(18,(Math.min(cw,ch)-S)/2-34),M=Math.max(8,Math.min(26,(Math.min(cw,ch)-S)/2-J-8)),w=document.createElement('div');w.id='flo';w.setAttribute('aria-hidden','true');var o=[];for(var k=0;k<P.length;k++)o.push(k);o.sort(function(){return Math.random()-.5});var R=function(a,b){return a+Math.random()*(b-a)};for(var r=0;r<rows;r++)for(var c=0;c<cols;c++){var e=document.createElement('i'),x=(c+.5)*cw-S/2+R(-J,J),y=(r+.5)*ch-S/2+R(-J,J);e.style.cssText='width:'+S+'px;height:'+S+'px;left:'+x.toFixed(0)+'px;top:'+y.toFixed(0)+'px;--d:'+R(18,30).toFixed(1)+'s;--s:'+R(12,20).toFixed(1)+'s;--l:-'+R(0,20).toFixed(1)+'s;--dx:'+Math.round(R(-M,M))+'px;--dy:'+Math.round(R(-M,M))+'px;--r0:'+Math.round(R(-12,0))+'deg;--r1:'+Math.round(R(0,12))+'deg';e.innerHTML='<svg viewBox="0 0 24 24">'+P[o[(r*cols+c)%P.length]]+'</svg>';w.appendChild(e)}document.body.insertBefore(w,document.body.firstChild);document.addEventListener('visibilitychange',function(){w.style.display=document.hidden?'none':''})})()</script>`;
