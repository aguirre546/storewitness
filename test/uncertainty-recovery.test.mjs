import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,observe,publicStatus} from '../src/state.mjs';
import {api} from '../src/server.mjs';
import {localDB} from '../src/local-db.mjs';
import {tripAlert} from '../src/trip.mjs';
import {visibleSnapshots} from '../src/snapshots.mjs';

const start=Date.parse('2026-12-07T08:00:00Z');
const sample=(state,seconds,status,confidence=status==='UNCERTAIN'?0:.98)=>observe(state,{status,confidence,source:'camera',observedAt:start+seconds*1000},start+seconds*1000);
function confirmed(label){let s=initialState(start);for(const at of [0,10,20])s=sample(s,at,label);return s;}

for(const label of ['OPEN','CLOSED'])test('Returning '+label+' after uncertainty requires three new checks and records recovery',()=>{
 let s=confirmed(label);
 for(const seconds of [30,40,50,60,70,80])s=sample(s,seconds,'UNCERTAIN');
 assert.equal(publicStatus(s,start+80000).status,'UNCERTAIN');
 assert.deepEqual(s.history.map(x=>x.status),[label,'UNCERTAIN']);
 for(const [index,seconds]of [90,100,110].entries()){
  s=sample(s,seconds,label);const data={id:'test',name:'Fixture',mode:'camera',...publicStatus(s,start+seconds*1000)};
  assert.equal(s.count,index+1);
  assert.equal(data.status,index===2?label:'UNCERTAIN');
  assert.equal(!!tripAlert(data,start+seconds*1000),label==='CLOSED'&&index===2);
 }
 assert.equal(s.lastConfirmedAt,start+110000);
 assert.deepEqual(s.history.map(x=>x.status),[label,'UNCERTAIN',label]);
 assert.equal(s.history.at(-1).at,start+110000);
});

test('Low-confidence interruptions and repeated failed recovery checks restart confirmation',()=>{
 let s=sample(confirmed('OPEN'),30,'OPEN',.84);
 s=sample(s,40,'OPEN');assert.equal(publicStatus(s,start+40000).status,'UNCERTAIN');
 s=sample(s,50,'OPEN',.5);s=sample(s,60,'OPEN');s=sample(s,70,'OPEN');
 assert.equal(publicStatus(s,start+70000).status,'UNCERTAIN');assert.equal(s.count,2);
 s=sample(s,80,'OPEN');assert.equal(publicStatus(s,start+80000).status,'OPEN');assert.equal(s.lastConfirmedAt,start+80000);
});

test('A direct fresh opposite-label transition still retains the last confirmed status until three checks',()=>{
 let s=confirmed('OPEN');
 for(const [i,seconds]of [30,40,50].entries()){s=sample(s,seconds,'CLOSED');assert.equal(publicStatus(s,start+seconds*1000).status,i===2?'CLOSED':'OPEN');}
 assert.deepEqual(s.history.map(x=>x.status),['OPEN','CLOSED']);
});

test('A recovered closure has a new confirmation identity and cannot revive an earlier snapshot',()=>{
 let s=confirmed('CLOSED');
 s={...s,snapshots:{outside:{closureKey:String(s.lastConfirmedAt),expiresAt:start+900000,capturedAt:start+20000,source:'camera-frame',sharedAt:start+21000,caption:'Previous closure'}}};
 assert.equal(visibleSnapshots(s,publicStatus(s,start+21000),start+21000).length,1);
 s=sample(s,30,'UNCERTAIN');
 for(const seconds of [40,50,60])s=sample(s,seconds,'CLOSED');
 assert.equal(publicStatus(s,start+60000).status,'CLOSED');
 assert.deepEqual(visibleSnapshots(s,publicStatus(s,start+60000),start+60000),[]);
});

test('Actual API retains uncertain recovery history and publishes only the third fresh camera check',async()=>{
 const db=localDB();
 const request=(path,body,token)=>new Request('https://uncertainty.test'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  const b=await(await api(request('/api/boards',{name:'Uncertainty recovery fixture',mode:'camera'}),db,start)).json(),p='/api/boards/'+b.id;
  for(const [seconds,status]of [[0,'CLOSED'],[10,'CLOSED'],[20,'CLOSED'],[30,'UNCERTAIN'],[40,'UNCERTAIN'],[50,'CLOSED'],[60,'CLOSED'],[70,'CLOSED']]){
   const at=start+seconds*1000;
   const response=await api(request(p+'/observe',{status,source:'camera',confidence:status==='UNCERTAIN'?0:.98,capturedAt:at,observationId:crypto.randomUUID()},b.token),db,at);
   assert.equal(response.status,200);
   const data=await response.json();if(seconds>=30)assert.equal(data.status,seconds===70?'CLOSED':'UNCERTAIN');
  }
  const data=await(await api(request(p),db,start+71000)).json();
  assert.deepEqual(data.history.map(x=>x.status),['CLOSED','UNCERTAIN','CLOSED']);
  const stored=JSON.parse((await db.prepare('SELECT state FROM boards WHERE id=?').bind(b.id).first()).state);
  assert.equal(stored.lastConfirmedAt,start+70000);
 }finally{db.close();}
});
