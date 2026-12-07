import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {api} from '../src/server.mjs';
import {localDB} from '../src/local-db.mjs';
import {requestCamera as realRequestCamera} from '../src/camera-access.mjs';

// Execute the actual entry point. The harness replaces browser I/O, not handlers.
const source=(await readFile(new URL('../web/app.mjs',import.meta.url),'utf8')).replace(/^import[^\n]*\n/gm,'');
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const board=id=>({id,name:'Store '+id,mode:'camera',status:'OPEN',reason:'Current observation',source:'camera',serverTime:1000,revision:1,count:3,history:[]});
const response=data=>({ok:true,json:async()=>data});
const settle=async()=>{for(let n=0;n<15;n++)await Promise.resolve();};

function fixture(route=()=>undefined,options={}){
 const listeners=new Map(),elements=new Map(),intervals=new Map(),timeouts=new Map(),requests=[],events=[],downloads=[];let timerNumber=0;
 class BrowserURL extends URL{}
 BrowserURL.createObjectURL=blob=>{const url='blob:private-fixture-'+downloads.length;downloads.push({url,blob,clicked:false});return url;};BrowserURL.revokeObjectURL=()=>{};
 const add=(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);};
 const dispatch=(name)=>{for(const fn of listeners.get(name)??[])fn();};
 function element(id){
  if(!elements.has(id))elements.set(id,{id,value:'',textContent:'',hidden:false,disabled:false,checked:false,files:[],type:'text',style:{setProperty(){}},dataset:{},classList:{toggle(){},add(){},remove(){}},
   setAttribute(){},removeAttribute(){},replaceChildren(){},append(){},focus(){},select(){},setSelectionRange(){},click(){if(options.downloadFailure)throw Error('Backup download unavailable');const entry=downloads.find(item=>item.url===this.href);if(entry)entry.clicked=true;},querySelector(){return element(id+':child');},querySelectorAll(){return [];},play:async()=>{},
   getContext:()=>({drawImage(){},getImageData:()=>({width:120,height:80,data:new Uint8ClampedArray(120*80*4)})})});
  return elements.get(id);
 }
 element('scan-mode').value='text';element('store-mode').value='camera';element('store-name').value='Demo';element('override-duration').value='15';
 Object.assign(element('camera-video'),{videoWidth:1920,videoHeight:1080,readyState:4});
 const track={stop(){this.stopped=true;},getSettings:()=>({deviceId:'camera',width:1920,height:1080})},stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
 const scanner=deferred(),location={href:'https://storewitness.test/',origin:'https://storewitness.test'};
 const window={addEventListener:add,dispatchEvent:event=>{events.push(event.type);dispatch(event.type);},scrollTo(){}};
 const context=vm.createContext({
  URL:BrowserURL,Date,Intl,JSON,Math,Number,String,Array,Map,Promise,Uint8ClampedArray,Blob,
  document:{hidden:false,getElementById:element,querySelector:element,querySelectorAll:()=>[],addEventListener:add,createElement:element,body:{append(){}}},window,location,
  history:{replaceState(_a,_b,url){location.href=String(url);},pushState(_a,_b,url){location.href=String(url);}},
  Event:class{constructor(type){this.type=type;}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},
  requestAnimationFrame:fn=>fn(),
  setInterval:(fn,ms)=>{const id=++timerNumber;intervals.set(id,{fn,ms});return id;},clearInterval:id=>intervals.delete(id),
  setTimeout:(fn,ms)=>{const id=++timerNumber;timeouts.set(id,{fn,ms});return id;},clearTimeout:id=>timeouts.delete(id),
  AbortSignal:{timeout:()=>({})},crypto,
  navigator:{mediaDevices:{enumerateDevices:async()=>[{kind:'videoinput',deviceId:'camera',label:'Test camera'}]}},
  setupCameraTools:()=>({attach:async()=>{},constraints:()=>({video:true}),options:()=>({}),report(){}}),setupSnapshots(){},
  absoluteTime:at=>String(at),storeTime:at=>String(at),frameSize:(width,height)=>({width,height}),requestCamera:options.camera?(_media,constraints,guard)=>realRequestCamera({getUserMedia:()=>options.camera.promise.then(()=>stream)},constraints,guard):async()=>stream,
  loadSignReader:()=>scanner.promise,readSign:async()=>({status:'OPEN',confidence:.9,reason:'Readable OPEN sign'}),detectMarker:()=>({status:'OPEN',confidence:1,reason:'Marker'}),
  fetch:async(path,options)=>{const request={path,options};requests.push(request);const custom=route(request);if(custom!==undefined)return await custom;const id=path.split('/')[3];return response({...board(id),...(path.endsWith('/override')?{override:{expiresAt:Date.now()+900000}}:{})});}
 });
 vm.runInContext(source+'\n;globalThis.__message=message;globalThis.__state=()=>({paired,publicId,stream,timer,refreshing,refreshFailures,nextRefresh,starting,readerLoading});',context,{filename:'web/app.mjs'});
 const connect=async(id,token='key-'+id)=>{element('store-id').value=id;element('pairing-token').value=token;await element('connect-store').onclick();await settle();};
 return {element,connect,requests,events,intervals,scanner,track,downloads,dispatch,hide:()=>{context.document.hidden=true;dispatch('visibilitychange');},state:()=>context.__state(),display:data=>context.display(data),message:(text,error)=>context.__message(text,error),refresh:()=>[...intervals.values()].find(timer=>timer.ms===5000).fn()};
}

