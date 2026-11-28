(()=>{
'use strict';
const cfg=window.__UP_CONFIG__||{},initial=cfg.url;if(!initial)return;
const origin=location.origin,scope=cfg.session?'/s/'+cfg.session:'';
const strip=p=>p.replace(/^\/s\/[A-Za-z0-9_-]{20,80}(?=\/)/,'');
const unroute=value=>{try{const u=new URL(String(value),location.href),p=strip(u.pathname);if(u.origin===origin){const m=p.match(/^\/p\/(https?)\/([^/]+)(\/.*)?$/);if(m)return m[1]+'://'+m[2]+(m[3]||'/')+u.search+u.hash;}}catch{}return null;};
let page=unroute(location.href)||initial;
function route(value,ws=false){
 try{
  const raw=String(value);if(raw.startsWith('#'))return raw;
  const protocol=ws?(location.protocol==='https:'?'wss:':'ws:'):location.protocol;
  if(scope&&raw.startsWith(scope+'/'))return protocol+'//'+location.host+raw;
  if(raw.startsWith('/__up/')||raw.startsWith('/p/'))return protocol+'//'+location.host+scope+raw;
  let u=new URL(raw,page);
  if(!['http:','https:','ws:','wss:'].includes(u.protocol))return raw;
  if(u.host===location.host){
   if(scope&&u.pathname.startsWith(scope+'/'))return protocol+'//'+location.host+u.pathname+u.search+u.hash;
   if(u.pathname.startsWith('/__up/')||u.pathname.startsWith('/p/'))return protocol+'//'+location.host+scope+u.pathname+u.search+u.hash;
   const b=new URL(page);u=new URL(u.pathname+u.search+u.hash,b.origin);
  }
  if(['google.com','www.google.com','google.co.jp','www.google.co.jp'].includes(u.hostname)&&u.pathname==='/url'){
   const target=u.searchParams.get('url')||u.searchParams.get('q');
   if(target){try{const dest=new URL(target);if(['http:','https:'].includes(dest.protocol)&&!dest.username&&!dest.password)u=dest;}catch{}}
  }
  const scheme=['https:','wss:'].includes(u.protocol)?'https':'http';
  return protocol+'//'+location.host+scope+'/p/'+scheme+'/'+u.host+(u.pathname||'/')+u.search+u.hash;
 }catch{return String(value);}
}
const nativeFetch=window.fetch.bind(window);
window.fetch=function(input,init){
 const raw=typeof input==='string'||input instanceof URL?String(input):input.url;
 const u=route(raw);const h=new Headers(init?.headers||(input instanceof Request?input.headers:undefined));
 if(new URL(u,location.href).origin===origin&&cfg.session)h.set('X-Up-Session',cfg.session);
 if(new URL(u,location.href).origin===origin&&!u.includes('/__up/')){
  if(h.has('Authorization')){h.set('X-Up-Authorization',h.get('Authorization'));h.delete('Authorization');}
  h.set('X-Up-Origin',new URL(page).origin);
 }
 const source=input instanceof Request?(u!==input.url?new Request(u,input):input):u;
 return nativeFetch(source,{...init,headers:h});
};
const open=XMLHttpRequest.prototype.open,set=XMLHttpRequest.prototype.setRequestHeader,send=XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open=function(m,u,...rest){this.__upURL=route(u);return open.call(this,m,this.__upURL,...rest);};
XMLHttpRequest.prototype.setRequestHeader=function(k,v){return set.call(this,k.toLowerCase()==='authorization'?'X-Up-Authorization':k,v);};
XMLHttpRequest.prototype.send=function(...args){if(this.__upURL&&!this.__upURL.includes('/__up/'))set.call(this,'X-Up-Origin',new URL(page).origin);return send.apply(this,args);};
const notify=(kind,url,more={})=>window.dispatchEvent(new CustomEvent('minefun-diagnostic',{detail:{kind,url,...more}}));
if(window.WebSocket){const Native=window.WebSocket;window.WebSocket=new Proxy(Native,{construct(Target,args){args[0]=route(args[0],true);const sock=Reflect.construct(Target,args),u=args[0];notify('ws-connect',u);sock.addEventListener('open',()=>notify('ws-open',u));sock.addEventListener('error',()=>notify('ws-error',u));sock.addEventListener('close',e=>notify('ws-close',u,{status:e.code,message:e.reason.slice(0,250)}));return sock;}});}
if(window.EventSource){const Native=window.EventSource;window.EventSource=new Proxy(Native,{construct(T,args){args[0]=route(args[0]);return Reflect.construct(T,args);}});}
for(const name of ['Worker','SharedWorker']){if(!window[name])continue;const Native=window[name];window[name]=new Proxy(Native,{construct(T,args){args[0]=route(args[0]);return Reflect.construct(T,args);}});}
const beacon=navigator.sendBeacon?.bind(navigator);if(beacon)navigator.sendBeacon=(u,b)=>beacon(route(u),b);
const winOpen=window.open.bind(window);window.open=(u,...rest)=>winOpen(u?route(u):u,...rest);
const urlAttrs=new Set(['src','href','action','poster','data-src','data-href','formaction','background']);
const attr=Element.prototype.setAttribute,removeAttr=Element.prototype.removeAttribute;
const frameAllow="fullscreen *; autoplay *; gamepad *; clipboard-write 'self'";
function relaxFrame(frame){
 for(const key of ['sandbox','csp','credentialless'])if(frame.hasAttribute(key))removeAttr.call(frame,key);
 if(frame.getAttribute('allow')!==frameAllow)attr.call(frame,'allow',frameAllow);
 if(!frame.hasAttribute('allowfullscreen'))attr.call(frame,'allowfullscreen','');
}
Element.prototype.setAttribute=function(k,v){
 const key=String(k).toLowerCase();
 if(this.localName==='iframe'){
  if(['sandbox','csp','credentialless'].includes(key)){removeAttr.call(this,key);return;}
  if(key==='allow')v=frameAllow;
 }
 return attr.call(this,k,urlAttrs.has(key)?route(v):v);
};
const frameObserver=new MutationObserver(records=>{
 for(const r of records){
  if(r.type==='attributes'&&r.target.localName==='iframe')relaxFrame(r.target);
  for(const node of r.addedNodes||[]){if(node.nodeType!==1)continue;if(node.localName==='iframe')relaxFrame(node);node.querySelectorAll?.('iframe').forEach(relaxFrame);}
 }
});
frameObserver.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['sandbox','csp','credentialless','allow','allowfullscreen']});
document.querySelectorAll('iframe').forEach(relaxFrame);
for(const [name,prop] of [['HTMLImageElement','src'],['HTMLScriptElement','src'],['HTMLLinkElement','href'],['HTMLIFrameElement','src'],['HTMLMediaElement','src'],['HTMLSourceElement','src'],['HTMLVideoElement','poster'],['HTMLAnchorElement','href'],['HTMLFormElement','action']]){
 const C=window[name],d=C&&Object.getOwnPropertyDescriptor(C.prototype,prop);if(!d?.set||!d.configurable)continue;
 Object.defineProperty(C.prototype,prop,{...d,set(v){return d.set.call(this,route(v));}});
}
document.addEventListener('click',e=>{const a=e.target?.closest?.('a[href]');if(!a)return;const h=a.getAttribute('href');if(h&&h[0]!=='#')attr.call(a,'href',route(h));if(a.target==='_top'||a.target==='_parent')a.target='_self';},true);
// Basic Google search uses a normal full-page GET. Avoid dependence on the
// original site's location-sensitive search SDK; never solve/skip challenge pages.
function plainGoogleSearch(field){
 const base=new URL(page);
 if(!['google.com','www.google.com','google.co.jp','www.google.co.jp'].includes(base.hostname)||!['/','/search','/webhp'].includes(base.pathname))return false;
 const form=field?.tagName==='FORM'?field:field?.form;
 const input=form?.querySelector('[name="q"]')||(field?.name==='q'?field:null);
 const query=input?.value?.trim();if(!query)return false;
 const next=new URL('/search',base.origin);next.searchParams.set('q',query);
 for(const name of ['hl','udm','tbm','start','num']){
  const value=form?.querySelector('[name="'+name+'"]')?.value||base.searchParams.get(name);
  if(value)next.searchParams.set(name,value);
 }
 location.assign(route(next.href));return true;
}
document.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&!e.isComposing&&e.target?.matches?.('input[name="q"],textarea[name="q"]')&&plainGoogleSearch(e.target)){
  e.preventDefault();e.stopImmediatePropagation();
 }
},true);
document.addEventListener('submit',e=>{if(plainGoogleSearch(e.target)){e.preventDefault();e.stopImmediatePropagation();}},true);
document.addEventListener('submit',e=>{const f=e.target;if(f?.action)attr.call(f,'action',route(f.getAttribute('action')||page));},true);
for(const name of ['pushState','replaceState']){const original=history[name].bind(history);history[name]=function(s,t,u){const mapped=u==null?u:route(u);const r=original(s,t,mapped);page=unroute(location.href)||page;announce();return r;};}
window.addEventListener('popstate',()=>{page=unroute(location.href)||page;announce();});
function announce(){try{parent.postMessage({type:'siteport:page',url:page,title:document.title},origin);}catch{}}
// Basic localStorage/sessionStorage key namespacing is NOT a security boundary.
for(const name of ['localStorage','sessionStorage'])try{
 const storage=window[name],prefix='siteport:'+new URL(initial).origin+':';
 const keys=()=>Object.keys(storage).filter(k=>k.startsWith(prefix));
 const methods={getItem:k=>storage.getItem(prefix+k),setItem:(k,v)=>storage.setItem(prefix+k,String(v)),removeItem:k=>storage.removeItem(prefix+k),clear:()=>keys().forEach(k=>storage.removeItem(k)),key:i=>keys()[i]?.slice(prefix.length)??null};
 const facade=new Proxy({}, {get:(t,k)=>k==='length'?keys().length:k in methods?methods[k]:typeof k==='string'?methods.getItem(k):undefined,set:(t,k,v)=>{methods.setItem(k,v);return true;},deleteProperty:(t,k)=>{methods.removeItem(k);return true;},ownKeys:()=>keys().map(k=>k.slice(prefix.length)),getOwnPropertyDescriptor:()=>({configurable:true,enumerable:true})});
 Object.defineProperty(window,name,{configurable:true,get:()=>facade});
}catch{}
try{if(navigator.serviceWorker)navigator.serviceWorker.register=()=>Promise.reject(new Error('Service worker registration is disabled in this experimental shared-origin proxy'));}catch{}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',announce,{once:true});else announce();
})();
