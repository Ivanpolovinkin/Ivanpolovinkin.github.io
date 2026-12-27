import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import worker from '../dist/server/index.js';
import {database} from '../scripts/sqlite-adapter.mjs';
const T=()=>randomBytes(32).toString('hex');
function fixture(db=database()){
 async function call(token,body,path=body?'/api/action':'/api/state',headers={}){
  const res=await worker.fetch(new Request('https://bunker.test'+path,{method:body?'POST':'GET',headers:{'X-Bunker-Token':token,...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),{DB:db});
  return {status:res.status,data:await res.json(),headers:res.headers};
 }
 return {call,db};
}
test('8 simultaneous players, capacity, single host, stable identity, invalid/duplicate names',async()=>{
 const {call,db}=fixture();const tokens=Array.from({length:9},T);
 const r=await Promise.all(tokens.slice(0,8).map((token,i)=>call(token,{action:'join',name:'Игрок '+i})));
 assert.ok(r.every(x=>x.status===200),JSON.stringify(r.map(x=>x.status)));
 const a=(await call(tokens[0])).data;assert.equal(a.players.length,8);assert.ok(a.host);assert.equal(a.players.filter(p=>p.id===a.host).length,1);
 assert.equal((await call(tokens[8],{action:'join',name:'Девятый'})).status,409);
 assert.equal((await call(tokens[0],{action:'join',name:'Другое'})).data.me.id,a.me.id);
 assert.equal((await call(tokens[0])).data.me.name,a.me.name);
 assert.equal((await call('bad')).status,401);db.close();
});
test('private cards, no duplicates, card reveal, rounds, voting, reset, host permissions',async()=>{
 const {call,db}=fixture();const tokens=Array.from({length:4},T);
 for(let i=0;i<4;i++)assert.equal((await call(tokens[i],{action:'join',name:'P'+i})).status,200);
 assert.equal((await call(tokens[1],{action:'start',seats:2})).status,403);
 assert.equal((await call(tokens[0],{action:'start',seats:4})).status,400);
 assert.equal((await call(tokens[0],{action:'start',seats:2})).status,200);
 const views=await Promise.all(tokens.map(t=>call(t)));
 assert.equal(views[0].data.phase,'reveal');
 assert.equal(views[0].data.me.cards.length,7);
 const types=views[0].data.me.cards.map(c=>c.type);
 for(const type of types)assert.equal(new Set(views.map(v=>v.data.me.cards.find(c=>c.type===type).text)).size,4);
 for(const v of views){assert.equal(v.data.players.every(p=>p.opened.length===0),true);assert.ok(!JSON.stringify(v.data).includes('key'));assert.ok(!JSON.stringify(v.data).includes('token'));}
 const hidden=views[1].data.me.cards[0].text;assert.ok(!JSON.stringify(views[0].data).includes(hidden));
 assert.equal((await call(tokens[0],{action:'voteStart'})).status,409);
 assert.equal((await call(tokens[0],{action:'reveal',type:'profession'})).status,200);
 assert.equal((await call(tokens[0],{action:'reveal',type:'health'})).status,409);
 for(let i=1;i<4;i++)assert.equal((await call(tokens[i],{action:'reveal',type:'profession'})).status,200);
 const after=(await call(tokens[0])).data;assert.equal(after.players.every(p=>p.opened.length===1),true);assert.ok(JSON.stringify(after).includes(hidden));
 assert.equal((await call(tokens[0],{action:'voteStart'})).status,200);
 const ids=after.players.map(p=>p.id);
 assert.equal((await call(tokens[0],{action:'vote',target:ids[0]})).status,400);
 assert.equal((await call(tokens[0],{action:'vote',target:ids[1]})).status,200);
 assert.equal((await call(tokens[0],{action:'vote',target:ids[2]})).status,409);
 assert.equal((await call(tokens[1],{action:'vote',target:ids[0]})).status,200);
 assert.equal((await call(tokens[2],{action:'vote',target:ids[1]})).status,200);
 assert.equal((await call(tokens[3],{action:'vote',target:ids[1]})).status,200);
 assert.equal((await call(tokens[0],{action:'resolve'})).data.round,2);
 assert.equal((await call(tokens[1])).data.me.out,true);
 assert.equal((await call(tokens[1],{action:'reveal',type:'health'})).status,409);
 for(const i of [0,2,3])assert.equal((await call(tokens[i],{action:'reveal',type:'health'})).status,200);
 assert.equal((await call(tokens[0],{action:'voteStart'})).status,200);
 for(const i of [0,2,3])assert.equal((await call(tokens[i],{action:'vote',target:i===2?ids[0]:ids[2]})).status,200);
 const finish=(await call(tokens[0],{action:'resolve'})).data;
 assert.equal(finish.phase,'finished');assert.equal(finish.activeCount,2);
 assert.equal((await call(tokens[0],{action:'reset'})).data.phase,'lobby');
 assert.equal((await call(tokens[0])).data.me.cards.length,0);
 db.close();
});
test('tie vote, host break, disconnected player removal, repeated join and leave',async()=>{
 const {call,db}=fixture();const t=[T(),T(),T()];
 for(let i=0;i<3;i++)await call(t[i],{action:'join',name:'T'+i});
 assert.equal((await call(T(),{action:'join',name:'T0'})).status,409);
 await call(t[0],{action:'start',seats:1});
 const ids=(await call(t[0])).data.players.map(p=>p.id);
 for(let i=0;i<3;i++)await call(t[i],{action:'reveal',type:'fact'});
 await call(t[0],{action:'voteStart'});
 for(let i=0;i<3;i++)await call(t[i],{action:'vote',target:ids[(i+1)%3]});
 const tie=(await call(t[0],{action:'resolve'})).data;assert.equal(tie.phase,'tie');assert.equal(tie.candidates.length,3);
 assert.equal((await call(t[1],{action:'tieBreak',target:ids[0]})).status,403);
 assert.equal((await call(t[0],{action:'tieBreak',target:ids[1]})).data.round,2);
 assert.equal((await call(t[0],{action:'kick',target:ids[2]})).data.phase,'finished');
 assert.equal((await call(t[0],{action:'reset'})).data.phase,'lobby');
 assert.equal((await call(t[0],{action:'leave'})).data.host,ids[1]);db.close();
});
test('persistent database, CORS, untrusted origin blocked, HTTP assets',async()=>{
 const {call,db}=fixture();const t=T();
 const joined=await call(t,{action:'join',name:'Повторный вход'});
 assert.equal((await call(t,undefined,'/api/state',{'Origin':'https://ivanpolovinkin.github.io'})).headers.get('Access-Control-Allow-Origin'),'https://ivanpolovinkin.github.io');
 assert.equal((await call(t,undefined,'/api/state',{'Origin':'https://invalid.example'})).status,403);
 assert.equal((await call(t)).data.me.id,joined.data.me.id);
 const op=await worker.fetch(new Request('https://bunker.test/api/action',{method:'OPTIONS',headers:{Origin:'https://ivanpolovinkin.github.io'}}),{DB:db});assert.equal(op.status,204);assert.match(op.headers.get('Access-Control-Allow-Headers'),/X-Bunker-Token/);
 for(const path of ['/','/style.css','/app.js']){const res=await worker.fetch(new Request('https://bunker.test'+path),{DB:db});assert.equal(res.status,200);assert.ok((await res.text()).length>100);}
 await call(t,{action:'leave'});assert.equal((await call(t)).data.players.length,0);db.close();
});