test('A corrected store connection and a success message clear an earlier error',async()=>{
 const f=fixture();f.message('The previous key was rejected.',true);
 assert.equal(f.element('error-banner').hidden,false);
 await f.connect('A');assert.equal(f.element('error-banner').hidden,true);
 assert.equal(f.element('error-text').textContent,'');
 f.message('A later error.',true);f.message('Saved.');
 assert.equal(f.element('error-banner').hidden,true);assert.equal(f.element('toast').textContent,'Saved.');
});

test('Persistent errors can be dismissed explicitly',()=>{
 const f=fixture();f.message('Camera unavailable.',true);
 f.element('dismiss-error').onclick();assert.equal(f.element('error-banner').hidden,true);
 assert.equal(f.element('error-text').textContent,'');
});

test('Status announcements report meaningful changes without repeating every poll',async()=>{
 const f=fixture();await f.connect('A');const node=f.element('status-announcement');let writes=0,text=node.textContent;
 Object.defineProperty(node,'textContent',{get:()=>text,set:value=>{text=value;writes++;},configurable:true});
 f.display({...board('A'),serverTime:2000,revision:2});assert.equal(writes,0);
 f.display({...board('A'),status:'CLOSED',reason:'Readable CLOSED sign',serverTime:3000,revision:3});
 assert.equal(writes,1);assert.match(text,/Closed.*Readable CLOSED sign/);
 f.display({...board('A'),status:'CLOSED',reason:'Readable CLOSED sign',serverTime:4000,revision:4});assert.equal(writes,1);
});

test('Stop during OCR preparation cannot restart observation or send a camera reading',async()=>{
 const f=fixture();await f.connect('A');
 // Enable an existing camera in marker mode, then request text observation.
 f.element('scan-mode').value='marker';await f.element('enable-camera').onclick();
 f.element('scan-mode').value='text';const starting=f.element('start-observation').onclick();await settle();
 assert.equal(f.state().readerLoading,true);assert.ok(f.state().stream);
 f.element('stop-observation').onclick();f.scanner.resolve({});await starting;await settle();
 assert.equal(f.state().stream,null);assert.equal(f.state().timer,null);assert.equal(f.state().starting,false);
 assert.equal(f.track.stopped,true);assert.equal([...f.intervals.values()].some(timer=>timer.ms===10000),false);
 assert.equal(f.requests.some(request=>request.path.endsWith('/observe')),false);assert.equal(f.element('start-observation').textContent,'Start observing');
});

