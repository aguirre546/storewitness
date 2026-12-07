import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Run the shipped entry point with browser I/O controlled. Back/Forward must
// never leave Store B's status on a URL that names Store A.
const source=(await readFile(new URL('../web/app.mjs',import.meta.url),'utf8')).replace(/^import[^\n]*\n/gm,'');
const settle=async()=>{for(let n=0;n<15;n++)await Promise.resolve();};
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const reply=data=>({ok:true,json:async()=>data});
const board=(id,at=1000)=>({id,name:'Store '+id,mode:'camera',status:'OPEN',reason:'Current observation',source:'camera',serverTime:at,lastSeenAt:at,lastConfirmedAt:at,revision:1,count:3,history:[]});
function browser(route=()=>undefined){
 const elements=new Map(),listeners=new Map(),requests=[],timeouts=new Map();let reloads=0,clock=1000,number=0;
 class ClockDate extends Date{static now(){return clock;}}
 const element=id=>{
  if(!elements.has(id))elements.set(id,{id,value:'',textContent:'',hidden:false,disabled:false,files:[],style:{setProperty(){}},dataset:{},classList:{toggle(){},add(){},remove(){}},setAttribute(){},removeAttribute(){},replaceChildren(){},append(){},focus(){},select(){},querySelector(){return element(id+':child');},querySelectorAll(){return [];}});
  return elements.get(id);
 };
 const add=(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);};
 const location={href:'https://storewitness.test/',origin:'https://storewitness.test',reload(){reloads++;}};
 const window={location,addEventListener:add,dispatchEvent(event){for(const fn of listeners.get(event.type)??[])fn(event);},scrollTo(){}};
 const context=vm.createContext({URL,Date:ClockDate,performance:{now:()=>clock},Intl,JSON,Math,Number,String,Array,Map,Promise,Uint8ClampedArray,Blob,crypto,
  document:{hidden:false,getElementById:element,querySelector:element,querySelectorAll:()=>[],addEventListener:add,createElement:element,body:{append(){}}},window,location,
  history:{replaceState(_a,_b,url){location.href=String(url);},pushState(_a,_b,url){location.href=String(url);}},
  Event:class{constructor(type){this.type=type;}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},
  requestAnimationFrame:fn=>fn(),setInterval:()=>1,clearInterval(){},setTimeout:(fn,ms)=>{const id=++number;timeouts.set(id,{fn,at:clock+ms});return id;},clearTimeout:id=>timeouts.delete(id),AbortSignal:{timeout:()=>({})},navigator:{mediaDevices:{}},
  setupCameraTools:()=>({attach:async()=>{},constraints:()=>({video:true}),options:()=>({}),report(){}}),setupSnapshots(){},absoluteTime:String,storeTime:String,
  fetch:async(path,options)=>{requests.push({path,options});const custom=route(path,options,clock);if(custom!==undefined)return await custom;return reply(board(path.split('/')[3],clock));}
 });
 vm.runInContext(source+'\n;globalThis.current=()=>({paired,publicId});',context,{filename:'web/app.mjs'});
 const connect=async id=>{element('store-id').value=id;element('pairing-token').value='private-'+id;await element('connect-store').onclick();await settle();};
 const emit=async type=>{for(const fn of listeners.get(type)??[])fn();await settle();};
 const advance=async ms=>{clock+=ms;for(let n=0;n<10;n++){const due=[...timeouts].filter(([,timer])=>timer.at<=clock);if(!due.length)break;for(const [id,timer]of due){timeouts.delete(id);timer.fn();}await settle();}};
 return {element,connect,location,requests,advance,emit,display:data=>context.display(data),refresh:()=>context.refresh(),reloads:()=>reloads,state:()=>context.current(),hide:async()=>{context.document.hidden=true;await emit('visibilitychange');},show:async()=>{context.document.hidden=false;await emit('visibilitychange');},pop:async href=>{location.href=href;await emit('popstate');}};
}

test('Back to another Store ID reloads before showing the old store under the new URL',async()=>{
 const b=browser();await b.connect('A');await b.connect('B');
 await b.pop('https://storewitness.test/?store=A&view=customer');
 assert.equal(b.reloads(),1,'A different Store ID must reload its own public state');
});

test('Forward to another Store ID also reloads, including a first store-less page',async()=>{
 const b=browser();
 await b.pop('https://storewitness.test/?store=B&view=customer');
 assert.equal(b.reloads(),1);
});

test('Back to the landing page reloads rather than keeping the prior public board',async()=>{
 const b=browser();await b.connect('A');
 await b.pop('https://storewitness.test/?view=customer');
 assert.equal(b.reloads(),1);
});

