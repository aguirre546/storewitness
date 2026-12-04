import {test} from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../src/server.mjs';
import {localDB} from '../src/local-db.mjs';
import {initialState} from '../src/state.mjs';

const req=(path,body,token,ip='198.51.100.20')=>new Request('https://repair.test'+path,{
 method:body===undefined?'GET':'POST',
 headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{}),'cf-connecting-ip':ip},
 ...(body===undefined?{}:{body:JSON.stringify(body)})
});
const create=async(db,now=100000)=>(await api(req('/api/boards',{name:'Server repair fixture',mode:'camera'}),db,now)).json();
const count=async(db,table)=>(await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
async function fillRateBuckets(db,amount=5000,expiresAt=9999999){
 for(let i=0;i<amount;i++)await db.prepare('INSERT INTO rate_limits(bucket,hits) VALUES(?,1)').bind(expiresAt+':fixture-'+i).run();
}

test('POST to read-only routes cannot clear an override or settle stored history',async()=>{
 const db=localDB();try{
  const b=await create(db),path='/api/boards/'+b.id;
  assert.equal((await api(req(path+'/override',{status:'CLOSED',kind:'break',durationMinutes:5},b.token),db,101000)).status,200);
  const before=await db.prepare('SELECT * FROM boards WHERE id=?').bind(b.id).first();
  // Even after this break has expired, rejecting the unsupported method is read-only.
  for(const suffix of ['/alternatives','','/evidence/outside','/evidence/inside']){
   const response=await api(req(path+suffix,{},b.token),db,500000);
   assert.equal(response.status,405,suffix||'base route');
   const after=await db.prepare('SELECT * FROM boards WHERE id=?').bind(b.id).first();
   assert.equal(after.state,before.state);
   assert.equal(after.revision,before.revision);
  }
  assert.equal((await api(req(path+'/alternatives'),db,102000)).status,200);
  assert.equal((await(await api(req(path),db,102000)).json()).override.kind,'break');
  assert.equal((await api(req(path+'/clear',{},b.token),db,103000)).status,200);
  assert.equal((await(await api(req(path),db,103000)).json()).override,undefined);
 }finally{db.close();}
});

test('Invalid and valid authentication insertions retain at most 5000 active buckets',async()=>{
 const db=localDB();try{
  const b=await create(db),path='/api/boards/'+b.id;
  await db.prepare('DELETE FROM rate_limits').run();
  await fillRateBuckets(db);
  assert.equal((await api(req(path+'/pair',{},'invalid-fixture'),db,180000)).status,401);
  assert.equal(await count(db,'rate_limits'),5000);
  const responses=await Promise.all(Array.from({length:12},(_,i)=>api(req(path+'/pair',{},b.token,'203.0.113.'+(i+1)),db,180000)));
  assert.ok(responses.every(response=>response.status===200));
  assert.equal(await count(db,'rate_limits'),5000);
 }finally{db.close();}
});

test('Board creation uses the same rate-bucket retention bound',async()=>{
 const db=localDB();try{
  await fillRateBuckets(db);
  assert.equal((await api(req('/api/boards',{name:'New shop',mode:'camera'}),db,180000)).status,201);
  assert.equal(await count(db,'rate_limits'),5000);
 }finally{db.close();}
});

test('Every rate insertion removes expired and legacy buckets while preserving active buckets',async()=>{
 for(const action of ['create','pair']){
  const db=localDB();try{
   const b=await create(db);
   await db.prepare('DELETE FROM rate_limits').run();
   for(const bucket of ['legacy-opaque-hash','180000:expired-fixture','9999999:active-fixture'])await db.prepare('INSERT INTO rate_limits(bucket,hits) VALUES(?,1)').bind(bucket).run();
   const request=action==='create'?req('/api/boards',{name:'New fixture',mode:'camera'}):req('/api/boards/'+b.id+'/pair',{},'invalid-fixture');
   assert.equal((await api(request,db,180000)).status,action==='create'?201:401);
   assert.equal(await db.prepare('SELECT bucket FROM rate_limits WHERE bucket=?').bind('legacy-opaque-hash').first(),null);
   assert.equal(await db.prepare('SELECT bucket FROM rate_limits WHERE bucket=?').bind('180000:expired-fixture').first(),null);
   assert.ok(await db.prepare('SELECT bucket FROM rate_limits WHERE bucket=?').bind('9999999:active-fixture').first());
   assert.equal(await count(db,'rate_limits'),2);
  }finally{db.close();}
 }
});

test('Rate limits keep their quotas and expire at the exact minute/hour boundary',async()=>{
 const db=localDB();try{
  const b=await create(db),path='/api/boards/'+b.id+'/pair';
  for(let i=0;i<60;i++)assert.equal((await api(req(path,{},b.token),db,180000)).status,200);
  assert.equal((await api(req(path,{},b.token),db,239999)).status,429);
  await db.prepare('INSERT INTO rate_limits(bucket,hits) VALUES(?,1)').bind('240000:expired-auth-fixture').run();
  assert.equal((await api(req(path,{},b.token),db,240000)).status,200);
  assert.equal(await db.prepare('SELECT bucket FROM rate_limits WHERE bucket=?').bind('240000:expired-auth-fixture').first(),null);
  for(let i=1;i<10;i++)assert.equal((await api(req('/api/boards',{name:'Quota fixture',mode:'camera'}),db,100000)).status,201);
  assert.equal((await api(req('/api/boards',{name:'Quota fixture',mode:'camera'}),db,3599999)).status,429);
  assert.equal((await api(req('/api/boards',{name:'Quota fixture',mode:'camera'}),db,3600000)).status,201);
 }finally{db.close();}
});

test('Concurrent board creation can reserve only the final place below 1000',async()=>{
 const db=localDB();try{
  for(let i=0;i<999;i++)await db.prepare('INSERT INTO boards(id,name,mode,token_hash,state,created_at) VALUES(?,?,?,?,?,?)')
   .bind(crypto.randomUUID(),'Capacity fixture','camera','fixture-hash',JSON.stringify(initialState(100000)),100000).run();
  const responses=await Promise.all(Array.from({length:12},(_,i)=>api(req('/api/boards',{name:'Concurrent fixture',mode:'camera'},undefined,'198.51.100.'+(i+1)),db,200000)));
  assert.equal(await count(db,'boards'),1000);
  assert.equal(responses.filter(response=>response.status===201).length,1);
  assert.equal(responses.filter(response=>response.status===429).length,11);
  assert.equal((await api(req('/api/boards',{name:'Capacity remains full',mode:'camera'},undefined,'203.0.113.100'),db,300000)).status,429);
  assert.equal(await count(db,'boards'),1000);
 }finally{db.close();}
});