test('A late failed connection cannot clear a newer owner or replace their credentials',async()=>{
 const old=deferred(),f=fixture(({path})=>path==='/api/boards/A/pair'?old.promise:undefined);
 const first=f.connect('A','key-A');await settle();await f.connect('B','key-B');
 old.reject(Error('Old connection failed'));await first;
 assert.equal(f.state().paired.id,'B');assert.equal(f.state().paired.token,'key-B');assert.equal(f.element('rotate-token').disabled,false);
 await f.element('override-closed').onclick();
 const write=f.requests.find(request=>request.path.endsWith('/override'));assert.equal(write.path,'/api/boards/B/override');assert.equal(write.options.headers.authorization,'Bearer key-B');
 assert.notEqual(f.element('error-banner').textContent,'Old connection failed');
});

test('A late refresh error cannot mark the new store offline or delay its next refresh',async()=>{
 const old=deferred(),f=fixture(({path,options})=>path==='/api/boards/A'&&options.method==='GET'?old.promise:undefined);
 await f.connect('A');assert.equal(f.state().refreshing,true);await f.connect('B');
 old.reject(Error('Store A network failed'));await settle();
 assert.equal(f.state().publicId,'B');assert.equal(f.state().refreshFailures,0);assert.equal(f.state().nextRefresh,0);
 assert.equal(f.events.includes('storewitness-offline'),false);assert.notEqual(f.element('public-status').textContent,'Unavailable');
 await f.refresh();assert.ok(f.requests.some(request=>request.path==='/api/boards/B'&&request.options.method==='GET'));
 assert.equal(f.element('public-store-name').textContent,'Store B');assert.equal(f.element('public-status').textContent,'Open');
});

test('An interrupted unvalidated connection does not replace the existing owner key',async()=>{
 const incoming=deferred(),f=fixture(({path})=>path==='/api/boards/B/pair'?incoming.promise:undefined);
 await f.connect('A','key-A');const pending=f.connect('B','unvalidated-key-B');await settle();
 assert.equal(f.state().paired.id,'A');f.element('stop-observation').onclick();incoming.resolve(response(board('B')));await pending;
 assert.equal(f.state().paired.id,'A');assert.equal(f.state().paired.token,'key-A');
 const attempt=f.requests.find(request=>request.path==='/api/boards/B/pair');assert.equal(attempt.options.headers.authorization,'Bearer unvalidated-key-B');
});


test('A successful camera retry clears an old setup error',async()=>{
 const f=fixture();f.message('Camera could not open.',true);f.element('scan-mode').value='marker';
 await f.element('enable-camera').onclick();assert.equal(f.element('error-banner').hidden,true);
 assert.ok(f.state().stream);f.element('stop-observation').onclick();
});

function realServerFixture(intercept=()=>undefined){
 const db=localDB(),origin='https://storewitness.test';
 const call=(path,options={})=>api(new Request(origin+path,options),db);
 const make=async name=>(await(await call('/api/boards',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,mode:'camera'})})).json());
 const f=fixture(async request=>{const {signal,...options}=request.options;const result=await call(request.path,options);await intercept(request,result);return result;});
 return {f,db,call,make};
}

for(const conflictingAction of ['rotate-token','enable-camera','connect-store','create-store','create-replay','recover-store','stop-observation','hide'])test('Committed replacement access survives '+conflictingAction+' while its reply is delayed',async()=>{
 const committed=deferred(),release=deferred();let rotations=0;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/rotate')){rotations++;committed.resolve();await release.promise;}});
 try{
  const original=await make('Credential race fixture');await f.connect(original.id,original.token);
  const rotating=f.element('rotate-token').onclick();await committed.promise;
  for(const id of ['rotate-token','enable-camera','connect-store','create-store','recover-store','override-open','create-device-key'])assert.equal(f.element(id).disabled,true,id+' locked');
  if(conflictingAction==='hide')f.hide();else await f.element(conflictingAction).onclick();
  release.resolve();await rotating;await settle();
  assert.equal(rotations,1);assert.notEqual(f.state().paired.token,original.token);assert.ok(f.element('recovery-code').value);
  const valid=await call('/api/boards/'+original.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+f.state().paired.token},body:'{}'});
  assert.equal(valid.status,200);assert.equal(f.element('pairing-token').value,f.state().paired.token);assert.equal(f.element('pairing-token').type,'password');
  assert.equal(f.element('rotate-token').disabled,false);assert.match(f.element('recovery-result').textContent,/Old credentials are revoked/);
 }finally{release.resolve();db.close();}
});

