import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {tripAlert} from '../src/trip.mjs';

const source=(await readFile(new URL('../web/trip-ui.mjs',import.meta.url),'utf8')).replace(/^import[^\n]*\n/gm,'');
const settle=async()=>{for(let n=0;n<15;n++)await Promise.resolve();};
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
function browser(route){
 const elements=new Map(),listeners=new Map(),requests=[];let plays=0,clock=Date.now();
 class ClockDate extends Date{static now(){return clock;}}
 const element=id=>{if(!elements.has(id))elements.set(id,{id,hidden:true,checked:false,disabled:false,textContent:'',children:[],replaceChildren(){this.children=[];},append(...children){this.children.push(...children);}});return elements.get(id);};
 const add=(type,fn)=>{if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);};
 const dispatch=(type,detail)=>{for(const fn of listeners.get(type)??[])fn({type,detail});};
 const context=vm.createContext({Date:ClockDate,performance:{now:()=>clock},AbortSignal,Event,tripAlert,absoluteTime:String,navigator:{},
  document:{hidden:false,getElementById:element,addEventListener:add,createElement:element,createTextNode:text=>({textContent:text})},
  window:{addEventListener:add,dispatchEvent:event=>dispatch(event.type,event.detail)},
  setTimeout:()=>1,clearTimeout(){},createTripSound:()=>({play:async()=>{plays++;},stop(){},prime:async()=>{}}),
  fetch:async path=>{requests.push(path);return route?await route():{ok:true,json:async()=>({alternatives:[],serverTime:Date.now()})};}
 });
 vm.runInContext(source,context,{filename:'web/trip-ui.mjs'});
 const at=clock,closed={id:'11111111-1111-4111-8111-111111111111',name:'Offline trip fixture',mode:'camera',source:'camera',status:'CLOSED',lastSeenAt:at,lastConfirmedAt:at,serverTime:at};
 return {element,dispatch,requests,closed,plays:()=>plays,advance:ms=>clock+=ms};
}

test('Starting a trip after a connection loss cannot resurrect the cached CLOSED result',async()=>{
 const b=browser();b.dispatch('storewitness-status',b.closed);b.dispatch('storewitness-offline');
 b.element('trip-watch').onclick();await settle();
 assert.equal(b.plays(),0);assert.equal(b.element('trip-alert').hidden,true);
 assert.doesNotMatch(b.element('trip-note').textContent,/currently reports CLOSED/);
});

test('Stopping and restarting an offline watch waits for a fresh status before alarming again',async()=>{
 const b=browser();b.dispatch('storewitness-status',b.closed);b.element('trip-watch').onclick();await settle();assert.equal(b.plays(),1);
 b.dispatch('storewitness-offline');b.element('trip-watch').onclick();b.element('trip-watch').onclick();await settle();
 assert.equal(b.plays(),1);assert.equal(b.element('trip-alert').hidden,true);
});

test('An offline alternatives action waits instead of using the previous destination status',async()=>{
 const b=browser();b.dispatch('storewitness-status',b.closed);b.dispatch('storewitness-offline');
 b.element('trip-refresh').onclick();await settle();
 assert.equal(b.requests.length,0);assert.equal(b.element('trip-alert').hidden,true);
});

test('A fresh response permits a new trip watch after the connection returns',async()=>{
 const b=browser();b.dispatch('storewitness-status',b.closed);b.dispatch('storewitness-offline');
 b.dispatch('storewitness-status',{...b.closed,lastSeenAt:Date.now(),serverTime:Date.now()});b.element('trip-watch').onclick();await settle();
 assert.equal(b.plays(),1);assert.equal(b.element('trip-alert').hidden,false);
});

test('A manual alternatives reply cannot restore its list or note after going offline',async()=>{
 const pending=deferred(),b=browser(()=>pending.promise);b.dispatch('storewitness-status',b.closed);
 const refreshing=b.element('trip-refresh').onclick();await settle();b.dispatch('storewitness-offline');
 pending.resolve({ok:true,json:async()=>({alternatives:[],serverTime:Date.now()})});await refreshing;await settle();
 assert.match(b.element('trip-alternative-note').textContent,/Reconnect/);assert.equal(b.element('trip-alternatives').children.length,0);
});

test('The explicit test alarm remains available while offline without claiming a real closure',async()=>{
 const b=browser();b.dispatch('storewitness-offline');b.element('trip-test').onclick();await settle();
 assert.equal(b.plays(),1);assert.match(b.element('trip-alert-title').textContent,/Test alert/);
});

test('Network transit cannot extend a linked branch OPEN recommendation beyond its expiry',async()=>{
 const pending=deferred(),b=browser(()=>pending.promise);b.dispatch('storewitness-status',b.closed);
 const refreshing=b.element('trip-refresh').onclick();await settle();b.advance(2000);
 // The server's branch observation had only one second left when checked.
 const branch={...b.closed,id:'22222222-2222-4222-8222-222222222222',name:'Expired branch',status:'OPEN',lastSeenAt:b.closed.serverTime-34000,distanceKm:null};
 pending.resolve({ok:true,json:async()=>({alternatives:[branch],serverTime:b.closed.serverTime})});await refreshing;await settle();
 assert.equal(b.element('trip-alternatives').children.length,0);assert.match(b.element('trip-alternative-note').textContent,/No linked location/);
});
