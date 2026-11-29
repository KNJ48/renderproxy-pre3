if(typeof window==='undefined'&&typeof ServiceWorkerGlobalScope!=='undefined'){
// A path-scoped nested worker. This is compatibility isolation, not an origin security boundary.
(()=>{
 'use strict';
 const g=globalThis,NativeURL=URL,realLocation=new NativeURL(g.location.href),realOrigin=realLocation.origin;
 const match=realLocation.pathname.match(/^(\/s\/[A-Za-z0-9_-]{20,80})\/p\/(https?)\/([^/]+)\/__cpa\.sw\.js$/);
 if(!match)throw Error('Unsupported nested worker path');
 const session=match[1],prefix=session+'/p/'+match[2]+'/'+match[3],virtualOrigin=match[2]+'://'+match[3];
 const unroute=value=>{try{const u=new NativeURL(value,realLocation),m=u.origin===realOrigin&&u.pathname.match(/^\/s\/[A-Za-z0-9_-]{20,80}\/p\/(https?)\/([^/]+)(\/.*)?$/);return m?m[1]+'://'+m[2]+(m[3]||'/')+u.search+u.hash:u.href;}catch{return value;}};
 const virtualLocation=new NativeURL(unroute(realLocation.href));
 const route=value=>{const u=new NativeURL(String(value),virtualLocation);if(!['http:','https:'].includes(u.protocol))throw Error('Unsupported nested worker URL');if(u.origin===realOrigin&&(u.pathname.startsWith(session+'/p/')||u.pathname.startsWith(session+'/__up/')))return u.href;return realOrigin+session+'/p/'+u.protocol.slice(0,-1)+'/'+u.host+u.pathname+u.search+u.hash;};
 const nativeFetch=g.fetch.bind(g),nativeListen=g.addEventListener.bind(g);
 const requestURL=Object.getOwnPropertyDescriptor(Request.prototype,'url').get;
 const responseURL=Object.getOwnPropertyDescriptor(Response.prototype,'url').get;
 const clientURL=Object.getOwnPropertyDescriptor(Client.prototype,'url').get;
 const proxyRequest=r=>new Proxy(r,{get(t,k){if(k==='url')return unroute(requestURL.call(t));if(k==='referrer')return t.referrer?unroute(t.referrer):t.referrer;if(k==='clone')return ()=>proxyRequest(t.clone());const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;}});
 const virtualResponse=r=>{const raw=responseURL.call(r),clone=r.clone.bind(r);try{Object.defineProperty(r,'url',{configurable:true,get:()=>unroute(raw)});Object.defineProperty(r,'clone',{configurable:true,value:()=>virtualResponse(clone())});}catch{}return r;};
 Object.defineProperty(g,'location',{configurable:true,writable:true,value:virtualLocation});
 Object.defineProperty(g,'origin',{configurable:true,writable:true,value:virtualOrigin});
 // Do not expose unrelated management/other-site clients to the upstream worker.
 const nativeClients=g.clients,getClient=nativeClients.get.bind(nativeClients),matchAll=nativeClients.matchAll.bind(nativeClients);
 const belongs=c=>{try{const u=new NativeURL(clientURL.call(c));return u.origin===realOrigin&&u.pathname.startsWith(prefix+'/');}catch{return false;}};
 const wrapClient=c=>!c?c:new Proxy(c,{get(t,k){if(k==='url')return unroute(clientURL.call(t));if(k==='navigate')return u=>t.navigate(route(u)).then(wrapClient);const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;}});
 const clientsFacade={get:async id=>{const c=await getClient(id);return belongs(c)?wrapClient(c):undefined;},matchAll:async o=>(await matchAll(o)).filter(belongs).map(wrapClient),claim:nativeClients.claim.bind(nativeClients),openWindow:async u=>wrapClient(await nativeClients.openWindow(route(u)))};
 Object.defineProperty(g,'clients',{configurable:true,value:new Proxy(nativeClients,{get(t,k){if(k in clientsFacade)return clientsFacade[k];const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;}})});
 // Keep caches local to this session + upstream origin; never enumerate/delete SitePort's asset cache.
 const storage=g.caches,cachePrefix='siteport-nested:'+encodeURIComponent(prefix)+':';
 const storageFacade={open:n=>storage.open(cachePrefix+n),has:n=>storage.has(cachePrefix+n),delete:n=>storage.delete(cachePrefix+n),keys:async()=>(await storage.keys()).filter(n=>n.startsWith(cachePrefix)).map(n=>n.slice(cachePrefix.length)),match:async(r,o={})=>{if(o.cacheName!==undefined)return storage.match(r,{...o,cacheName:cachePrefix+o.cacheName});for(const n of await storageFacade.keys()){const c=await storageFacade.open(n),v=await c.match(r,o);if(v)return v;}}};
 Object.defineProperty(g,'caches',{configurable:true,value:storageFacade});
 try{Object.defineProperty(g.registration,'scope',{configurable:true,value:virtualOrigin+'/'});}catch{}
 g.fetch=async(input,init)=>{
  const url=route(typeof input==='string'||input instanceof NativeURL?input:input.url);
  const config=input instanceof Request?{method:input.method,headers:input.headers,body:['GET','HEAD'].includes(input.method)?undefined:await input.clone().arrayBuffer(),redirect:input.redirect,credentials:input.credentials}:{};
  return virtualResponse(await nativeFetch(url,{...config,...init}));
 };
 g.addEventListener=(type,handler,...rest)=>nativeListen(type,function(event){
  if(type!=='fetch')return typeof handler==='function'?handler.call(this,event):handler.handleEvent(event);
  if(!new NativeURL(requestURL.call(event.request)).pathname.startsWith(prefix+'/'))return;
  const request=proxyRequest(event.request),wrapped=new Proxy(event,{get(t,k){if(k==='request')return request;const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;}});
  return typeof handler==='function'?handler.call(this,wrapped):handler.handleEvent(wrapped);
 },...rest);
})();

}else{
(()=>{
'use strict';
const cfg=window.__UP_CONFIG__||{},initial=cfg.url;if(!initial)return;
const origin=location.origin,scope=cfg.session?'/s/'+cfg.session:'';
const strip=p=>p.replace(/^\/s\/[A-Za-z0-9_-]{20,80}(?=\/)/,'');
const unroute=value=>{try{const u=new URL(String(value),location.href),p=strip(u.pathname);if(u.origin===origin){const m=p.match(/^\/p\/(https?)\/([^/]+)(\/.*)?$/);if(m)return m[1]+'://'+m[2]+(m[3]||'/')+u.search+u.hash;}}catch{}return null;};
let page=unroute(location.href)||initial;
function route(value,ws=false){
 try{
  let raw=String(value);if(raw.startsWith('#'))return raw;
  // Once inside a Croxy destination, preserve the second proxy hop. Do not
  // turn its ordinary destination links/APIs into direct SitePort requests.
  if(cfg.croxyBridge&&!ws){try{
   const gateway=new URL(page),token=gateway.searchParams.get('__cpo');
   if(token&&token!=='1'){
    const targetOrigin=new URL(atob(token)).origin;
    if(['http:','https:'].includes(new URL(targetOrigin).protocol)){
     const decoded=unroute(raw),base=new URL(gateway.href);base.searchParams.delete('__cpo');base.protocol=new URL(targetOrigin).protocol;base.host=new URL(targetOrigin).host;
     let candidate=new URL(decoded||raw,base);
     // Native Request('/api') resolves against the browser's real origin before
     // Croxy can virtualize it. Repair that one internal-origin token.
     if(candidate.origin===gateway.origin&&candidate.searchParams.has('__cpo')){
      try{if(new URL(atob(candidate.searchParams.get('__cpo'))).origin===origin){candidate.searchParams.delete('__cpo');candidate=new URL(candidate.pathname+candidate.search+candidate.hash,targetOrigin);}}catch{}
     }
     const localControl=candidate.origin===origin&&(candidate.pathname.startsWith(scope+'/__up/')||candidate.pathname.startsWith('/__up/'));
     const gatewayControl=candidate.origin===gateway.origin&&/^\/__(?:cpa[.]|cpi[.]|cp2[.])/.test(candidate.pathname);
     if(!localControl&&!gatewayControl&&['http:','https:'].includes(candidate.protocol)){
      if(candidate.origin===origin&&!decoded)candidate=new URL(candidate.pathname+candidate.search+candidate.hash,targetOrigin);
      if(!(candidate.origin===gateway.origin&&candidate.searchParams.has('__cpo'))){
       if(candidate.origin===gateway.origin)candidate=new URL(candidate.pathname+candidate.search+candidate.hash,targetOrigin);
       const upstream=new URL(candidate.pathname+candidate.search+candidate.hash,gateway.origin);upstream.searchParams.set('__cpo',btoa(candidate.origin).replace(/=+$/,''));candidate=upstream;
      }
      raw=candidate.href;
     }
    }
   }
  }catch{}}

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
try{if(navigator.serviceWorker){
 const container=navigator.serviceWorker,nativeRegister=container.register.bind(container),getRegistration=container.getRegistration.bind(container),getRegistrations=container.getRegistrations.bind(container),registrationScope=Object.getOwnPropertyDescriptor(ServiceWorkerRegistration.prototype,'scope').get;
 container.register=()=>Promise.reject(new Error('Service worker registration is disabled in this experimental shared-origin proxy'));
 if(cfg.croxyBridge){
  let finishReady;const pendingReady=new Promise(resolve=>finishReady=resolve);
  const mappedRoot=origin+scope+'/p/'+new URL(page).protocol.slice(0,-1)+'/'+new URL(page).host+'/';
  const waitActive=registration=>new Promise(resolve=>{if(registration.active)return resolve(registration);const worker=registration.installing||registration.waiting;if(worker)worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve(registration);});});
  Object.defineProperty(container,'ready',{configurable:true,get:()=>getRegistration(mappedRoot).then(r=>r&&registrationScope.call(r)===mappedRoot?waitActive(r):pendingReady)});
  container.getRegistration=async u=>{const r=await getRegistration(u?route(u):mappedRoot);return r&&registrationScope.call(r)===mappedRoot?r:undefined;};
  container.getRegistrations=async()=>(await getRegistrations()).filter(r=>registrationScope.call(r)===mappedRoot);
  container.register=async(u,o)=>{
   const target=new URL(unroute(u)||u,page);
   if(target.protocol!=='https:'||target.pathname!=='/__cpa.sw.js'||target.origin!==new URL(page).origin)throw Error('Only the current Croxy launch worker is allowed');
   const mapped=route(target.href),registration=await nativeRegister(mapped,{type:'classic',updateViaCache:'none',scope:new URL('.',mapped).href});
   waitActive(registration).then(finishReady);return registration;
  };
  // Croxy stores the prototype's native methods under these names later.
  // Keep those escape hatches mapped as well, rather than doing native
  // getRegistration('https://upstream/') on SitePort's shared origin.
  Object.defineProperty(container,'__cpOriginalGetRegistration',{configurable:true,value:container.getRegistration});
  Object.defineProperty(container,'__cpOriginalRegister',{configurable:true,value:container.register});
 }
}}catch{}
// Keep Croxy's root-relative Location assignments inside the proxy.
if(cfg.croxyBridge&&window.navigation)window.navigation.addEventListener('navigate',e=>{
 if(!e.cancelable)return;const u=new URL(e.destination.url);if(!['http:','https:'].includes(u.protocol))return;
 if(u.origin===origin&&(u.pathname.startsWith(scope+'/p/')||u.pathname.startsWith(scope+'/__up/')))return;
 const mapped=route(u.href);if(mapped!==u.href){e.preventDefault();location.assign(mapped);}
});
// Count explicit navigations of the displayed page, not nested advertising frames.
let primaryFrame=false;try{primaryFrame=parent!==window&&parent.document.getElementById('page')?.contentWindow===window;}catch{}
const userNavigation=value=>{const target=unroute(route(value))||new URL(value,page).href,bytes=new TextEncoder().encode(target);return origin+scope+'/__up/navigate/'+btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
if(primaryFrame){
 document.addEventListener('click',e=>{const a=e.target?.closest?.('a[href]');if(!e.isTrusted||e.defaultPrevented||!a||a.hasAttribute('download'))return;const h=a.getAttribute('href');if(!h||h.startsWith('#')||!['','_self','_top','_parent'].includes(a.target))return;try{const u=new URL(h,location.href);if(!['http:','https:'].includes(u.protocol)||u.pathname.startsWith(scope+'/__up/navigate/'))return;attr.call(a,'href',userNavigation(u.href));}catch{}},false);
 document.addEventListener('submit',e=>{if(!e.isTrusted||e.defaultPrevented)return;const f=e.target;if(!f?.action||!['','_self','_top','_parent'].includes(f.target))return;try{if(!new URL(f.action).pathname.startsWith(scope+'/__up/navigate/'))attr.call(f,'action',userNavigation(f.action));}catch{}},false);
}

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',announce,{once:true});else announce();
})();

// Croxy encoded bootstrap compatibility; enabled only for the selected gateway.
(()=>{
 const cfg=window.__UP_CONFIG__;if(!cfg?.croxyBridge)return;
 const realWindow=window,realOrigin=location.origin,scope='/s/'+cfg.session;
 const unroute=value=>{try{const u=new URL(value,location.href),m=u.origin===realOrigin&&u.pathname.match(/^\/s\/[^/]+\/p\/(https?)\/([^/]+)(\/.*)?$/);return m?m[1]+'://'+m[2]+(m[3]||'/')+u.search+u.hash:null;}catch{return null;}};
 const current=()=>new URL(unroute(realWindow.location.href)||cfg.url);
 const route=value=>{const u=new URL(String(value),current());if(u.origin===realOrigin&&u.pathname.startsWith(scope+'/'))return u.href;return realOrigin+scope+'/p/'+u.protocol.slice(0,-1)+'/'+u.host+u.pathname+u.search+u.hash;};
 const virtualLocation=new Proxy({},{get(t,k){if(k==='assign')return u=>realWindow.location.assign(route(u));if(k==='replace')return u=>realWindow.location.replace(route(u));if(k==='reload')return ()=>realWindow.location.reload();if(k===Symbol.toPrimitive||k==='toString'||k==='valueOf')return ()=>current().href;return current()[k];},set(t,k,v){const u=current();u[k]=v;realWindow.location.assign(route(u));return true;}});
 const virtualDocument=document;
 let virtualWindow;
 virtualWindow=new Proxy({}, {get(t,k){if(['window','self','globalThis'].includes(k))return virtualWindow;if(k==='location')return virtualLocation;if(k==='document')return virtualDocument;if(k==='origin')return current().origin;const v=Reflect.get(realWindow,k,realWindow);return ['addEventListener','removeEventListener','dispatchEvent','setTimeout','setInterval','clearTimeout','clearInterval','atob','btoa','getComputedStyle'].includes(k)&&typeof v==='function'?v.bind(realWindow):v;},set(t,k,v){if(k==='location'){realWindow.location.assign(route(v));return true;}realWindow[k]=v;return true;},has(t,k){return k in realWindow;},getOwnPropertyDescriptor(t,k){const d=Object.getOwnPropertyDescriptor(realWindow,k);return d?{...d,configurable:true}:undefined;},defineProperty(t,k,d){return Reflect.defineProperty(realWindow,k,d);}});
 const NativeFunction=realWindow.Function;
 realWindow.Function=new Proxy(NativeFunction,{construct(T,args){
  const body=args[args.length-1];if(typeof body!=='string'||!body.includes('__Cpn'))return Reflect.construct(T,args);
  const fn=Reflect.construct(T,[...args.slice(0,-1),'window','self','globalThis','location','document',body]);
  return function(...a){return fn.call(virtualWindow,...a,virtualWindow,virtualWindow,virtualWindow,virtualLocation,virtualDocument);};
 },apply(T,thisArg,args){return Reflect.construct(realWindow.Function,args);}});
})();

}
