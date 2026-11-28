(()=>{
'use strict';
const cfg=window.__UP_CONFIG__;
if(!cfg?.cookieBridge)return;
const original=new URL(cfg.url);if(!['chatgpt.com','www.chatgpt.com'].includes(original.hostname))return;
const scope='/s/'+cfg.session,proxyOrigin=location.origin;
let revision=0,pending=[],values=new Map();
const parse=text=>{const out=new Map();for(const part of String(text||'').split(';')){const i=part.indexOf('=');if(i>0){const name=part.slice(0,i).trim();if(!name.startsWith('$'))out.set(name,part.slice(i+1).trim());}}return out;};
const encode=value=>btoa(String.fromCharCode(...new TextEncoder().encode(value)));
const decode=value=>new TextDecoder().decode(Uint8Array.from(atob(value),x=>x.charCodeAt(0)));
values=parse(cfg.browserCookies);
function documentURL(){
 const u=new URL(location.href),prefix=scope+'/p/https/'+original.host;
 return original.origin+(u.pathname.startsWith(prefix+'/')?u.pathname.slice(prefix.length):original.pathname);
}
function visibleWrite(raw){
 const parts=raw.split(';'),i=parts[0].indexOf('=');if(i<1)return;
 const name=parts[0].slice(0,i).trim(),value=parts[0].slice(i+1).trim();
 if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)||name.startsWith('__up_'))return;
 let path=null,domain=null,maxAge=null,expires=null;
 for(const part of parts.slice(1)){
  const at=part.indexOf('='),key=(at<0?part:part.slice(0,at)).trim().toLowerCase(),v=at<0?'':part.slice(at+1).trim();
  if(key==='httponly')return;
  if(key==='domain')domain=v.replace(/^\./,'').toLowerCase();
  if(key==='path')path=v;
  if(key==='max-age'&&/^-?\d+$/.test(v))maxAge=Number(v);
  if(key==='expires'){const n=Date.parse(v);if(Number.isFinite(n))expires=n;}
 }
 if(domain&&(!['chatgpt.com','www.chatgpt.com'].includes(domain)||!(original.hostname===domain||original.hostname.endsWith('.'+domain))))return;
 if(path&&!(new URL(documentURL()).pathname===path||new URL(documentURL()).pathname.startsWith(path.endsWith('/')?path:path+'/')))return;
 if(maxAge!==null?maxAge<=0:expires!==null&&expires<=Date.now())values.delete(name);else values.set(name,value);
}
try{Object.defineProperty(document,'cookie',{
 configurable:true,
 get(){return [...values].map(([k,v])=>k+'='+v).join('; ');},
 set(value){const raw=String(value);if(raw.length>4096||/[\x00-\x1f\x7f]/.test(raw))return;
  const next=[...pending,{revision:revision+1,raw}];
  if(next.length>8||next.reduce((n,x)=>n+x.raw.length,0)>4096)return;
  revision++;pending=next;visibleWrite(raw);
 }
});}catch{return;}
function target(input){
 try{const u=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,location.href);
 return u.origin===proxyOrigin&&u.pathname.startsWith(scope+'/p/https/'+original.host+'/');}catch{return false;}
}
function headers(input,init){
 const h=new Headers(init?.headers||(input instanceof Request?input.headers:undefined));
 h.set('X-Up-Cookie-Bridge','1');h.set('X-Up-Document',documentURL());
 if(pending.length)h.set('X-Up-Browser-Cookies',encode(JSON.stringify(pending.map(p=>p.raw))));
 return h;
}
function receive(encoded,sentRevision){
 if(encoded===null)return;
 try{values=parse(decode(encoded));pending=pending.filter(p=>p.revision>sentRevision);for(const p of pending)visibleWrite(p.raw);}catch{}
}
const fetch=window.fetch.bind(window);
window.fetch=function(input,init){
 if(!target(input))return fetch(input,init);
 const sentRevision=revision,h=headers(input,init);
 return fetch(input,{...init,headers:h}).then(response=>{receive(response.headers.get('X-SitePort-Browser-Cookies'),sentRevision);return response;});
};
const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send,set=XMLHttpRequest.prototype.setRequestHeader;
XMLHttpRequest.prototype.open=function(method,url,...rest){this.__spCookieTarget=target(String(url));return open.call(this,method,url,...rest);};
XMLHttpRequest.prototype.send=function(...args){
 if(this.__spCookieTarget){
  const sentRevision=revision,h=headers('');h.forEach((v,k)=>set.call(this,k,v));
  const update=()=>{if(this.readyState>=2){try{receive(this.getResponseHeader('X-SitePort-Browser-Cookies'),sentRevision);}catch{}this.removeEventListener('readystatechange',update);}};
  this.addEventListener('readystatechange',update);
 }
 return send.apply(this,args);
};
})();