test('A committed recovery retains its successor credentials across camera Stop and overlapping recovery',async()=>{
 const committed=deferred(),release=deferred();let recoveries=0;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/recover')){recoveries++;committed.resolve();await release.promise;}});
 try{
  const original=await make('Recovery fixture'),issued=await(await call('/api/boards/'+original.id+'/rotate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+original.token},body:'{}'})).json();
  f.element('store-id').value=original.id;f.element('recovery-code').value=issued.recoveryCode;
  const recovering=f.element('recover-store').onclick();await committed.promise;
  f.element('stop-observation').onclick();await f.element('recover-store').onclick();release.resolve();await recovering;await settle();
  assert.equal(recoveries,1);assert.ok(f.state().paired.token);assert.notEqual(f.state().paired.token,issued.token);assert.notEqual(f.element('recovery-code').value,issued.recoveryCode);
  assert.equal((await call('/api/boards/'+original.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+f.state().paired.token},body:'{}'})).status,200);
  assert.match(f.element('recovery-result').textContent,/Access restored/);
 }finally{release.resolve();db.close();}
});

test('An uncommitted replacement failure keeps the original owner and unlocks controls',async()=>{
 const {f,db,call,make}=realServerFixture();
 try{
  const original=await make('Rejected replacement');await f.connect(original.id,original.token);
  // Exercise server-side rejection after another owner has already replaced this key.
  await call('/api/boards/'+original.id+'/rotate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+original.token},body:'{}'});
  await f.element('rotate-token').onclick();assert.equal(f.state().paired.token,original.token);assert.equal(f.element('rotate-token').disabled,false);
  assert.match(f.element('error-text').textContent,/Invalid pairing token/);assert.match(f.element('recovery-result').textContent,/server rejected/);
 }finally{db.close();}
});

test('Archive and Restore labels follow the currently paired store and pending actions are single-flight',async()=>{
 const committed=deferred(),release=deferred();let archives=0,delay=false;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/archive')){archives++;if(delay){committed.resolve();await release.promise;}}});
 try{
  const a=await make('Archived A'),b=await make('Active B');await f.connect(a.id,a.token);assert.equal(f.element('archive-store').textContent,'Archive store');
  await f.element('archive-store').onclick();assert.equal(f.element('archive-store').textContent,'Restore store');
  await f.connect(b.id,b.token);assert.equal(f.element('archive-store').textContent,'Archive store');
  delay=true;const archiving=f.element('archive-store').onclick();await committed.promise;assert.equal(f.element('archive-store').disabled,true);
  await f.element('archive-store').onclick();release.resolve();await archiving;await settle();assert.equal(archives,2);
  assert.equal((await(await call('/api/boards/'+b.id)).json()).archived,true);assert.equal(f.element('archive-store').textContent,'Restore store');
  await f.connect(a.id,a.token);assert.equal(f.element('archive-store').textContent,'Restore store');
 }finally{release.resolve();db.close();}
});

for(const start of [false,true])test('Hiding a pending '+(start?'Start observing':'Enable camera')+' releases late camera tracks and never publishes',async()=>{
 const camera=deferred(),f=fixture(undefined,{camera});await f.connect('A');f.element('scan-mode').value='marker';
 const opening=f.element(start?'start-observation':'enable-camera').onclick();await settle();f.hide();camera.resolve();await opening;await settle();
 assert.equal(f.track.stopped,true);assert.equal(f.state().stream,null);assert.equal(f.state().timer,null);assert.equal(f.state().starting,false);
 assert.equal(f.element('camera-state').textContent,'CAMERA OFF');assert.equal(f.requests.some(request=>request.path.endsWith('/observe')),false);
});

test('Foreground refresh requests clear polling backoff',async()=>{
 let fail=true;const f=fixture(({path,options})=>options.method==='GET'&&fail?Promise.reject(Error('Network unavailable')):undefined);
 await f.connect('A');assert.ok(f.state().nextRefresh>0);fail=false;f.dispatch('storewitness-refresh');await settle();
 assert.equal(f.state().nextRefresh,0);assert.equal(f.element('public-status').textContent,'Open');
});

for(const offline of [false,true])test('A lost committed replacement reply preserves access '+(offline?'in the pre-request private backup':'through candidate verification'),async()=>{
 let hidePairReplies=false;const {f,db,call,make}=realServerFixture(async({path})=>{
  if(path.endsWith('/rotate')){assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].clicked,true);hidePairReplies=offline;throw Error('Network reply lost after commit');}
  if(path.endsWith('/pair')&&hidePairReplies)throw Error('Network offline');
 });
 try{
  const original=await make('Lost reply fixture');await f.connect(original.id,original.token);await f.element('rotate-token').onclick();
  const backup=JSON.parse(await f.downloads[0].blob.text());assert.equal(backup.storeId,original.id);assert.equal(backup.previousPrivateToken,original.token);
  const auth=token=>({method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:'{}'});
  assert.equal((await call('/api/boards/'+original.id+'/pair',auth(backup.privateToken))).status,200);
  assert.equal((await call('/api/boards/'+original.id+'/pair',auth(original.token))).status,401);
  if(offline){assert.match(f.element('recovery-result').textContent,/downloaded PRIVATE recovery file/);assert.equal(f.state().paired.token,original.token);}
  else{assert.equal(f.state().paired.token,backup.privateToken);assert.equal(f.element('recovery-code').value,backup.recoveryCode);assert.match(f.element('recovery-result').textContent,/access was verified/);}
 }finally{db.close();}
});

