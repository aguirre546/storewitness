import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {tripAlert} from '../src/trip.mjs';
import {sessionGuard} from '../src/lifecycle.mjs';

// Exercise the production event handlers. Only browser I/O is replaced.
const source=async name=>(await readFile(new URL('../web/'+name,import.meta.url),'utf8')).replace(/^import[^\n]*\n/gm,'');
const [tripSource,inspectSource]=await Promise.all([source('trip-ui.mjs'),source('inspect.mjs')]);
const settle=async()=>{for(let n=0;n<12;n++)await Promise.resolve();};
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}

function tripFixture({fetchResponse}={}){
 const elements=new Map(),listeners=new Map(),requests=[],timers=new Map();let plays=0,timerNumber=0,refreshes=0;
 const element=id=>{if(!elements.has(id)){let text='';elements.set(id,{id,hidden:true,checked:false,textWrites:0,get textContent(){return text;},set textContent(value){text=value;this.textWrites++;},children:[],replaceChildren(){this.children=[];},append(...children){this.children.push(...children);}});}return elements.get(id);};
 const add=(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);};
 const dispatch=(name,detail)=>(listeners.get(name)??[]).forEach(fn=>fn({detail}));
 const document={hidden:false,getElementById:element,addEventListener:add,createElement:element,createTextNode:text=>({textContent:text})};
 const context=vm.createContext({
  createTripSound:callbacks=>({play:async()=>{plays++;},stop(){callbacks.onPhase('Stopped');},prime:async()=>{}}),tripAlert,absoluteTime:String,
  document,window:{addEventListener:add,dispatchEvent:event=>{if(event.type==='storewitness-refresh')refreshes++;dispatch(event.type,event.detail);}},navigator:{},Date,AbortSignal,Event,
  setTimeout:(fn,ms)=>{const id=++timerNumber;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
  fetch:async path=>{requests.push(path);return fetchResponse?fetchResponse():{ok:true,json:async()=>({alternatives:[],serverTime:Date.now()})};}
 });
 vm.runInContext(tripSource,context,{filename:'web/trip-ui.mjs'});
 const now=Date.now(),data={id:'11111111-1111-4111-8111-111111111111',name:'Trip fixture',mode:'camera',source:'camera',status:'CLOSED',lastSeenAt:now,lastConfirmedAt:now,serverTime:now};
 return {element,dispatch,document,requests,plays:()=>plays,refreshes:()=>refreshes,data};
}

test('A reconnect restores the same confirmed closure and alternatives without repeating its alarm',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',f.data);f.element('trip-watch').onclick();await settle();
 assert.equal(f.element('trip-alert').hidden,false);assert.equal(f.plays(),1);
 const before=f.requests.length;f.dispatch('storewitness-offline');
 assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/Connection lost/);
 f.dispatch('storewitness-status',{...f.data,lastSeenAt:Date.now(),serverTime:Date.now()});await settle();
 assert.equal(f.element('trip-alert').hidden,false);assert.match(f.element('trip-note').textContent,/currently reports CLOSED/);
 assert.doesNotMatch(f.element('trip-note').textContent,/Connection lost/);assert.equal(f.plays(),1);
 assert.equal(f.requests.length,before+1);assert.doesNotMatch(f.element('trip-alternative-note').textContent,/Reconnect/);
});

test('Repeated closure polls refresh the warning text but do not replay audio or duplicate alternatives requests',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',f.data);f.element('trip-watch').onclick();await settle();const before=f.requests.length;
 f.dispatch('storewitness-status',{...f.data,name:'Updated destination name',lastSeenAt:Date.now(),serverTime:Date.now()});await settle();
 assert.match(f.element('trip-alert-text').textContent,/Updated destination name/);assert.equal(f.plays(),1);assert.equal(f.requests.length,before);
 f.dispatch('storewitness-status',{...f.data,lastConfirmedAt:f.data.lastConfirmedAt+1,lastSeenAt:Date.now(),serverTime:Date.now()});
 assert.equal(f.plays(),2);
});

test('Unchanged closure polls do not rewrite live alert or status note text; meaningful changes still update them',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',f.data);f.element('trip-watch').onclick();await settle();
 const title=f.element('trip-alert-title'),message=f.element('trip-alert-text'),note=f.element('trip-note'),titleWrites=title.textWrites,messageWrites=message.textWrites,noteWrites=note.textWrites;
 for(let n=0;n<5;n++)f.dispatch('storewitness-status',{...f.data,lastSeenAt:Date.now(),serverTime:Date.now()});
 assert.equal(title.textWrites,titleWrites);assert.equal(message.textWrites,messageWrites);assert.equal(note.textWrites,noteWrites);assert.equal(f.plays(),1);
 f.dispatch('storewitness-status',{...f.data,name:'Renamed store',lastSeenAt:Date.now(),serverTime:Date.now()});
 assert.equal(title.textWrites,titleWrites);assert.equal(message.textWrites,messageWrites+1);assert.match(message.textContent,/Renamed store/);assert.equal(f.plays(),1);
 f.dispatch('storewitness-offline');f.dispatch('storewitness-status',{...f.data,name:'Renamed store',lastSeenAt:Date.now(),serverTime:Date.now()});await settle();
 assert.equal(f.element('trip-alert').hidden,false);assert.equal(title.textWrites,titleWrites);assert.equal(message.textWrites,messageWrites+1);assert.equal(note.textWrites,noteWrites+2);assert.match(note.textContent,/currently reports CLOSED/);assert.equal(f.plays(),1);
});