test('Back between views for the same store keeps the existing validated owner session',async()=>{
 const b=browser();await b.connect('A');
 await b.pop('https://storewitness.test/?store=A&view=operator');
 assert.equal(b.reloads(),0);assert.equal(b.state().paired.id,'A');assert.equal(b.state().paired.token,'private-A');
});

test('A stalled status refresh cannot keep the previous OPEN label past its capture deadline',async()=>{
 let gets=0;const pending=deferred(),b=browser((_path,options)=>options.method==='GET'&&++gets===2?pending.promise:undefined);
 await b.connect('A');assert.equal(b.element('public-status').textContent,'Open');
 await b.advance(10000);const refreshing=b.refresh();await settle();
 await b.advance(25000);assert.equal(b.element('public-status').textContent,'Unavailable');
 pending.resolve(reply({...board('A',11000),status:'UNAVAILABLE'}));await refreshing;
});

test('An owner override expires locally even when no later response arrives',async()=>{
 const b=browser();await b.connect('A');
 b.display({...board('A'),source:'owner',override:{status:'OPEN',expiresAt:61000,setAt:1000,kind:'status'}});
 await b.advance(59999);assert.equal(b.element('public-status').textContent,'Open');
 await b.advance(1);assert.equal(b.element('public-status').textContent,'Unavailable');
});

test('The phone offline event immediately removes a current OPEN assertion',async()=>{
 const b=browser();await b.connect('A');assert.equal(b.element('public-status').textContent,'Open');
 await b.emit('offline');assert.equal(b.element('public-status').textContent,'Unavailable');
 assert.match(b.element('public-status-detail').textContent,/offline/i);
});

test('Returning to the phone app waits for a new response and discards an older hidden request',async()=>{
 let gets=0;const hiddenReply=deferred(),freshReply=deferred(),b=browser((_path,options)=>{
  if(options.method==='GET'){gets++;if(gets===2)return hiddenReply.promise;if(gets===3)return freshReply.promise;}
 });
 await b.connect('A');const refreshing=b.refresh();await settle();await b.hide();await b.show();
 assert.equal(b.element('public-status').textContent,'Unavailable');
 hiddenReply.resolve(reply({...board('A'),status:'CLOSED'}));await refreshing;await settle();
 assert.equal(b.element('public-status').textContent,'Unavailable','Pre-hide response must not restore a status');
 freshReply.resolve(reply(board('A')));await settle();assert.equal(b.element('public-status').textContent,'Open');
});

test('A reply delayed beyond its remaining freshness window cannot restore OPEN on arrival',async()=>{
 const delayed=deferred(),b=browser((_path,options)=>options.method==='GET'?delayed.promise:undefined);
 // The server read a 30-second-old capture. A six-second reply delay stays
 // within the real 12-second request timeout but exhausts its five seconds left.
 await b.connect('A');await b.advance(6000);delayed.resolve(reply({...board('A'),serverTime:31000}));await settle();await b.advance(0);
 assert.equal(b.element('public-status').textContent,'Unavailable','Network transit must consume the response freshness window');
});

for(const interruption of ['offline','hidden'])test('A delayed manual history reload cannot restore OPEN after the page becomes '+interruption,async()=>{
 let gets=0;const delayed=deferred(),b=browser((_path,options)=>options.method==='GET'&&++gets===2?delayed.promise:undefined);
 await b.connect('A');const reloading=b.element('history-reload').onclick();await settle();
 if(interruption==='hidden')await b.hide();else await b.emit('offline');
 assert.equal(b.element('public-status').textContent,'Unavailable');delayed.resolve(reply(board('A')));await reloading;
 assert.equal(b.element('public-status').textContent,'Unavailable');assert.equal(b.element('history-reload').disabled,false);
 assert.doesNotMatch(b.element('history-archive-status').textContent,/Loaded saved history/);
});

test('A delayed manual history reload cannot announce another store history after switching stores',async()=>{
 let gets=0;const delayed=deferred(),b=browser((path,options)=>path==='/api/boards/A'&&options.method==='GET'&&++gets===2?delayed.promise:undefined);
 await b.connect('A');const reloading=b.element('history-reload').onclick();await settle();await b.connect('B');
 delayed.resolve(reply(board('A')));await reloading;
 assert.equal(b.element('public-store-name').textContent,'Store B');assert.doesNotMatch(b.element('history-archive-status').textContent,/Loaded saved history/);assert.equal(b.element('history-reload').disabled,false);
});