test('Failure to prepare the private backup prevents any replacement request',async()=>{
 const f=fixture(undefined,{downloadFailure:true});await f.connect('A');await f.element('rotate-token').onclick();
 assert.equal(f.requests.some(request=>request.path.endsWith('/rotate')),false);assert.equal(f.state().paired.token,'key-A');
 assert.match(f.element('recovery-result').textContent,/No access change was sent/);assert.equal(f.element('rotate-token').disabled,false);
});

test('A recovery backup for another Store ID never contains the paired store owner key',async()=>{
 const {f,db,call,make}=realServerFixture();
 try{
  const a=await make('Paired A'),b=await make('Recover B');await f.connect(a.id,a.token);
  const issued=await(await call('/api/boards/'+b.id+'/rotate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+b.token},body:'{}'})).json();
  f.element('store-id').value=b.id;f.element('recovery-code').value=issued.recoveryCode;await f.element('recover-store').onclick();
  const backup=JSON.parse(await f.downloads[0].blob.text());assert.equal(backup.storeId,b.id);assert.equal(backup.previousPrivateToken,null);assert.equal(backup.previousRecoveryCode,issued.recoveryCode);
  assert.equal((await f.downloads[0].blob.text()).includes(a.token),false);assert.equal(f.state().paired.id,b.id);
 }finally{db.close();}
});

test('Retry after an unconfirmed committed replacement verifies the same backup without another rotation',async()=>{
 let offline=false,rotations=0;const {f,db,call,make}=realServerFixture(async({path})=>{
  if(path.endsWith('/rotate')){rotations++;offline=true;throw Error('Reply lost after commit');}
  if(path.endsWith('/pair')&&offline)throw Error('Offline');
 });
 try{
  const original=await make('Retry committed fixture');await f.connect(original.id,original.token);await f.element('rotate-token').onclick();
  assert.equal(f.element('rotate-token').textContent,'Check saved replacement');assert.equal(f.element('rotate-token').disabled,false);assert.equal(f.element('connect-store').disabled,true);
  const backup=JSON.parse(await f.downloads[0].blob.text());offline=false;await f.element('rotate-token').onclick();
  assert.equal(rotations,1);assert.equal(f.downloads.length,1);assert.equal(f.state().paired.token,backup.privateToken);assert.equal(f.element('recovery-code').value,backup.recoveryCode);
  assert.match(f.element('recovery-result').textContent,/Saved replacement verified/);assert.equal(f.element('connect-store').disabled,false);
 }finally{db.close();}
});

test('Retry after a pre-commit network failure reuses the original proposal and private backup',async()=>{
 const db=localDB(),origin='https://storewitness.test';let offline=false,attempts=0;
 const call=(path,options={})=>api(new Request(origin+path,options),db);
 const f=fixture(async({path,options})=>{
  const {signal,...rest}=options;
  if(path.endsWith('/rotate')&&++attempts===1){offline=true;throw Error('Request did not reach server');}
  if(offline&&path.endsWith('/pair'))throw Error('Offline');
  return call(path,rest);
 });
 try{
  const original=await(await call('/api/boards',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Retry uncommitted',mode:'camera'})})).json();
  await f.connect(original.id,original.token);await f.element('rotate-token').onclick();const backup=JSON.parse(await f.downloads[0].blob.text());
  await f.element('download-recovery').onclick();assert.equal(f.downloads.length,2);assert.equal(await f.downloads[1].blob.text(),await f.downloads[0].blob.text());
  offline=false;await f.element('rotate-token').onclick();assert.equal(attempts,2);assert.equal(f.downloads.length,2);assert.equal(f.state().paired.token,backup.privateToken);
  assert.equal((await call('/api/boards/'+original.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+backup.privateToken},body:'{}'})).status,200);
 }finally{db.close();}
});

for(const repeat of ['create-device-key','revoke-device-key'])test('A pending connector key replacement blocks '+repeat+' and leaves a usable displayed key',async()=>{
 const committed=deferred(),release=deferred();let deviceWrites=0;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/device-key')||path.endsWith('/revoke-device')){deviceWrites++;committed.resolve();await release.promise;}});
 try{
  const original=await make('Single connector key');await f.connect(original.id,original.token);
  const creating=f.element('create-device-key').onclick();await committed.promise;
  for(const id of ['create-device-key','revoke-device-key','copy-device-key','rotate-token','archive-store','connect-store','override-open'])assert.equal(f.element(id).disabled,true,id+' locked');
  await f.element(repeat).onclick();f.element('stop-observation').onclick();release.resolve();await creating;
  assert.equal(deviceWrites,1);assert.ok(f.element('device-key').value);assert.equal(f.element('copy-device-key').disabled,false);
  assert.equal((await call('/api/boards/'+original.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+f.element('device-key').value},body:'{}'})).status,200);
 }finally{release.resolve();db.close();}
});

