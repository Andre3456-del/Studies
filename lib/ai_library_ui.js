// Buttons on the Assistant library page: Read now, and Scan and gain knowledge (reads pictures of pages in the browser).
module.exports = String.raw`(function(){function J(u,o){return fetch(u,Object.assign({credentials:"same-origin",headers:{"Content-Type":"application/json"}},o||{})).then(function(r){return r.json()})}
function load(src){return new Promise(function(ok,no){var s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=no;document.head.appendChild(s)})}
function wp(){if(window.pdfjsLib)pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.5.141/pdf.worker.min.js"}
async function pdfOf(slug){wp();var r=await fetch("/p/"+slug+"/raw",{credentials:"same-origin"});if(!r.ok)throw new Error("Could not open the file");return pdfjsLib.getDocument({data:await r.arrayBuffer()}).promise}
async function ptext(slug){var pdf=await pdfOf(slug),o=[];for(var i=1;i<=pdf.numPages;i++){var pg=await pdf.getPage(i),c=await pg.getTextContent();o.push(c.items.map(function(x){return x.str}).join(" "))}return o.join("\n")}
async function ocr(slug,say){await load("https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.1/tesseract.min.js");var pdf=await pdfOf(slug),o=[];var w=await Tesseract.createWorker("eng");for(var i=1;i<=pdf.numPages;i++){say("Scanning page "+i+" of "+pdf.numPages+"...");var pg=await pdf.getPage(i),vp=pg.getViewport({scale:2}),cv=document.createElement("canvas");cv.width=vp.width;cv.height=vp.height;await pg.render({canvasContext:cv.getContext("2d"),viewport:vp}).promise;var r=await w.recognize(cv);o.push(r.data.text)}await w.terminate();return o.join("\n")}
document.addEventListener("click",async function(e){var b=e.target.closest&&e.target.closest(".kb");if(!b||b.disabled)return;var row=b.closest("tr"),v=row.querySelector(".kv"),st=row.querySelector(".kst");function say(t){v.textContent=t}
b.disabled=true;try{var id=b.dataset.id,j;
if(b.dataset.a==="read"){say("Reading...");j=await J("/api/ai/knowledge/"+id+"/read-now",{method:"POST",body:"{}"});if(!j.ok&&b.dataset.kind==="pdf"){say("Reading in your browser...");var t=await ptext(b.dataset.slug);j=await J("/api/ai/knowledge/"+id,{method:"POST",body:JSON.stringify({text:t})})}}
else{say("Getting ready to scan...");var t2=await ocr(b.dataset.slug,say);j=await J("/api/ai/knowledge/"+id,{method:"POST",body:JSON.stringify({text:t2})})}
if(j.ok){st.className="kst ok";row.dataset.s="ok";v.textContent="Read";var w=row.querySelector(".kw");if(w)w.remove();b.remove()}else{st.className="kst no";row.dataset.s="no";v.textContent="Nothing readable found";b.disabled=false;b.textContent=b.dataset.a==="read"?"Try again":"Scan and gain knowledge"}}
catch(err){v.textContent="Stopped: "+(err&&err.message||"something went wrong");b.disabled=false}})})();
`;