test('Unchanged OPEN and uncertain polls do not repeat the trip or stopped audio status announcement',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();const note=f.element('trip-note'),audio=f.element('trip-audio-status'),openWrites=note.textWrites,audioWrites=audio.textWrites;
 for(let n=0;n<5;n++)f.dispatch('storewitness-status',{...f.data,status:'OPEN',serverTime:Date.now()});
 assert.equal(note.textWrites,openWrites);assert.equal(audio.textWrites,audioWrites);f.dispatch('storewitness-status',{...f.data,status:'UNCERTAIN',serverTime:Date.now()});const uncertainWrites=note.textWrites;
 assert.equal(uncertainWrites,openWrites+1);assert.match(note.textContent,/uncertain/);
 for(let n=0;n<5;n++)f.dispatch('storewitness-status',{...f.data,status:'UNCERTAIN',serverTime:Date.now()});
 assert.equal(note.textWrites,uncertainWrites);assert.equal(audio.textWrites,audioWrites);
});

test('Returning to a visible page restores a closure while a later OPEN reading removes it',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',f.data);f.element('trip-watch').onclick();await settle();const before=f.requests.length;
 f.document.hidden=true;f.dispatch('visibilitychange');assert.equal(f.element('trip-alert').hidden,true);
 f.document.hidden=false;f.dispatch('visibilitychange');f.dispatch('storewitness-status',{...f.data,lastSeenAt:Date.now(),serverTime:Date.now()});await settle();
 assert.equal(f.element('trip-alert').hidden,false);assert.equal(f.plays(),1);assert.equal(f.requests.length,before+1);
 f.dispatch('storewitness-status',{...f.data,status:'OPEN',lastSeenAt:Date.now(),serverTime:Date.now()});
 assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/currently reports OPEN/);
});

test('A late hidden closure stays silent and unannounced until a fresh foreground status arrives',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();await settle();const requests=f.requests.length;
 f.document.hidden=true;f.dispatch('visibilitychange');f.dispatch('storewitness-status',f.data);await settle();
 assert.equal(f.plays(),0);assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/paused while hidden/);assert.equal(f.requests.length,requests);
 f.document.hidden=false;f.dispatch('visibilitychange');await settle();
 assert.equal(f.refreshes(),1);assert.equal(f.plays(),0);assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/Waiting for a fresh status/);
 f.dispatch('storewitness-status',{...f.data,serverTime:Date.now(),lastSeenAt:Date.now()});await settle();
 assert.equal(f.plays(),1);assert.equal(f.element('trip-alert').hidden,false);assert.equal(f.requests.length,requests+1);
 f.dispatch('storewitness-status',{...f.data,serverTime:Date.now(),lastSeenAt:Date.now()});assert.equal(f.plays(),1);
});

test('A hidden unheard closure is discarded when the fresh foreground reading reports OPEN',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();await settle();
 f.document.hidden=true;f.dispatch('visibilitychange');f.dispatch('storewitness-status',f.data);
 f.document.hidden=false;f.dispatch('visibilitychange');f.dispatch('storewitness-status',{...f.data,status:'OPEN',serverTime:Date.now(),lastSeenAt:Date.now()});
 assert.equal(f.plays(),0);assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/currently reports OPEN/);
});

test('Hidden offline and test-alert events cannot replace the paused watch or restart its audio',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();
 f.document.hidden=true;f.dispatch('visibilitychange');f.dispatch('storewitness-offline');f.element('trip-test').onclick();
 assert.equal(f.plays(),0);assert.equal(f.element('trip-alert').hidden,true);assert.match(f.element('trip-note').textContent,/paused while hidden/);
});

test('An alternative response arriving after hiding cannot restore its expired list or note',async()=>{
 const pending=deferred(),f=tripFixture({fetchResponse:()=>pending.promise});f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();
 assert.equal(f.requests.length,1);f.document.hidden=true;f.dispatch('visibilitychange');
 pending.resolve({ok:true,json:async()=>({serverTime:Date.now(),alternatives:[{id:'22222222-2222-4222-8222-222222222222',name:'Late branch',source:'camera',lastSeenAt:Date.now(),distanceKm:null}]})});await settle();
 assert.equal(f.element('trip-alternatives').children.length,0);assert.match(f.element('trip-alternative-note').textContent,/Return to this page/);
});

test('Page hide suspends late closure events even before document.hidden changes; pageshow requests a fresh reading',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',{...f.data,status:'OPEN'});f.element('trip-watch').onclick();await settle();
 f.dispatch('pagehide');f.dispatch('storewitness-status',f.data);assert.equal(f.plays(),0);assert.equal(f.element('trip-alert').hidden,true);
 f.dispatch('pageshow');assert.equal(f.refreshes(),1);assert.equal(f.plays(),0);f.dispatch('storewitness-status',f.data);assert.equal(f.plays(),1);
});

