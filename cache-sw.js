'use strict';
// MineFun public, content-hashed assets only. Not an offline page or API cache.
const NAME='siteport-minefun-assets-v1',MAX_BYTES=128*1024*1024,MAX_ITEM=8*1024*1024,MAX_ITEMS=4096;
let writes=Promise.resolve(),metadataPromise=null;
let cacheHits=0;
function asset(request){
 const u=new URL(request.url);
 if(u.origin!==self.location.origin||request.method!=='GET'||request.headers.has('Range')||request.headers.has('Authorization')||request.headers.has('X-Up-Authorization'))return null;
 const m=u.pathname.match(/^\/s\/([A-Za-z0-9_-]{20,80})\/p\/https\/(minefun\.io|cdn\.minefun\.io)(\/[^?#]+)$/);
 if(!m||u.search)return null;
 const hashed=m[2]==='minefun.io'&&m[3].startsWith('/assets/')&&/-[A-Za-z0-9_-]{8}\.(?:js|css|wasm|glb|gltf|ktx2|png|jpe?g|webp|avif|gif|svg|woff2?|ttf|ico)$/i.test(m[3]);
 const library=m[2]==='minefun.io'&&/^\/libs\/(?:basis|draco)\/[A-Za-z0-9_.-]+\.(?:js|wasm)$/.test(m[3]);
 const cdn=m[2]==='cdn.minefun.io'&&/^\/(?:store|common)\/[A-Za-z0-9_./-]+\.(?:glb|png|webp|jpe?g|ktx2)$/.test(m[3]);
 if(!hashed&&!library&&!cdn)return null;
 return {sid:m[1],hashed,key:new Request(self.location.origin+'/__siteport_asset_v1/'+m[2]+m[3])};
}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('siteport-minefun-assets-')&&name!==NAME)await caches.delete(name);
 await self.clients.claim();
})()));
function fresh(response){
 const ttl=Number(response.headers.get('X-SitePort-Cache-TTL'));
 const saved=Number(response.headers.get('X-SitePort-Cache-Saved'));
 return ttl>0&&saved>0&&Date.now()-saved<ttl*1000;
}
async function restored(response,sid){
 const h=new Headers(response.headers),ct=h.get('Content-Type')||'';
 h.delete('Content-Encoding');h.delete('Content-Length');h.delete('ETag');h.delete('Content-MD5');
 for(const key of [...h.keys()])if(key.startsWith('x-siteport-cache-'))h.delete(key);
 h.set('X-SitePort-Local-Cache','HIT');
 const old=response.headers.get('X-SitePort-Cache-Session');
 if(old&&old!==sid&&/(?:javascript|ecmascript|text\/css)/i.test(ct)){
  // Proxy transformations contain session routes. Rebind only this exact old route prefix.
  let text=await response.text();
  if(old&&old!==sid)text=text.split('/s/'+old+'/').join('/s/'+sid+'/');
  return new Response(text,{status:200,headers:h});
 }
 return new Response(response.body,{status:200,headers:h});
}
async function metadata(cache){
 if(!metadataPromise)metadataPromise=(async()=>{
  const index=new Map(),keys=await cache.keys();
  // One bounded parallel index build, not a full-body/header scan for every asset.
  for(let i=0;i<keys.length;i+=24){
   const batch=await Promise.all(keys.slice(i,i+24).map(async key=>{
    const r=await cache.match(key);return r?{key,size:Number(r.headers.get('X-SitePort-Cache-Bytes'))||0}:null;
   }));
   for(const item of batch)if(item)index.set(item.key.url,item.size);
  }
  return {index,bytes:[...index.values()].reduce((a,b)=>a+b,0)};
 })();
 return metadataPromise;
}
async function trim(cache,info,size){
 const state=await metadata(cache),key=info.key.url;
 state.bytes-=state.index.get(key)||0;state.index.delete(key);
 state.index.set(key,size);state.bytes+=size;
 while(state.bytes>MAX_BYTES||state.index.size>MAX_ITEMS){
  const [old,n]=state.index.entries().next().value;
  await cache.delete(old);state.index.delete(old);state.bytes-=n;
 }
}

async function store(info,response){
 const cc=response.headers.get('Cache-Control')||'',vary=response.headers.get('Vary')||'';
 if(response.status!==200||!/(?:^|[,\s])private(?:[,\s]|$)/i.test(cc)||/no-store|no-cache/i.test(cc)||vary.trim()==='*')return;
 const age=cc.match(/max-age\s*=\s*(\d+)/i);if(!age)return;
 if(vary.split(',').some(v=>!['','accept-encoding'].includes(v.trim().toLowerCase())))return;
 const bytes=await response.arrayBuffer();if(bytes.byteLength>MAX_ITEM)return;
 const h=new Headers(response.headers);
 h.delete('Content-Encoding');h.delete('Content-Length');
 h.set('X-SitePort-Cache-Session',info.sid);h.set('X-SitePort-Cache-Bytes',String(bytes.byteLength));h.set('X-SitePort-Cache-Saved',String(Date.now()));
 // A hash identifies the asset version. Cache for 30 days; new hashes use new keys.
 h.set('X-SitePort-Cache-TTL',String(info.hashed&&/immutable/i.test(cc)?30*24*3600:Math.min(Number(age[1]),86400)));
 const cache=await caches.open(NAME);
 await metadata(cache);
 await cache.put(info.key,new Response(bytes,{status:200,headers:h}));await trim(cache,info,bytes.byteLength);
}
self.addEventListener('fetch',event=>{
 const info=asset(event.request);if(!info)return;
 event.respondWith((async()=>{
  let cache,hit;
  try{cache=await caches.open(NAME);hit=await cache.match(info.key);if(hit&&fresh(hit)){cacheHits++;return restored(hit,info.sid);};}catch{}
  let request=event.request;
  if(hit?.headers.get('ETag')&&hit.headers.get('X-SitePort-Cache-Session')===info.sid){
   const headers=new Headers(request.headers);headers.set('If-None-Match',hit.headers.get('ETag'));
   request=new Request(request,{headers,cache:'no-store'});
  }
  const response=await fetch(request);
  if(response.status===304&&hit){cacheHits++;return restored(hit,info.sid);}
  const copy=response.clone();writes=writes.catch(()=>{}).then(()=>store(info,copy)).catch(()=>{});
  event.waitUntil(writes);
  return response;
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type==='siteport-cache-info')event.waitUntil((async()=>{
  await writes.catch(()=>{});
  const state=await metadata(await caches.open(NAME));
  event.ports[0]?.postMessage({items:state.index.size,bytes:state.bytes,hits:cacheHits});
 })());
 if(event.data?.type==='siteport-cache-clear')event.waitUntil((async()=>{
  await writes.catch(()=>{});await caches.delete(NAME);metadataPromise=null;cacheHits=0;event.ports[0]?.postMessage({ok:true});
 })());
});