test('A pending connector revocation blocks key creation and clears the displayed revoked key',async()=>{
 const committed=deferred(),release=deferred();let delay=false,writes=0;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/device-key')||path.endsWith('/revoke-device')){writes++;if(delay){committed.resolve();await release.promise;}}});
 try{
  const original=await make('Connector revocation');await f.connect(original.id,original.token);await f.element('create-device-key').onclick();const key=f.element('device-key').value;
  delay=true;const revoking=f.element('revoke-device-key').onclick();await committed.promise;await f.element('create-device-key').onclick();release.resolve();await revoking;
  assert.equal(writes,2);assert.equal(f.element('device-key').value,'');assert.match(f.element('device-key-message').textContent,/revoked/);
  assert.equal((await call('/api/boards/'+original.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:'{}'})).status,401);
 }finally{release.resolve();db.close();}
});

for(const competing of ['override-open','override-break','clear-override'])test('A pending CLOSED override blocks '+competing+' until the first action finishes',async()=>{
 const committed=deferred(),release=deferred();let delay=true,writes=0;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(path.endsWith('/override')||path.endsWith('/clear')){writes++;if(delay){committed.resolve();await release.promise;}}});
 try{
  const original=await make('Ordered owner status');await f.connect(original.id,original.token);
  const closing=f.element('override-closed').onclick();await committed.promise;
  for(const id of ['override-open','override-closed','override-break','clear-override','rotate-token','archive-store','create-device-key','connect-store'])assert.equal(f.element(id).disabled,true,id+' locked');
  await f.element(competing).onclick();assert.equal(writes,1);release.resolve();await closing;
  assert.equal((await(await call('/api/boards/'+original.id)).json()).status,'CLOSED');assert.match(f.element('override-message').textContent,/applied for 15 minutes/);
  delay=false;await f.element('clear-override').onclick();assert.equal(writes,2);assert.equal((await(await call('/api/boards/'+original.id)).json()).override,undefined);
 }finally{release.resolve();db.close();}
});