test('Changing destination cancels the previous watch and clearly asks for a new watch',async()=>{
 const f=tripFixture();f.dispatch('storewitness-status',f.data);f.element('trip-watch').onclick();await settle();
 f.dispatch('storewitness-status',{...f.data,id:'22222222-2222-4222-8222-222222222222',name:'New destination'});await settle();
 assert.equal(f.element('trip-watch').textContent,'Watch this trip');assert.equal(f.element('trip-alert').hidden,true);assert.equal(f.plays(),1);
 assert.match(f.element('trip-note').textContent,/Destination changed.*new trip watch/);assert.doesNotMatch(f.element('trip-alternative-note').textContent,/OPEN now|No linked location currently/);
});

function cameraStream(name){
 const track={name,stops:0,readyState:'live',stop(){this.stops++;this.readyState='ended';}};
 return {name,track,getTracks:()=>[track],getVideoTracks:()=>[track]};
}
function cameraFixture({streams=[cameraStream('first')],play=async()=>{},attach=async()=>{}}={}){
 const elements=new Map(),attachments=[];let requestNumber=0;
 const element=id=>{if(!elements.has(id))elements.set(id,{id,value:'',checked:false,disabled:false,hidden:false,textContent:'',style:{setProperty(){}},classList:{toggle(){}},append(){},querySelectorAll(){return[];},getContext(){return{};},play(){return play(this.srcObject);}});return elements.get(id);};
 const context=vm.createContext({URL,Date,Intl,JSON,Number,String,Array,Promise,Error,Set,Map,crypto,
  document:{getElementById:element,createElement:element,addEventListener(){}},location:{href:'https://storewitness.test/inspect'},window:{addEventListener(){}},canSavePreferences:()=>false,expectedHours:()=>null,
  setupCameraTools:()=>({constraints:()=>({}),attach:async stream=>{attachments.push(stream);await attach(stream);},options:()=>({}),report(){}}),
  requestCamera:async()=>streams[requestNumber++],sessionGuard,navigator:{mediaDevices:{}},setTimeout,clearTimeout,setInterval,clearInterval});
 vm.runInContext(inspectSource+'\nglobalThis.__cameraState=()=>({stream,source:document.getElementById("video").srcObject});',context,{filename:'web/inspect.mjs'});
 return {element,attachments,streams,state:()=>context.__cameraState(),open:()=>element('camera').onclick(),stop:()=>element('stop').onclick()};
}

for(const stage of ['play','attach'])test('Camera '+stage+' failure immediately stops the acquired tracks and clears the video source',async()=>{
 const fail=async stream=>{if(stream)throw Error('Simulated '+stage+' failure');};
 const f=cameraFixture({[stage]:fail});await f.open();
 assert.equal(f.streams[0].track.stops,1);assert.equal(f.state().stream,null);assert.equal(f.state().source,null);assert.equal(f.element('video').hidden,true);
 assert.match(f.element('scan-status').textContent,new RegExp(stage+' failure'));f.stop();assert.equal(f.streams[0].track.stops,1);
});

for(const stage of ['play','attach'])test('A late camera '+stage+' failure cannot detach or stop a newer camera session',async()=>{
 const old=deferred(),first=cameraStream('first'),second=cameraStream('second');
 const f=cameraFixture({streams:[first,second],[stage]:stream=>stream===first?old.promise:Promise.resolve()});
 const opening=f.open();await settle();await f.open();
 assert.equal(f.state().stream,second);assert.equal(f.state().source,second);assert.equal(second.track.stops,0);
 old.reject(Error('Old camera '+stage+' failed'));await opening;
 assert.equal(f.state().stream,second);assert.equal(f.state().source,second);assert.equal(second.track.stops,0);
 assert.match(f.element('scan-status').textContent,/Webcam ready/);assert.equal(f.attachments.at(-1),second);
 f.stop();assert.equal(second.track.stops,1);assert.equal(f.state().source,null);
});

test('A cancelled camera attachment cannot install a stale disconnect handler over the next session',async()=>{
 const old=deferred(),first=cameraStream('first'),second=cameraStream('second');
 const f=cameraFixture({streams:[first,second],attach:stream=>stream===first?old.promise:Promise.resolve()});
 const opening=f.open();await settle();await f.open();old.resolve();await opening;
 assert.equal(first.track.onended,null);assert.equal(f.state().stream,second);assert.equal(second.track.stops,0);
 second.track.onended();assert.equal(second.track.stops,1);assert.equal(f.state().stream,null);assert.match(f.element('scan-status').textContent,/Camera disconnected/);
});

test('Successful camera setup keeps its stream until Stop releases it',async()=>{
 const f=cameraFixture();await f.open();assert.equal(f.state().stream,f.streams[0]);assert.equal(f.streams[0].track.stops,0);
 f.stop();assert.equal(f.streams[0].track.stops,1);assert.equal(f.state().stream,null);assert.equal(f.state().source,null);
});
