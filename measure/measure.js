"use strict";
(()=>{
const put=(id,t,ok=false)=>{const a=$(id);a.textContent=t;a.classList.toggle('ok',ok)};
const join=(...arr)=>new Uint8Array(arr.flatMap(b=>Array.from(b)));
const same=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
const magic=utf("U4C1");
const prefix=k=>join(magic,[k]);
const seq=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
const algorithm=(k,n,header)=>({name:"AES-GCM",iv:join(prefix(k),[0,0,0],seq(n)),additionalData:header,tagLength:128});
const num=(b,i=0)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(i);
const now=()=>performance.now();
const iso=()=>new Date().toISOString();
const dec=x=>x.toFixed(3);
const ru=x=>x.toFixed(1).replace('.',',');
const M=600000;
let profile=null,active=null,again,generation=0,session=0,lastBoot=null,run=null;
const android=/Android/i.test(navigator.userAgent);
$('device').value=android?'android':/Mobile/i.test(navigator.userAgent)?'phone':'pc';
$('browser').value=/OPR\//.test(navigator.userAgent)?'OperaGX':/Edg/.test(navigator.userAgent)?'Edge':/Firefox/.test(navigator.userAgent)?'Firefox':/Chrome/.test(navigator.userAgent)?'Chrome':'Other';
$('net').value=$('device').value==='pc'?'ethernet':'wifi';
function configure(){
 const m=$('mode').value;
 put('tip',m==='batch'?'5 прогревочных и 100 основных запросов. Плата отвечает на каждый запрос отдельно.':m==='watch'?'Наблюдение за фоновыми статусами в течение 10 минут. Номинальный интервал 2 секунды.':'Для каждого измерения нажми «Прочитать состояние». По завершении останови опыт и скачай CSV.');
 put('start',m==='batch'?'Начать серию':m==='watch'?'Начать наблюдение':'Начать ручной опыт');
}
$('mode').onchange=configure;configure();
function available(){
 return active?.ok && active.c.connected && !active.pending && !document.hidden &&
  active.data && !active.data[13] && active.data[22]===2 && now()-active.fresh<4000;
}
function buttons(){
 $('start').disabled=!!run||!available();
 $('single').disabled=!run?.live||run.mode!=='manual'||!available();
 $('exit').disabled=!!run?.live;
}
const fields=['event','phase','index','session','seq','result','utc','elapsed_ms','launch_ms','publish_ms','verified_ms','dom_ms','rtt_ms','update_ms','tx_B','rx_B','uptime_ms','heap_B','min_heap_B','revision','power','mode','level','keys','status_interval_ms','board_interval_ms','missed','trigger'];
const meta=['format','device','browser','browser_major','network','vpn','experiment','start_utc','origin'];
function row(event,extra={},at=now()){
 if(run?.live)run.rows.push({event,session:active?.id??'',utc:iso(),elapsed_ms:dec(at-run.start),...extra});
}
function base(d){
 return {uptime_ms:num(d),heap_B:num(d,4),min_heap_B:num(d,8),revision:num(d,18),
  power:d[13],mode:d[15],level:d[16],keys:d[12]};
}
function reading(s,d){
 const t=num(d);
 if(s.data&&(num(d,18)<num(s.data,18)||((t-s.up)>>>0)>=0x80000000))return;
 s.data=d;s.up=t;s.fresh=now();
 put('power',d[13]?'Включено':'Выключено',!d[13]);put('uptime',Math.floor(t/1000)+' с');
 if(run?.live&&num(d,18)!==run.rev){run.rev=num(d,18);row('STATE_CHANGE',base(d))}
}
function state(s,n,d,received){
 const t=num(d);
 if(run?.live && received>=run.start){
   const prev=run.prev;
   const sameSession=prev&&prev.id===s.id;
   const missing=sameSession?n-prev.n-1:0;
   run.states++;run.missed+=missing;
   row('STATE',{seq:n,rx_B:81,...base(d),status_interval_ms:sameSession?dec(received-prev.at):'',
     board_interval_ms:sameSession?((t-prev.up)>>>0):'',missed:sameSession?missing:''},received);
   run.prev={id:s.id,n,at:received,up:t};
 }
 reading(s,d);buttons();
}
function stats(arr){
 if(!arr.length)return Array(6).fill('—');
 const a=arr.slice().sort((x,y)=>x-y),n=a.length,i=Math.floor(n/2);
 const avg=a.reduce((s,v)=>s+v,0)/n;
 return [ru(avg),ru(n%2?a[i]:(a[i-1]+a[i])/2),ru(a[Math.ceil(.95*n)-1]),ru(a[n-1]),
 n>1?ru(Math.sqrt(a.reduce((s,v)=>s+(v-avg)**2,0)/(n-1))):'—',
 a.filter(v=>v>500).length+' / '+n];
}
function showStats(){
 const ok=run.rows.filter(x=>x.event==='READ'&&x.phase==='main'&&x.result==='ok');
 const a=stats(ok.map(x=>+x.rtt_ms)),b=stats(ok.map(x=>+x.update_ms));
 $('metrics').replaceChildren();
 ['Среднее, мс','Медиана, мс','P95, мс','Макс., мс','Джиттер, мс','Свыше 500 мс'].forEach((label,i)=>{
   const tr=$('metrics').insertRow();for(const v of [label,a[i],b[i]])tr.insertCell().textContent=v;
 });
 $('stats').hidden=run.mode==='watch'||!ok.length;
}
function progress(){
 const r=run;if(!r)return;
 const watch=r.mode==='watch';
 put('attempts',watch?'—':r.main+(r.mode==='batch'?' / 100':''));
 put('success',watch?'—':r.success);put('errors',watch?'—':r.timeouts+' / '+r.errors);
 put('states',r.states+' / '+r.missed);put('drops',r.drops+' / '+r.returns);
 if(!r.live)return;
 const dt=now()-r.start;
 if(watch){
   $('progress').value=Math.min(dt,M);
   const left=Math.max(0,Math.ceil((M-dt)/1000));
   put('title','Осталось '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'));
 }else{
   $('progress').value=r.done;
   put('title',r.mode==='manual'?'Ручные запросы':r.done<5?'Прогрев · '+r.done+' из 5':'Основная серия · '+r.main+' из 100');
 }
 if(r.drops>r.returns)put('note','Ожидаем восстановления связи…');
 else if(r.mode==='batch')put('note','Не переключай вкладку до окончания серии.');
 else if(watch)put('note','Оставь окно видимым и экран включённым.');
}
function countRead(p,result,extra={}){
 if(!run?.live||p.job!==run||p.logged)return;
 p.logged=true;
 const r=run;
 row('READ',{seq:p.n,phase:p.phase,index:p.index,result,launch_ms:dec(p.launch-r.start),
   publish_ms:p.start===undefined?'':dec(p.start-r.start),tx_B:p.start===undefined?'':83,trigger:p.trigger,...extra});
 r.done++;
 if(p.phase==='main'){
   r.main++;
   if(result==='ok')r.success++;else if(result==='timeout')r.timeouts++;else r.errors++;
 }
 progress();
}
function finish(reason){
 const r=run;if(!r?.live)return;
 const pending=active?.pending;
 if(pending&&pending.job===r)countRead(pending,'interrupted');
 row('END',{result:reason});r.live=false;
 clearInterval(r.timer);clearTimeout(r.next);clearTimeout(r.limit);
 if(r.wake)r.wake.release().catch(()=>{});
 $('cancel').hidden=$('single').hidden=true;$('export').hidden=$('reset').hidden=false;
 const full=reason==='complete';
 const title=reason==='hidden'?'Вкладка была скрыта':reason==='offline_limit'?'Нет связи более 90 с':reason==='power'?'Изменилось питание':reason==='fault'?'Ошибка платы':full?'Опыт завершён':'Опыт остановлен';
 put('title',title);
 if(full)$('progress').value=$('progress').max;
 put('note',(full?'Скачай CSV с результатами.':'Сохрани частичный CSV перед повтором.')+(r.mode==='batch'?' Прогрев исключён из сводки.':''),full);
 progress();showStats();buttons();
}
function next(){
 const r=run;
 if(!r?.live||r.mode!=='batch')return;
 if(r.done>=105)return finish('complete');
 clearTimeout(r.next);
 r.next=setTimeout(()=>{
   if(r!==run||!r.live)return;
   if(available())request(active,'auto');else next();
 },50);
}
function experiment(){
 if(run||!available())return;
 const mode=$('mode').value;
 const ua=navigator.userAgent;
 const agent=$('browser').value;
 const id={OperaGX:'OPR',Opera:'OPR',Chrome:'Chrome',Firefox:'Firefox',Edge:'Edg'}[agent];
 const major=id?ua.match(new RegExp(id+'/(\\d+)'))?.[1]:'';
 const metaInfo={format:'UIRS46v1',device:$('device').value,browser:agent,browser_major:major||'unknown',network:$('net').value,vpn:$('vpn').value,experiment:mode,start_utc:iso(),origin:location.protocol==='https:'?'https':'local'};
 const r=run={mode,meta:metaInfo,start:now(),rows:[],main:0,success:0,errors:0,timeouts:0,states:0,missed:0,rev:num(active.data,18),done:0,drops:0,returns:0,live:true,saved:false};
 row('START',base(active.data));
 $('settings').hidden=true;$('run').hidden=false;
 $('reset').hidden=$('export').hidden=$('stats').hidden=true;$('cancel').hidden=false;
 $('single').hidden=mode!=='manual';$('progress').hidden=mode==='manual';
 $('progress').max=mode==='watch'?M:105;
 put('note','Запросы выполняются по одному.');buttons();progress();
 if(navigator.wakeLock)navigator.wakeLock.request('screen').then(x=>{if(r.live)r.wake=x;else x.release()}).catch(()=>{});
 r.timer=setInterval(()=>{
  if(!r.live)return;
  if(mode==='watch'&&now()-r.start>=M)return finish('complete');
  if(mode!=='watch'&&r.lostAt!==undefined&&now()-r.lostAt>90000)return finish('offline_limit');
  progress();buttons();
 },250);
 if(mode==='watch')r.limit=setTimeout(()=>finish('complete'),M);
 if(mode==='batch')next();
}
function download(){
 const r=run;if(!r||r.live)return;
 const keys=[...meta,...fields];
 const csv=[keys.join(';'),...r.rows.map(x=>{const line={...r.meta,...x};
   return keys.map(k=>String(line[k]??'').replace(/[;\r\n]/g,'_')).join(';')})].join('\r\n')+'\r\n';
 const href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=href;a.download='UIRS46_'+r.meta.device+'_'+r.mode+'_'+r.meta.start_utc.replace(/[^0-9]/g,'')+'.csv';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),60000);r.saved=true;
}
$('start').onclick=experiment;$('export').onclick=download;
$('single').onclick=e=>{const at=now();if(available()&&run?.live&&run.mode==='manual')request(active,e.isTrusted?'click':'script',at)};
$('cancel').onclick=()=>finish(run.mode==='manual'&&!active?.pending?'complete':'stopped');
$('reset').onclick=()=>{
 if(run?.live||(!run?.saved&&!confirm('Результаты ещё не скачаны. Начать новый опыт?')))return;
 run=null;$('settings').hidden=false;$('run').hidden=true;buttons();
};
function stop(){
 const s=active;active=null;clearTimeout(again);
 if(s){
  clearTimeout(s.wait);clearInterval(s.poll);clearInterval(s.hello);
  if(s.c)s.c.end(true);
 }
 for(const id of ['last','power','uptime'])put(id,'—');
 buttons();
}
function retry(s,why){
 if(active!==s)return;
 if(s.pending)countRead(s.pending,why);
 if(run?.live){
  if(run.lostAt===undefined){
   run.lostAt=now();run.drops++;row('OFFLINE',{result:why});
  }else row('RETRY',{result:why});
 }
 stop();put('broker','Отключён');put('esp','Нет подтверждения');put('msg','Связь прервана. Повтор через 2 с.');
 again=setTimeout(begin,2000);
}
function publish(s,name,data){
 if(active!==s)return;
 if(!s.c.connected)return retry(s,'offline');
 s.c.publish(s.path+name,data,{qos:0,retain:false},err=>{if(err)retry(s,'publish_error')});
}
async function request(s,trigger='service',launch=now()){
 if(!s||s!==active||!s.keys||s.pending)return;
 if(s.n===0xffffffff)return retry(s,'sequence_limit');
 const job=trigger==='service'?null:run;
 const warm=job?.mode==='batch'&&job.done<5;
 const n=++s.n;
 const p=s.pending={job,trigger,launch,n,phase:warm?'warmup':'main',index:job?(warm?job.done+1:job.main+1):0};
 try{
  buttons();
  const token=p.token=randomBytes(16),h=join(prefix(3),s.salt,seq(n));
  const x=s.data;
  // U4C1 GET is the only supported operation here, with value 0.
  const body=join(token,[0,0],seq(x?num(x,18):0),seq(x?num(x):0));
  const c=await crypto.subtle.encrypt(algorithm(3,n,h),s.keys[3],body);
  if(active!==s||s.pending!==p)return;
  if(job&&!job.live){s.pending=null;buttons();return}
  const bytes=join(h,new Uint8Array(c));
  s.wait=setTimeout(()=>{if(s.pending===p)retry(s,'timeout')},5000);
  p.start=now();publish(s,'cmd',bytes);
 }catch{retry(s,'crypto_error')}
}
function checkRun(s){
 if(!run?.live)return;
 if(s.data[22]&1)finish('fault');else if(s.data[13])finish('power');
}
function response(s,p,data,finishAt){
 s.pending=null;clearTimeout(s.wait);s.ok=true;s.last=finishAt;
 put('esp','Ответ проверен',true);
 put('last','№ '+p.n+' · '+ru(finishAt-p.start)+' мс');
 reading(s,data);
 const dom=now();
 if(run?.live && run.lostAt!==undefined){
   run.returns++;row('ONLINE',{...base(data),seq:p.n});delete run.lostAt;
 }
 if(p.job?.live){
  const success=data[17]===0;
  countRead(p,success?'ok':'device_error',{...base(data),rx_B:97,verified_ms:dec(finishAt-run.start),dom_ms:dec(dom-run.start),
    rtt_ms:success?dec(finishAt-p.start):'',update_ms:success?dec(dom-p.launch):''});
 }else if(!p.job){
  row('SERVICE',{seq:p.n,result:data[17]?'device_error':'ok',...base(data),rx_B:97,tx_B:83});
 }
 if(s.data[22]&1)put('msg','Плата сообщает об ошибке. Опыт недоступен.');
 else if(s.data[13])put('msg','Выключи кресло кнопкой SW1. Плату оставь подключённой.');
 else put('msg','Ответ ESP32 проверен. Управление реле отключено на этой странице.',true);
 checkRun(s);buttons();next();
}
async function accept(s,topic,b){
 const rx=now();
 if(active!==s||b.length<5||!same(magic,b.subarray(0,4)))return;
 const k=b[4];
 if(k===2){
   if(s.salt||topic!==s.path+'proof'||b.length!==69||!same(s.nc,b.subarray(5,21)))return;
   if(!await crypto.subtle.verify('HMAC',profile.auth,b.subarray(37),b.subarray(0,37)))return;
   if(active!==s||s.salt)return;
   clearInterval(s.hello);s.salt=b.slice(5,37);
   const keys={};
   for(const kind of [3,4,5]){
     if(active!==s)return;
     keys[kind]=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:s.salt,info:prefix(kind)},
        profile.master,{name:'AES-GCM',length:256},false,[kind===3?'encrypt':'decrypt']);
   }
   if(s!==active)return;
   s.keys=keys;
   s.id=++session;
   const epoch=hex(s.salt.slice(16,24));
   if(lastBoot!==null&&lastBoot!==epoch)row('BOOT_CHANGE');
   lastBoot=epoch;row('SESSION');clearTimeout(s.wait);put('esp','Проверяем ответ');
   await request(s);return;
 }
 if(!s.keys||!((k===4&&b.length===97&&topic===s.path+'ack')||
     (k===5&&b.length===81&&topic===s.path+'state'))||!same(s.salt,b.subarray(5,37)))return;
 const n=num(b,37),p=s.pending;
 if(!n||(k===4?(!p||p.n!==n||p.start===undefined):(!s.ok||n<=s.state)))return;
 let d;
 try{d=new Uint8Array(await crypto.subtle.decrypt(algorithm(k,n,b.subarray(0,41)),s.keys[k],b.subarray(41)))}
 catch{row('AUTH_REJECT',{seq:n,phase:k===4?'ack':'state'});return}
 const data=k===5?d:d.subarray(16);
 if(active!==s||data.length!==24||data[12]>7||data[13]>1||data[14]>7||
    data[15]>4||data[16]<1||data[16]>3||data[17]>5||data[22]>3||data[23]>4)return;

 if(k===5){
   if(n<=s.state)return;
   s.state=n;state(s,n,d,rx);checkRun(s);return;
 }
 if(s.pending!==p||!same(p.token,d.subarray(0,16)))return;
 const finishAt=now();
 if(finishAt-p.start>5000)return retry(s,'timeout');
 response(s,p,data,finishAt);
}
async function begin(){
 stop();if(!profile)return;
 const s=active={nc:randomBytes(16),path:'uirs/v4/'+profile.id+'/',n:0,state:0};
 put('broker','Подключение…');put('esp','Ожидание');put('msg','');
 try{
  const first=join(prefix(1),s.nc);
  const mac=await crypto.subtle.sign('HMAC',profile.auth,first);
  if(active!==s)return;
  const c=s.c=mqtt.connect('wss://'+profile.host+':8884/mqtt',{
    clientId:'web-'+hex(randomBytes(8)),username:profile.user,password:profile.password,
    protocolVersion:4,timerVariant:'native',clean:true,keepalive:20,connectTimeout:12000,reconnectPeriod:0,
    resubscribe:false,queueQoSZero:false
  });
  const fail=()=>retry(s,"network_error");
  c.on('error',fail);c.on('close',fail);
  s.wait=setTimeout(fail,16000);
  c.on('message',(topic,p,packet)=>{
    if(!packet.retain&&packet.qos===0&&p.length<=97&&active===s)
      accept(s,topic,new Uint8Array(p)).catch(()=>retry(s,'message_error'));
  });
  c.on('connect',()=>{
   if(active!==s)return;
   c.subscribe(['proof','ack','state'].map(t=>s.path+t),{qos:0},(err,a)=>{
    if(active!==s)return;
    if(err||a?.length!==3||a.some(x=>x.qos!==0))return retry(s,'subscribe_error');
    clearTimeout(s.wait);put('broker','Подключён',true);put('esp','Ожидание платы');
    s.wait=setTimeout(()=>retry(s,'proof_timeout'),30000);
    const hello=join(first,new Uint8Array(mac));
    s.hello=setInterval(()=>{if(active===s&&!s.salt)publish(s,'open',hello)},2000);
    publish(s,'open',hello);
    s.poll=setInterval(()=>{
      if(active!==s||!s.ok)return;
      const t=performance.now();
      buttons();
      if(t-s.fresh>8000)return retry(s,'stale');
      if(t-s.last>=20000 && !(run?.live&&run.mode==='batch'))request(s);
    },500);
   });
  });
 }catch{retry(s,'mqtt_error')}
}
$('connect').onclick=async()=>{
 if(!window.isSecureContext||!crypto.subtle||typeof mqtt==='undefined')
   return put('msg','Открой index.html из распакованной папки в Edge или Chrome.');
 const turn=++generation;
 const f=$('file').files[0],pass=$('pass').value;
 if(!f||!f.name.toLowerCase().endsWith('.profile')||f.size>4096||!pass)return put('msg','Выбери файл .profile и введи фразу.');
 $('connect').disabled=true;put('msg','Открытие профиля…');
 try{
  const a=JSON.parse(await f.text()),salt=un64(a.s),iv=un64(a.iv);
  if(a.v!==1||salt.length!==16||iv.length!==12)throw Error();
  const key=await wrapKey(pass,salt);
  const q=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(fileAlgo(iv),key,un64(a.data))));
  const root=un64(q.root);
  if(!hostOK(q.host)||!/^[0-9a-f]{12}$/.test(q.id)||root.length!==32||!q.user||!q.password)throw Error();
  const auth=await crypto.subtle.importKey('raw',root,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const master=await crypto.subtle.importKey('raw',root,'HKDF',false,['deriveKey']);
  if(turn!==generation){root.fill(0);return}
  profile={auth,master,host:q.host,id:q.id,user:q.user,password:q.password};root.fill(0);
  $('file').value='';$('login').hidden=true;$('dash').hidden=false;begin();
 }catch{put('msg','Не удалось открыть профиль. Проверь файл и фразу.')}
 finally{$('pass').value='';$('connect').disabled=false}
};

function lock(){
 ++generation;if(run?.live)finish('exit');
 profile=null;stop();lastBoot=null;$('login').hidden=false;$('dash').hidden=true;put('msg','');$('pass').value='';$('file').value='';
}
$('exit').onclick=()=>{
 if(run&&!run.saved&&!confirm('Сначала лучше скачать CSV. Всё равно закрыть?'))return;
 run=null;$('settings').hidden=false;$('run').hidden=true;lock();
};
window.addEventListener('pagehide',lock);
window.addEventListener('beforeunload',event=>{
 if(run&&!run.saved){event.preventDefault();event.returnValue=true;}
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&run?.live)finish('hidden');
 buttons();
 if(!document.hidden&&active?.ok){
  if(now()-active.fresh>8000)begin();else if(!run)request(active);
 }
});
})();