test('A pending clear prevents an overlapping newer override and unlocks after completion',async()=>{
 const committed=deferred(),release=deferred();let clears=0;
 const {f,db,make}=realServerFixture(async({path})=>{if(path.endsWith('/clear')){clears++;committed.resolve();await release.promise;}});
 try{
  const original=await make('Clear ordering');await f.connect(original.id,original.token);await f.element('override-closed').onclick();
  const clearing=f.element('clear-override').onclick();await committed.promise;await f.element('override-open').onclick();release.resolve();await clearing;
  assert.equal(clears,1);assert.equal(f.requests.filter(({path})=>path.endsWith('/override')).length,1);assert.equal(f.element('override-open').disabled,false);
 }finally{release.resolve();db.close();}
});

for(const action of ['create-device-key','override-closed','archive-store'])test('A pending '+action+' preserves its owner context against switching and recovery',async()=>{
 const committed=deferred(),release=deferred();let waiting=false;
 const {f,db,call,make}=realServerFixture(async({path})=>{if(waiting&&(path.endsWith('/device-key')||path.endsWith('/override')||path.endsWith('/archive'))){committed.resolve();await release.promise;}});
 try{
  const a=await make('Pending owner A'),b=await make('Unrelated owner B');await f.connect(a.id,a.token);waiting=true;
  const pending=f.element(action).onclick();await committed.promise;
  f.element('store-id').value=b.id;f.element('pairing-token').value=b.token;await f.element('connect-store').onclick();await f.element('rotate-token').onclick();await f.element('recover-store').onclick();
  assert.equal(f.state().paired.id,a.id);assert.equal(f.downloads.length,0);assert.equal(f.requests.filter(({path})=>path==='/api/boards/'+b.id+'/pair').length,0);
  release.resolve();await pending;assert.equal(f.state().paired.id,a.id);assert.equal(f.state().paired.token,a.token);assert.equal(f.element('connect-store').disabled,false);
  assert.equal((await call('/api/boards/'+b.id+'/pair',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+b.token},body:'{}'})).status,200);
  if(action==='create-device-key')assert.ok(f.element('device-key').value);
 }finally{release.resolve();db.close();}
});

test('A failed owner action releases its lock so a later correction can succeed',async()=>{
 const f=fixture(({path})=>path.endsWith('/device-key')?Promise.reject(Error('Connection failed')):undefined);await f.connect('A');
 await f.element('create-device-key').onclick();assert.match(f.element('device-key-message').textContent,/Connection failed/);
 for(const id of ['create-device-key','revoke-device-key','rotate-token','archive-store','connect-store','override-open'])assert.equal(f.element(id).disabled,false,id+' restored');
 await f.element('override-open').onclick();assert.equal(f.requests.filter(({path})=>path.endsWith('/override')).length,1);
});

for(const action of ['create-device-key','override-closed'])test('An earlier connection reply cannot switch owner context during pending '+action,async()=>{
 const connecting=deferred(),releaseConnection=deferred(),committed=deferred(),releaseAction=deferred();let delayedId=null,waiting=false;
 const {f,db,make}=realServerFixture(async({path})=>{
  if(delayedId&&path==='/api/boards/'+delayedId+'/pair'){connecting.resolve();await releaseConnection.promise;}
  if(waiting&&(path.endsWith('/device-key')||path.endsWith('/override'))){committed.resolve();await releaseAction.promise;}
 });
 try{
  const a=await make('Stable owner A'),b=await make('Earlier connection B');await f.connect(a.id,a.token);delayedId=b.id;
  const olderConnection=f.connect(b.id,b.token);await connecting.promise;waiting=true;const mutation=f.element(action).onclick();await committed.promise;
  releaseConnection.resolve();await olderConnection;assert.equal(f.state().paired.id,a.id);
  releaseAction.resolve();await mutation;assert.equal(f.state().paired.id,a.id);assert.equal(f.state().paired.token,a.token);
  if(action==='create-device-key')assert.ok(f.element('device-key').value);else assert.equal(f.element('public-status').textContent,'Closed');
 }finally{releaseConnection.resolve();releaseAction.resolve();db.close();}
});
