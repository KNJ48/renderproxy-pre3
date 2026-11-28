(()=>{
'use strict';
const config=window.__UP_CONFIG__||{},scope=config.session?'/s/'+config.session:'';
const endpoint=scope+'/__up/events', rows=[], pending=[];let sequence=0,sending=false;
const sid=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const nativeFetch=window.fetch.bind(window);
function redact(s){return String(s).replace(/\/s\/[A-Za-z0-9_-]{20,80}\//g,'/s/[session]/');}
function clean(u){try{let x=new URL(String(u),location.href),p=x.pathname.replace(/^\/s\/[A-Za-z0-9_-]{20,80}(?=\/)/,'');const m=p.match(/^\/p\/(https?)\/([^/]+)(\/.*)?$/);if(x.host===location.host&&m)return m[1]+'://'+m[2]+(m[3]||'/');return redact(x.protocol==='blob:'?String(u):x.origin+x.pathname);}catch{return redact(String(u)).slice(0,500);}}
function add(kind,url,info={}){const e={time:new Date().toISOString(),session:sid,client_event_id:sid+':'+(++sequence),kind,url:clean(url),...info};if(e.message)e.message=redact(e.message);if(e.stack)e.stack=redact(e.stack);rows.push(e);if(rows.length>2000)rows.shift();pending.push(e);if(pending.length>1500)pending.shift();try{if(parent!==window)parent.postMessage({type:'siteport:log',event:e},location.origin);}catch{}render();}
async function flush(){if(sending||!pending.length)return;sending=true;const batch=pending.splice(0,50);const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),6000);try{const r=await nativeFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batch),signal:abort.signal});if(!r.ok)throw Error('Log receiver HTTP '+r.status);}catch{pending.unshift(...batch);if(pending.length>1500)pending.length=1500;}finally{clearTimeout(timeout);sending=false;}}
setInterval(flush,2000);
window.addEventListener('pagehide',()=>{if(pending.length)navigator.sendBeacon(endpoint,new Blob([JSON.stringify(pending.splice(0,100))],{type:'application/json'}));});
window.fetch=async function(input,opts){const u=typeof input==='string'?input:input.url;const start=performance.now();try{const r=await nativeFetch(input,opts);add('fetch',u,{status:r.status,ms:Math.round(performance.now()-start)});return r;}catch(e){add('fetch-error',u,{message:String(e).slice(0,800)});throw e;}};
const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open=function(method,url,...args){this.__diagURL=url;this.__diagMethod=method;return open.call(this,method,url,...args);};
XMLHttpRequest.prototype.send=function(...args){const start=performance.now();this.addEventListener('loadend',()=>add('xhr',this.__diagURL,{method:this.__diagMethod,status:this.status,ms:Math.round(performance.now()-start)}),{once:true});return send.apply(this,args);};
try{new PerformanceObserver(list=>{for(const e of list.getEntries()){if(e.name.includes('/__up/'))continue;add('resource',e.name,{type:e.initiatorType,status:e.responseStatus||'unknown',ms:Math.round(e.duration),bytes:e.transferSize});}}).observe({type:'resource',buffered:true});}catch(e){add('diagnostic-warning',location.href,{message:String(e)});}
window.addEventListener('error',e=>{if(e.target&&e.target!==window){add('resource-error',e.target.src||e.target.href||location.href,{tag:e.target.tagName});return;}add('js-error',e.filename||location.href,{message:String(e.message).slice(0,1200),line:e.lineno,column:e.colno,stack:String(e.error?.stack||'').slice(0,2000)});},true);
window.addEventListener('minefun-diagnostic',e=>{const d=e.detail||{};add(d.kind||'ws-event',d.url||location.href,{status:d.status,message:d.message});});
window.addEventListener('unhandledrejection',e=>add('promise-error',location.href,{message:String(e.reason?.stack||e.reason).slice(0,2000)}));
const ce=console.error;console.error=function(...args){add('console-error',location.href,{message:args.map(a=>{try{return typeof a==='string'?a:(a instanceof Error||a?.isAxiosError)?String(a.message||a):'[object omitted]';}catch{return String(a);}}).join(' ').slice(0,2000)});return ce.apply(console,args);};
let panel,text,count;let expanded=false;
function render(){if(!text)return;count.textContent=`読み込みログ ${rows.length}件`;if(expanded)text.textContent=rows.slice(-150).map(e=>`${e.time.slice(11,23)} ${e.kind} ${e.status??''} ${e.ms!==undefined?e.ms+'ms ':''}${e.url}${e.message?'\n  '+e.message:''}`).join('\n');}
function mount(){
if(window.parent!==window)return;
const root=document.createElement('div');document.documentElement.append(root);const shadow=root.attachShadow({mode:'open'});
shadow.innerHTML=`<style>:host{all:initial}section{position:fixed;bottom:8px;left:8px;z-index:2147483647;background:#101826ee;color:#e6edf3;font:12px/1.5 monospace;border:1px solid #607d9b;border-radius:8px;max-width:calc(100vw - 16px);box-shadow:0 2px 12px #0008}header{display:flex;align-items:center;gap:8px;padding:8px;flex-wrap:wrap}button{background:#294560;color:white;border:1px solid #607d9b;border-radius:4px;padding:4px 8px;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;width:650px;max-width:calc(100vw - 40px);max-height:38vh;margin:0;padding:10px;border-top:1px solid #607d9b}small{display:block;padding:0 8px 6px;color:#adc1d5}</style><section><header><b></b><button id="toggle">展開</button><button id="saveTxt">TXT保存</button><button id="save">JSON保存</button><button id="copy">コピー</button></header><small>URLのクエリ・通信本文・Cookieは記録しません</small><pre hidden></pre></section>`;
count=shadow.querySelector('b');text=shadow.querySelector('pre');panel=shadow.querySelector('section');
shadow.querySelector('#toggle').onclick=e=>{expanded=!expanded;text.hidden=!expanded;e.target.textContent=expanded?'折りたたむ':'展開';render();};
const output=()=>JSON.stringify({session:sid,note:'resource status unknown/0 does not necessarily indicate failure; query strings omitted',events:rows},null,2);
shadow.querySelector('#saveTxt').onclick=()=>{
 const lines=['SitePort ブラウザ側ログ','保存日時: '+new Date().toISOString(),
 '※ 単独表示の保存はブラウザ側イベントのみです。サーバー側の403診断・通信量は管理画面の「TXT保存」を使用してください。',
 '※ URLクエリ・Cookie・本文は通常収集しません。エラー文は共有前に確認してください。','',...rows.map(e=>JSON.stringify(e))];
 const u=URL.createObjectURL(new Blob(['\uFEFF',lines.join('\r\n')],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');
 a.href=u;a.download='siteport-browser-log-'+Date.now()+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),10000);
};
shadow.querySelector('#save').onclick=()=>{const u=URL.createObjectURL(new Blob([output()],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='siteport-log-'+sid+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),10000);};
shadow.querySelector('#copy').onclick=async e=>{try{await navigator.clipboard.writeText(output());e.target.textContent='コピー済み';}catch{expanded=true;text.hidden=false;text.textContent=output();e.target.textContent='ログ保存を使用';}};render();}
add('page',location.href,{message:'diagnostics enabled; query strings omitted'});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
