import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../web/service-worker.js',import.meta.url),'utf8');
function worker({offline=false,cached=true,status=200}={}){
  const listeners=new Map(),requests=[],added=[],deleted=[],matched=[],cache=new Map();let skipped=0,claimed=0;
  const self={location:{origin:'https://app.test'},clients:{claim:async()=>{claimed++;}},skipWaiting:()=>{skipped++;},addEventListener:(name,handler)=>listeners.set(name,handler)};
  const caches={open:async name=>({addAll:async urls=>{added.push({name,urls:[...urls]});for(const path of urls)cache.set(path,new Response(path==='/offline'?'Store status is unavailable. No saved store status.':'asset'));}}),keys:async()=>['another-app-cache','storewitness-offline-old','storewitness-offline-2026-12-06-v1'],delete:async name=>{deleted.push(name);return true;},match:async(path,options)=>{matched.push({path,options});return cached?cache.get(path)?.clone():undefined;}};
  class Request{constructor(input,options={}){this.url=input.url??input;this.method=input.method??'GET';this.mode=input.mode??'cors';this.cache=options.cache??input.cache??'default';}}
  const fetch=async request=>{requests.push(request);if(offline)throw Error('Offline');return new Response('NETWORK ONLY',{status});};
  vm.runInNewContext(source,{self,caches,fetch,URL,Request,Response});
  async function lifecycle(type){let pending;listeners.get(type)({waitUntil:promise=>{pending=promise;}});await pending;}
  async function request(path,{mode='cors',method='GET'}={}){let pending;listeners.get('fetch')({request:new Request({url:new URL(path,'https://app.test').href,method,mode}),respondWith:promise=>{pending=promise;}});return pending?await pending:undefined;}
  return {lifecycle,request,listeners,requests,added,deleted,matched,get skipped(){return skipped;},get claimed(){return claimed;}};
}
test('Service worker precaches only an explicit unavailable page and presentation assets',async()=>{
  const sw=worker();await sw.lifecycle('install');assert.equal(sw.added.length,1);const urls=sw.added[0].urls;assert.ok(urls.includes('/offline'));assert.ok(urls.includes('/mobile.css'));assert.equal(urls.length,6);
  assert.ok(urls.every(path=>path==='/offline'||path==='/mobile.css'||path.startsWith('/icons/')));assert.ok(urls.every(path=>!/[?#]/.test(path)));assert.equal(sw.skipped,0,'Installing must not interrupt an active camera');
});
test('API calls, private methods, external URLs and query-bearing resources are never intercepted or cached',async()=>{
  const sw=worker({offline:true});await sw.lifecycle('install');
  for(const [path,options]of [['/api/boards/id'],['/api/boards/id/history'],['/api/boards/id/connector',{method:'POST'}],['/?store=public-id',{method:'POST'}],['/mobile.css?private=secret'],['/app.mjs'],['/inspect'],['https://other.example/mobile.css']])assert.equal(await sw.request(path,options),undefined,path);
  assert.equal(sw.requests.length,0);assert.equal(sw.matched.length,0);assert.equal(sw.added.length,1);
});
test('Customer and owner navigations use fresh network requests and never enter Cache Storage',async()=>{
  const sw=worker();await sw.lifecycle('install');
  for(const path of ['/?store=public-id&view=customer','/?view=operator','/mobile?store=public-id']){const response=await sw.request(path,{mode:'navigate'});assert.equal(await response.text(),'NETWORK ONLY');}
  assert.ok(sw.requests.every(request=>request.cache==='no-store'));assert.equal(sw.matched.length,0);assert.equal(sw.added.length,1);
});
test('Offline navigation shows Unavailable rather than an old store or owner page',async()=>{
  const sw=worker({offline:true});await sw.lifecycle('install');const response=await sw.request('/?store=public-id&view=customer',{mode:'navigate'});assert.match(await response.text(),/unavailable.*No saved store status/);assert.equal(sw.matched[0].path,'/offline');assert.equal(sw.added.length,1);
  const missing=worker({offline:true,cached:false});const fallback=await missing.request('/?store=id',{mode:'navigate'});assert.equal(fallback.status,503);assert.match(await fallback.text(),/unavailable/);assert.equal(fallback.headers.get('cache-control'),'no-store');
});
test('Server errors remain server errors and exact safe offline assets can fall back',async()=>{
  const failure=worker({status:503});await failure.lifecycle('install');assert.equal((await failure.request('/',{mode:'navigate'})).status,503);assert.equal(failure.matched.length,0);
  const offline=worker({offline:true});await offline.lifecycle('install');assert.equal(await(await offline.request('/mobile.css')).text(),'asset');assert.equal(offline.matched[0].path,'/mobile.css');
});
test('Activation removes only StoreWitness old offline caches and updates require explicit activation message',async()=>{
  const sw=worker();await sw.lifecycle('activate');assert.deepEqual(sw.deleted,['storewitness-offline-old']);assert.equal(sw.claimed,1);
  sw.listeners.get('message')({data:{type:'OTHER'}});assert.equal(sw.skipped,0);sw.listeners.get('message')({data:{type:'ACTIVATE_UPDATE'}});assert.equal(sw.skipped,1);
});
