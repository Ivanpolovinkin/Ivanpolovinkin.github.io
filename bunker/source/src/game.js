// Server-side rules. Player secrets and unrevealed cards never enter public state.
const TYPES = ['profession','biology','health','hobby','baggage','fact','skill'];
const ALL_DECKS = [...TYPES,'catastrophe','shelter','special'];
const MAX = 8, MIN = 3, TTL = 48*60*60*1000;
const CORS_ORIGIN = 'https://ivanpolovinkin.github.io';
function fail(status, message){throw Object.assign(new Error(message),{status});}
function empty(){return {phase:'lobby',players:[],host:null,round:0,seats:0,votes:{},tie:[],log:[],events:[],catastrophe:null,shelter:null,updatedAt:Date.now()};}
function active(s){return s.players.filter(p=>!p.out);}
function player(s,h){return s.players.find(p=>p.key===h);}
function host(s,p){if(!p || s.host!==p.id)fail(403,'Только ведущий может выполнить это действие.');}
function event(s,text){s.log.push(text);s.log=s.log.slice(-12);}
async function hash(token){const v=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));return Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,'0')).join('');}
function token(req){const t=req.headers.get('X-Bunker-Token')||'';if(!/^[a-f0-9]{64}$/.test(t))fail(401,'Не удалось восстановить сессию. Обновите страницу.');return t;}
function publicView(s,h){
 const me=player(s,h);
 const candidates=s.phase==='tie'?s.tie:active(s).map(p=>p.id);
 return {phase:s.phase,host:s.host,round:s.round,seats:s.seats,catastrophe:s.catastrophe,shelter:s.shelter,log:s.log,events:s.events||[],
   players:s.players.map(p=>({id:p.id,name:p.name,out:p.out,opened:p.cards.filter(c=>c.open).map(c=>({type:c.type,text:c.text,round:c.round})),special:p.special?.used?{title:p.special.title,description:p.special.description,used:true}:null,revealedThisRound:p.revealedRound===s.round||p.cards.every(c=>c.open),voted:Object.hasOwn(s.votes,p.id)})),
   me:me?{id:me.id,name:me.name,out:me.out,cards:me.cards,special:me.special||null,canUseSpecial:canUseSpecial(s,me),canReveal:s.phase==='reveal'&&!me.out&&me.revealedRound!==s.round&&me.cards.some(c=>!c.open),hasVoted:Object.hasOwn(s.votes,me.id),vote:s.votes[me.id]||null}:null,
   candidates, ready:active(s).every(p=>p.revealedRound===s.round||p.cards.every(c=>c.open)), voteCount:Object.keys(s.votes).length,activeCount:active(s).length};
}
function randomIndex(n){return Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*n);}
function shuffle(arr){const a=[...arr];for(let i=a.length-1;i>0;i--){const j=randomIndex(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
async function getDecks(db){
 const rows=await db.batch(ALL_DECKS.map(k=>db.prepare('SELECT text FROM cards_'+k+' ORDER BY id')));
 const result={};for(let i=0;i<ALL_DECKS.length;i++){
   const k=ALL_DECKS[i];let values=rows[i].results.map(r=>r.text);
   if(!values.length){
     await db.batch(DECKS[k].map((v,j)=>db.prepare('INSERT OR IGNORE INTO cards_'+k+' (id,text) VALUES (?,?)').bind(j+1,k==='special'?JSON.stringify(v):v)));
     values=(await db.prepare('SELECT text FROM cards_'+k+' ORDER BY id').all()).results.map(r=>r.text);
   }
   if(values.length<(TYPES.includes(k)||k==='special'?MAX:1))fail(500,'Недостаточно карт в колоде '+k);
   result[k]=shuffle(values);
 }return result;
}
async function drawEvent(db,s){
 let rows=(await db.prepare('SELECT text FROM cards_event ORDER BY id').all()).results;
 if(!rows.length){
   await db.batch(DECKS.event.map((v,j)=>db.prepare('INSERT OR IGNORE INTO cards_event (id,text) VALUES (?,?)').bind(j+1,JSON.stringify(v))));
   rows=(await db.prepare('SELECT text FROM cards_event ORDER BY id').all()).results;
 }
 const cards=rows.map(r=>JSON.parse(r.text));
 const history=s.events??=[];
 if(!cards.length)fail(500,'Колода событий пуста.');
 // Draw without replacement for the first pass; avoid immediate repetition after exhaustion.
 let choices=cards.filter(c=>!history.some(h=>h.title===c.title));
 if(!choices.length)choices=cards.filter(c=>c.title!==history.at(-1)?.title);
 if(!choices.length)choices=cards;
 const c=choices[randomIndex(choices.length)];
 history.push({...c,round:s.round});event(s,'Событие: '+c.title+'.');
}
async function read(db){
 const row=await db.prepare("SELECT version,data FROM game_rooms WHERE id='main'").first();
 if(row) return {version:row.version,s:JSON.parse(row.data)};
 await db.prepare("INSERT OR IGNORE INTO game_rooms (id,version,data) VALUES ('main',0,?)").bind(JSON.stringify(empty())).run();
 return read(db);
}
async function mutate(db,h,body){
 for(let attempt=0;attempt<12;attempt++){
   let {version,s}=await read(db);
   if(Date.now()-s.updatedAt>TTL)s=empty();
   s=await action(db,s,h,body);
   s.updatedAt=Date.now();
   const result=await db.prepare("UPDATE game_rooms SET data=?,version=version+1 WHERE id='main' AND version=?").bind(JSON.stringify(s),version).run();
   if(result.meta.changes===1)return publicView(s,h);
 }
 fail(409,'Лобби изменилось. Повторите действие.');
}
async function eliminate(db,s,id){
 const p=active(s).find(p=>p.id===id);if(!p)fail(400,'Игрок уже выбыл.');
 p.out=true;event(s,p.name+' покидает игру.');
 await drawEvent(db,s);
 if(active(s).length<=s.seats){s.phase='finished';event(s,'Бункер заполнен. Игра завершена.');}
 else{s.round++;s.phase='reveal';}
 s.votes={};s.tie=[];
 // Host remains the moderator even when eliminated.
}
function canUseSpecial(s,p){
 const c=p?.special;
 return !!c&&!c.used&&(c.after?p.out&&['reveal','finished'].includes(s.phase):!p.out&&s.phase==='reveal');
}
function ageText(text,delta){
 const match=text.match(/(\d+)\s+(?:год(?:а)?|лет)/);
 if(!match)fail(400,'Возраст не указан в карте биологии.');
 const n=Math.max(18,Math.min(100,Number(match[1])+delta));
 const unit=n%100>=11&&n%100<=14?'лет':n%10===1?'год':n%10>=2&&n%10<=4?'года':'лет';
 return text.replace(match[0],n+' '+unit);
}
async function useSpecial(db,s,p,b){
 if(!canUseSpecial(s,p))fail(409,'Сейчас эту спецкарту использовать нельзя.');
 const c=p.special,target=c.scope==='other'?active(s).find(x=>x.id===b.target&&x.id!==p.id):p;
 if(!target)fail(400,'Выберите другого оставшегося участника.');
 const type=c.effect==='age'?'biology':c.type;
 if(!TYPES.includes(type))fail(500,'Недопустимый тип спецкарты.');
 const card=target.cards.find(x=>x.type===type);
 if(!card)fail(400,'Карта не найдена.');
 if(c.effect==='age'){card.text=ageText(card.text,c.delta);}
 else if(c.effect==='redraw'){
   const rows=(await db.prepare('SELECT text FROM cards_'+type+' ORDER BY id').all()).results;
   const occupied=new Set(s.players.flatMap(x=>x.cards.filter(y=>y.type===type).map(y=>y.text)));
   const pool=rows.map(r=>r.text).filter(x=>!occupied.has(x));
   if(!pool.length)fail(409,'В колоде нет свободных карт.');
   card.text=pool[randomIndex(pool.length)];
 }else if(c.effect==='swap'){
   const own=p.cards.find(x=>x.type===type);if(!own||target===p)fail(400,'Обмен невозможен.');
   [own.text,card.text]=[card.text,own.text];
   if(own.open||card.open){own.open=card.open=true;own.round=card.round=s.round;}
 }else if(c.effect==='expose'){
   if(card.open)fail(409,'Эта карта уже открыта. Выберите другого участника.');
   card.open=true;card.round=s.round;
 }else fail(400,'Неизвестный эффект.');
 c.used=true;event(s,p.name+' сыграл спецкарту «'+c.title+'»'+(target!==p?' на '+target.name:'')+'.');
 return s;
}
async function action(db,s,h,b){
 let p=player(s,h);const a=b.action;
 if(a==='join'){
   if(p)return s;
   if(s.phase!=='lobby')fail(409,'Игра уже началась. Дождитесь следующей партии.');
   if(s.players.length>=MAX)fail(409,'Лобби заполнено (8 игроков).');
   const name=typeof b.name==='string'?b.name.trim().replace(/\s+/g,' '):'';
   if(name.length<1||name.length>24||/[\u0000-\u001f]/.test(name))fail(400,'Имя должно содержать от 1 до 24 символов.');
   if(s.players.some(x=>x.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru')))fail(409,'Это имя уже занято.');
   p={id:crypto.randomUUID(),key:h,name,out:false,cards:[],revealedRound:0};
   s.players.push(p);s.host??=p.id;event(s,name+' в лобби.');return s;
 }
 // A visitor can only reopen an already completed (never ongoing) party.
 if(a==='reopen'){
   if(s.phase==='lobby')return s;
   if(s.phase!=='finished')fail(409,'Нельзя закрыть незавершённую партию.');
   if(p&&s.host!==p.id)fail(403,'Попросите ведущего завершить партию.');
   return empty();
 }
 if(!p)fail(401,'Сначала войдите в лобби.');
 if(a==='leave'){
   if(s.phase!=='lobby'&&s.phase!=='finished')fail(409,'Во время партии попросите ведущего исключить участника.');
   if(s.phase==='finished'&&s.host===p.id)return empty();
   s.players=s.players.filter(x=>x.id!==p.id);
   if(!s.players.length)return empty();
   if(s.host===p.id)s.host=s.players[0].id;
   event(s,p.name+' вышел.');return s;
 }
 if(a==='start'){
   host(s,p);if(s.phase!=='lobby')fail(409,'Партия уже началась.');
   if(s.players.length<MIN)fail(400,'Нужно минимум 3 игрока.');
   const seats=Number(b.seats);
   if(!Number.isInteger(seats)||seats<1||seats>=s.players.length)fail(400,'Выберите число мест меньше числа игроков.');
   const decks=await getDecks(db);
   s.players.forEach((x,i)=>{x.cards=TYPES.map(k=>({type:k,text:decks[k][i],open:k==='profession',round:k==='profession'?1:null}));x.special={...JSON.parse(decks.special[i]),used:false};x.out=false;x.revealedRound=0;});
   s.phase='reveal';s.round=1;s.seats=seats;s.votes={};s.tie=[];
   s.events=[];s.catastrophe=decks.catastrophe[0];s.shelter=decks.shelter[0];event(s,'Профессии открыты автоматически. Выберите ещё одну карту.');return s;
 }
 if(a==='reveal'){
   if(s.phase!=='reveal'||p.out)fail(409,'Сейчас нельзя открывать карту.');
   if(p.revealedRound===s.round)fail(409,'Вы уже открыли карту в этом раунде.');
   const c=p.cards.find(x=>x.type===b.type);if(!c||c.open)fail(400,'Эта карта уже открыта или не существует.');
   c.open=true;c.round=s.round;p.revealedRound=s.round;event(s,p.name+' открыл карту.');return s;
 }
 if(a==='special')return useSpecial(db,s,p,b);
 if(a==='skipVote'){
   host(s,p);
   if(!['reveal','vote','tie'].includes(s.phase))fail(409,'Сейчас нельзя пропустить голосование.');
   if(s.phase==='reveal'&&!active(s).every(x=>x.revealedRound===s.round||x.cards.every(c=>c.open)))fail(409,'Дождитесь раскрытия карт всеми участниками.');
   if(Number(b.round)!==s.round)fail(409,'Этот раунд уже завершён.');
   event(s,'Голосование пропущено. Никто не выбыл.');
   await drawEvent(db,s);s.round++;s.phase='reveal';s.votes={};s.tie=[];return s;
 }
 if(a==='voteStart'){
   host(s,p);if(s.phase!=='reveal')fail(409,'Голосование сейчас недоступно.');
   if(!active(s).every(x=>x.revealedRound===s.round||x.cards.every(c=>c.open)))fail(409,'Дождитесь, пока все участники откроют карту.');
   s.phase='vote';s.votes={};s.tie=[];event(s,'Голосование открыто.');return s;
 }
 if(a==='vote'){
   if(!['vote','tie'].includes(s.phase)||p.out)fail(409,'Голосование недоступно.');
   const candidates=s.phase==='tie'?s.tie:active(s).map(x=>x.id);
   if(!candidates.includes(b.target)||b.target===p.id)fail(400,'Выберите другого доступного игрока.');
   if(Object.hasOwn(s.votes,p.id))fail(409,'Вы уже проголосовали.');
   s.votes[p.id]=b.target;return s;
 }
 if(a==='resolve'){
   host(s,p);if(!['vote','tie'].includes(s.phase))fail(409,'Сейчас нет голосования.');
   if(Object.keys(s.votes).length!==active(s).length)fail(409,'Ещё не все проголосовали.');
   const counts={};for(const id of Object.values(s.votes))counts[id]=(counts[id]||0)+1;
   const max=Math.max(...Object.values(counts));const winners=Object.keys(counts).filter(id=>counts[id]===max);
   if(winners.length===1){await eliminate(db,s,winners[0]);return s;}
   s.phase='tie';s.tie=winners;s.votes={};event(s,'Ничья. Повторное голосование между лидерами.');return s;
 }
 if(a==='tieBreak'){
   host(s,p);if(s.phase!=='tie'||!s.tie.includes(b.target))fail(400,'Выберите одного из игроков с равным числом голосов.');
   await eliminate(db,s,b.target);return s;
 }
 if(a==='kick'){
   host(s,p);const x=s.players.find(y=>y.id===b.target);if(!x||x.id===p.id)fail(400,'Нельзя исключить себя.');
   if(s.phase==='lobby'||s.phase==='finished'){s.players=s.players.filter(y=>y.id!==x.id);event(s,x.name+' исключён из лобби.');}
   else if(!x.out){x.out=true;delete s.votes[x.id];for(const k of Object.keys(s.votes))if(s.votes[k]===x.id)delete s.votes[k];s.tie=s.tie.filter(i=>i!==x.id);event(s,x.name+' отключён ведущим.');if(active(s).length<=s.seats){s.phase='finished';s.votes={};s.tie=[];}else if(s.phase==='tie'&&s.tie.length<2){s.phase='vote';s.votes={};s.tie=[];}}
   return s;
 }
 if(['finishGame','reset','abort'].includes(a)){
   host(s,p);
   if(s.phase==='lobby')return s;
   if(a==='reset'&&s.phase!=='finished')fail(409,'Сначала завершите текущую партию.');
   // Keep the organizer in the fresh lobby, not the disconnected guests.
   const next=empty();next.players=[{id:p.id,key:p.key,name:p.name,out:false,cards:[],special:null,revealedRound:0}];next.host=p.id;
   event(next,'Партия завершена. Лобби открыто для новой игры.');return next;
 }
 fail(400,'Неизвестное действие.');
}
function cors(req){const origin=req.headers.get('Origin');return origin===CORS_ORIGIN?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Bunker-Token','Access-Control-Max-Age':'600','Vary':'Origin'}:{};}
function json(req,data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...cors(req)}});}
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(!u.pathname.startsWith('/api/')){
  if(req.method!=='GET'&&req.method!=='HEAD')return new Response('Method not allowed',{status:405});
  const file=WEB[u.pathname==='/'?'/index.html':u.pathname];
  if(!file)return new Response('Not found',{status:404});
  return new Response(file.body,{headers:{'Content-Type':file.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 }
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors(req)});
 try {
   if(u.pathname==='/api/health')return json(req,{ok:true,version:'1.3'});
   const origin=req.headers.get('Origin');if(origin&&origin!==CORS_ORIGIN&&origin!==u.origin)fail(403,'Недопустимый источник запроса.');
   const h=await hash(token(req));
   if(u.pathname==='/api/state'&&req.method==='GET'){let {s}=await read(env.DB);if(Date.now()-s.updatedAt>TTL)s=empty();return json(req,publicView(s,h));}
   if(u.pathname==='/api/action'&&req.method==='POST'){
    const raw=await req.text();if(raw.length>2048)fail(413,'Запрос слишком длинный.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Некорректный запрос.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Некорректный запрос.');
    return json(req,await mutate(env.DB,h,body));
   }
   return json(req,{error:'Не найдено'},404);
 }catch(e){if(!e.status)console.error('Bunker error',e.message);return json(req,{error:e.status?e.message:'Сервер временно недоступен. Попробуйте ещё раз.'},e.status||500);}
}};
