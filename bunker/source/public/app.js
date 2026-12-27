'use strict';
const API = location.hostname.toLowerCase()==='ivanpolovinkin.github.io' ? 'https://bunker-ven.tenaciousbasin4.chatgpt.site' : '';
const CAT={profession:['Профессия','⚒'],biology:['Биология','◉'],health:['Здоровье','✚'],hobby:['Хобби','◆'],baggage:['Багаж','▣'],fact:['Факт','✦'],skill:['Навык','⚙']};
const byId=id=>document.getElementById(id);
function el(tag,cls,text){const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=String(text);return x;}
function append(parent,...children){children.filter(Boolean).forEach(x=>parent.append(x));return parent;}
function button(text,cls,fn,disabled=false){const b=el('button',cls,text);b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;}
function cookieToken(){
 let t=document.cookie.split('; ').find(x=>x.startsWith('bunker_session='))?.split('=')[1];
 if(!/^[a-f0-9]{64}$/.test(t||'')){
   t=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
   document.cookie='bunker_session='+t+'; Max-Age=2592000; Path='+(API?'/bunker/':'/')+'; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');
 }
 return t;
}
const SESSION=cookieToken();
let state=null,tab='mine',busy=false,inFlight=false,seatChoice=null,scenarioOpen=false,logOpen=false,eventsOpen=false,lastRender='',nameDraft='',initialized=false,generation=0;
function status(ok){const x=byId('connection');x.className='connection '+(ok?'online':'offline');x.querySelector('span').textContent=ok?'На связи':'Нет связи';}
function notice(msg){byId('banner').textContent=msg||'';}
async function request(path,body){
 const opts={method:body?'POST':'GET',headers:{'X-Bunker-Token':SESSION},cache:'no-store'};
 if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
 const response=await fetch(API+path,opts);const payload=await response.json().catch(()=>({error:'Сервер не ответил в ожидаемом формате.'}));
 if(!response.ok)throw Object.assign(new Error(payload.error||'Ошибка сервера'),{status:response.status});
 return payload;
}
function apply(next){
 const prev=state;state=next;if(next.me?.name)nameDraft=next.me.name;
 if(prev?.phase!==next.phase&&next.phase==='lobby'){tab='mine';seatChoice=null;}
 if(next.phase==='lobby'&&prev?.players.length!==next.players.length)seatChoice=null;
 const signature=JSON.stringify(next);
 if(signature!==lastRender||!initialized){lastRender=signature;initialized=true;render();}
}
async function poll(){
 if(inFlight||busy)return;inFlight=true;const started=generation;
 try{const x=await request('/api/state');if(started===generation&&!busy){status(true);apply(x);}}
 catch(e){if(started!==generation||busy)return;status(false);if(!initialized){byId('app').replaceChildren(append(el('section','panel loading'),el('h2','', 'Нет связи с бункером'),el('p','','Проверяем соединение автоматически.'),button('Повторить','secondary',poll)));}}
 finally{inFlight=false;}
}
async function act(action,extra={}){
 if(busy)return;busy=true;generation++;notice('');
 render();
 // Ignore a stale poll finishing while an action is in flight.
 try{const next=await request('/api/action',{action,...extra});status(true);apply(next);}
 catch(e){notice(e.message);if(!e.status)status(false);}
 finally{busy=false;render();poll();}
}
async function confirmAction(title,text,a,extra={}){
 const d=byId('confirm');byId('confirm-title').textContent=title;byId('confirm-text').textContent=text;
 if(typeof d.showModal!=='function'){if(window.confirm(title+'\n'+text))act(a,extra);return;}
 d.returnValue='cancel';d.showModal();
 d.addEventListener('close',()=>{if(d.returnValue==='ok')act(a,extra);},{once:true});
}
function labelTag(text,cls=''){return el('span','tag '+cls,text);}
function initials(name){return name.trim().slice(0,2).toLocaleUpperCase('ru');}
function progress(n,total){const p=el('div','progress');const bar=el('span');bar.style.width=(total?100*n/total:0)+'%';return append(p,bar);}
function slot(p,index,canManage=false){
 const x=el('div','slot'+(!p?' empty':''));
 if(!p)return append(x,el('div','avatar',String(index+1).padStart(2,'0')),el('span','slot-name','Свободное место'));
 const tags=el('div','tags');
 if(p.id===state.me?.id)tags.append(labelTag('Вы'));
 if(p.id===state.host)tags.append(labelTag('Ведущий','host'));
 if(p.out)tags.append(labelTag('Выбыл','out'));
 if(canManage&&p.id!==state.me?.id&&!p.out)tags.append(button('Убрать','secondary compact',()=>confirmAction('Убрать игрока?',p.name+' будет исключён из текущего лобби.','kick',{target:p.id}),busy));
 return append(x,el('div','avatar',initials(p.name)),el('span','slot-name',p.name),tags);
}
function lobby(){
 const frag=document.createDocumentFragment(),me=state.me,isHost=me?.id===state.host;
 const hero=append(el('section','panel hero'),el('div','eyebrow','Сигнал выживших'),el('h2','',me?'Ожидаем остальных':'Место для выживших'),el('p','',me?'Когда все будут готовы, ведущий начнёт партию.':'Займите место в общем лобби. Докажите, почему именно ваш персонаж должен выжить.'));
 frag.append(hero);
 if(!me){
  const form=el('form','join-form'),input=el('input');input.type='text';input.id='nickname';input.placeholder='Например, Иван';input.autocomplete='nickname';input.maxLength=24;input.required=true;input.value=nameDraft;input.addEventListener('input',()=>nameDraft=input.value);
  const lbl=el('label','','Имя игрока');lbl.htmlFor=input.id;
  const submit=el('button','primary full',busy?'Подключение…':'Войти в лобби');submit.type='submit';submit.disabled=busy||state.players.length>=8;
  form.addEventListener('submit',e=>{e.preventDefault();act('join',{name:input.value});});
  frag.append(append(el('section','panel'),el('h3','','Вход'),append(form,lbl,input,submit),state.players.length>=8?el('p','small','Все места заняты.'):null));
 }
 const head=append(el('div','room-title'),el('h2','','Лобби'),el('span','count',state.players.length+' / 8'));
 const list=el('div','slots');for(let i=0;i<8;i++)list.append(slot(state.players[i],i,isHost));
 frag.append(append(el('section','panel'),head,progress(state.players.length,8),list));
 if(me&&isHost){
  const panel=append(el('section','panel'),el('h3','','Настройки партии'));
  const n=state.players.length,select=el('select');select.id='seats';
  for(let i=1;i<n;i++){const o=el('option','',i);o.value=i;select.append(o);}
  seatChoice=seatChoice??Math.max(1,Math.floor(n/2));select.value=seatChoice;select.disabled=n<3||busy;select.addEventListener('change',()=>seatChoice=Number(select.value));
  const lbl=el('label','','Мест в бункере');lbl.htmlFor=select.id;
  append(panel,lbl,select,el('p','small',n<3?'Для начала нужно минимум 3 игрока.':'В первом раунде профессии открываются автоматически, затем каждый выбирает ещё одну карту.'),button('Начать игру','primary full',()=>act('start',{seats:Number(select.value)}),n<3||busy));
  frag.append(panel);
 }
 if(me)frag.append(button('Выйти из лобби','secondary full',()=>confirmAction('Выйти из лобби?','Ваше место освободится.','leave'),busy));
 return frag;
}
function card(c,own=false){
 const active=own&&state.me?.canReveal&&!c.open;
 const x=own?button('','card '+c.type+' '+(active?'enabled':'')+(c.open?' open':''),()=>confirmAction('Открыть карту?',c.text+' станет видна всем участникам.','reveal',{type:c.type}),!active||busy):el('div','card '+c.type+' open');
 const cat=CAT[c.type]||[c.type,'•'];const title=append(el('div','cat'),el('b','',cat[1]),el('span','',cat[0]));
 return append(x,title,el('div','value',c.text),el('div','state',(!own||c.open)?'Открыта · раунд '+c.round:active?'Открыть':'Скрыта'));
}
function specialCard(c,own=false){
 const x=el('section','special-card'+(c.used?' used':''));
 append(x,el('div','special-label','✷ ОСОБОЕ УСЛОВИЕ · '+(c.used?'ИСПОЛЬЗОВАНО':'ОДИН РАЗ')),el('h3','',c.title),el('p','',c.description));
 if(own&&!c.used){
   const eligible=state.me.canUseSpecial;
   const targets=state.players.filter(p=>!p.out&&p.id!==state.me.id&&
     (c.effect!=='expose'||!p.opened.some(x=>x.type===c.type)));
   const enabled=eligible&&(c.scope!=='other'||targets.length>0);
   x.append(button('Разыграть спецкарту','primary full',()=>playSpecial(c,targets),!enabled||busy));
   if(!eligible)x.append(el('div','small',c.after&&!state.me.out?'Доступна после выбытия.':state.phase==='vote'||state.phase==='tie'?'Дождитесь следующего раунда.':'Сейчас недоступна.'));
   else if(!enabled)x.append(el('div','small','Нет подходящих участников.'));
 }
 return x;
}
function playSpecial(c,targets){
 if(c.scope!=='other'){confirmAction('Разыграть спецкарту?',c.description,'special');return;}
 const d=byId('special-dialog'),select=byId('special-target');
 byId('special-title').textContent=c.title;byId('special-desc').textContent=c.description;
 select.replaceChildren(...targets.map(p=>{const o=el('option','',p.name);o.value=p.id;return o;}));
 if(!select.options.length)return;
 if(typeof d.showModal!=='function'){notice('Для выбора участника откройте игру в современном браузере.');return;}
 d.returnValue='cancel';d.showModal();
 d.addEventListener('close',()=>{if(d.returnValue==='ok')act('special',{target:select.value});},{once:true});
}
function mine(){
 const me=state.me,frag=document.createDocumentFragment();
 if(!me)return frag;
 frag.append(append(el('div','section-head'),el('h2','','Ваши карты'),el('span','',me.cards.filter(c=>c.open).length+' / '+me.cards.length+' открыто')));
 frag.append(el('p','hint',me.out?'Вы выбыли. Особое условие может оставаться доступным.':me.canReveal?(state.round===1&&me.cards.some(c=>c.type==='profession'&&c.open)?'Профессия уже открыта. Выберите ещё одну карту.':'Выберите одну карту для раскрытия в этом раунде.'):'Открытые карты видны остальным. Закрытые знаете только вы.'));
 const grid=el('div','card-grid');me.cards.forEach(c=>grid.append(card(c,true)));frag.append(grid);
 if(me.special)frag.append(specialCard(me.special,true));
 return frag;
}
function others(){
 const frag=document.createDocumentFragment();
 frag.append(append(el('div','section-head'),el('h2','','Игроки'),el('span','',state.activeCount+' в игре')));
 frag.append(el('p','hint','Здесь только раскрытые карты участников.'));
 for(const p of state.players){
  const x=el('article','player-public'+(p.out?' out':''));
  const head=append(el('div','public-head'),el('div','avatar',initials(p.name)),el('strong','',p.name),p.id===state.me.id?labelTag('Вы'):null,p.out?labelTag('Выбыл','out'):state.phase==='reveal'?labelTag(p.revealedThisRound?'Открыл':'Ожидаем',p.revealedThisRound?'done':''):null);
  const grid=el('div','public-grid');p.opened.forEach(c=>grid.append(card(c)));
  append(x,head,p.opened.length?grid:el('p','empty-note','Пока нет открытых карт.'),p.special?specialCard(p.special):null);
  frag.append(x);
 }return frag;
}
function skipVote(){
 confirmAction('Пропустить голосование?','Никто не выбывает. Откроется общее событие и начнётся новый раунд.','skipVote',{round:state.round});
}
function eventPanel(){
 const list=state.events||[];if(!list.length)return null;
 const latest=list.at(-1),box=el('section','event-card');
 append(box,el('div','event-label','◈ СОБЫТИЕ · ПОСЛЕ РАУНДА '+latest.round),el('h3','',latest.title),el('p','',latest.description));
 if(list.length>1){
   const details=el('details','event-history');details.open=eventsOpen;details.addEventListener('toggle',()=>eventsOpen=details.open);
   details.append(el('summary','','Предыдущие события'));
   for(const c of list.slice(0,-1).reverse())details.append(append(el('div','event-past'),el('strong','','Раунд '+c.round+' · '+c.title),el('p','',c.description)));
   box.append(details);
 }
 return box;
}
function game(){
 const frag=document.createDocumentFragment(),me=state.me,isHost=me?.id===state.host;
 if(!me){
  if(state.phase==='finished')return append(el('section','panel'),el('h2','','Предыдущая партия завершена'),el('p','','Не нужно ждать выхода остальных участников. Откройте лобби для новой игры.'),button('Открыть новое лобби','primary full',()=>confirmAction('Открыть новое лобби?','Результаты завершённой партии будут сброшены, а все места освободятся.','reopen'),busy));
  return append(el('section','panel'),el('h2','','Партия уже идёт'),el('p','','Новые игроки смогут войти после возврата в лобби. Эта страница обновляется автоматически.'));
 }
 const finishControl=()=>button('Завершить партию','danger-btn full',()=>confirmAction('Завершить партию?','Все карты и результаты будут сброшены. Остальные участники освободят места; вы останетесь ведущим нового лобби.','finishGame'),busy);
 const stat=(l,v)=>append(el('div','stat'),el('span','',l),el('strong','',v));
 frag.append(append(el('div','gamebar'),stat('Раунд',state.round),stat('В игре',state.activeCount),stat('Мест',state.seats)));
 const detail=el('details','scenario');detail.open=scenarioOpen;detail.addEventListener('toggle',()=>scenarioOpen=detail.open);
 const description=(title,text)=>append(el('p'),el('strong','',title+' · '),document.createTextNode(text));
 append(detail,el('summary','','Условия катастрофы и бункера'),description('Катастрофа',state.catastrophe),description('Укрытие',state.shelter));frag.append(detail);const globalEvent=eventPanel();if(globalEvent)frag.append(globalEvent);
 if(state.phase==='finished'){
   const survivors=state.players.filter(p=>!p.out).map(p=>p.name).join(', ');
   frag.append(append(el('section','statusbox'),el('h3','',me.out?'Партия завершена':'Вы в бункере!'),el('p','','Выжившие: '+survivors+'.'),isHost?finishControl():null));
 }else if(['vote','tie'].includes(state.phase)){
   const box=append(el('section','statusbox'),el('h3','',state.phase==='tie'?'Повторное голосование':'Голосование'),el('p','',state.voteCount+' / '+state.activeCount+' проголосовали. '+(me.out?'Вы наблюдаете.':me.hasVoted?'Ваш голос принят.':'Выберите, кто покинет игру.')));
   if(!me.out&&!me.hasVoted){
     const votes=el('div','vote-options');
     state.players.filter(p=>state.candidates.includes(p.id)&&p.id!==me.id).forEach(p=>votes.append(button(p.name,'vote-choice',()=>confirmAction('Ваш голос', 'Исключить '+p.name+'? Голос нельзя изменить.','vote',{target:p.id}),busy)));
     box.append(votes);
   }
   if(isHost){
     box.append(button('Подвести итоги','primary full',()=>act('resolve'),busy||state.voteCount!==state.activeCount));
     box.append(button('Пропустить голосование','secondary full skip',skipVote,busy));
     if(state.phase==='tie'){
      const tiebox=append(el('div','vote-options'),el('p','small','Ведущий может разрешить ничью после обсуждения:'));
      state.players.filter(p=>state.candidates.includes(p.id)).forEach(p=>tiebox.append(button('Исключить '+p.name,'danger-btn',()=>confirmAction('Разрешить ничью?',p.name+' покинет игру.','tieBreak',{target:p.id}),busy)));
      box.append(tiebox);
     }
   }
   frag.append(box);
 }
 const tabs=el('nav','tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Разделы игры');
 [['mine','Мои карты'],['others','Все игроки']].forEach(([id,label])=>{const b=button(label,'',()=>{tab=id;render();});b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab===id));tabs.append(b);});
 frag.append(tabs,tab==='mine'?mine():others());
 if(state.phase==='reveal'){
  const ready=state.players.filter(p=>!p.out&&p.revealedThisRound).length;
  const box=append(el('section','control'),el('h3','','Раунд '+state.round),el('p','small',state.ready?'Все готовы к обсуждению и голосованию.':'Участников готовы: '+ready+' / '+state.activeCount),progress(ready,state.activeCount));
  if(isHost)box.append(button('Открыть голосование','primary full',()=>act('voteStart'),!state.ready||busy),button('Пропустить голосование','secondary full skip',skipVote,!state.ready||busy));
  frag.append(box);
 }
 if(isHost&&state.phase!=='finished'){
   const details=el('details','control');const summary=el('summary','','Управление ведущего');details.append(summary);
   const p=el('p','small','Удаляйте только участников, которые не будут продолжать.');details.append(p);
   if(state.phase!=='finished'){
    const list=el('div','slots');state.players.filter(p=>p.id!==me.id&&!p.out).forEach((p,i)=>list.append(slot(p,i,true)));details.append(list);
   }
   frag.append(details,finishControl());
 }
 if(state.phase==='finished')frag.append(button('Выйти','secondary full',()=>confirmAction('Выйти?',isHost?'Вы закроете завершённую партию и освободите все места.':'Ваше место освободится.','leave'),busy));
 const log=el('details','log');log.open=logOpen;log.addEventListener('toggle',()=>logOpen=log.open);const list=el('ul');state.log.slice().reverse().forEach(x=>list.append(el('li','',x)));frag.append(append(log,el('summary','','Журнал действий'),list));
 return frag;
}
function render(){
 if(!state)return;
 const root=byId('app');const focused=document.activeElement?.id==='nickname';
 root.replaceChildren(state.phase==='lobby'?lobby():game());
 if(focused)byId('nickname')?.focus({preventScroll:true});
}
poll();setInterval(poll,1600);document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
