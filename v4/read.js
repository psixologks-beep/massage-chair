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
const controls=[...document.querySelectorAll('#controls button')];
const dots=[...document.querySelectorAll('.dots i')];
const labels=['0 · Все зоны выключены','1 · Спинка','2 · Спинка и сиденье','3 · Все зоны','Ручной выбор зон'];
const messages=['Готово','Сначала включи кресло.','Состояние изменилось или устарело. Проверь показания.','Проверь команду.','Ошибка управления реле.','Отпусти все кнопки на макете.'];
function enable(s){
 controls.forEach(x=>x.disabled=true);$('read').disabled=true;
 if(!s||s!==active||!s.ok||s.pending||document.hidden||!s.data)return;
 $('read').disabled=false;
 if(s.data[22]!==2||performance.now()-s.fresh>4000)return;
 $('power').disabled=false;
 if(!s.data[13])return;
 for(let i=0;i<3;i++){
   const lit=!!(s.data[14]&(1<<i));
   $('on'+i).disabled=lit;$('off'+i).disabled=!lit;
 }
 $('mode').disabled=false;$('up').disabled=s.data[16]>=3;$('down').disabled=s.data[16]<=1;
}
function paint(d){
 const on=!!d[13];
 put('powerState',(d[22]&1)?'Ошибка':on?'Включено':'Выключено',on);
 put('power',on?'Выключить кресло':'Включить кресло');
 for(let i=0;i<3;i++){
   const lit=!!(d[14]&(1<<i));
   put('z'+i,lit?'Вкл':'Выкл',lit);
   dots[i].classList.toggle('lit',i<d[16]);
 }
 put('preset',labels[d[15]]);put('level',d[16]+' из 3');
 put('rev',String(num(d,18)));put('src',['Запуск','SW1','SW2','SW3','Сайт'][d[23]]);
}
const wipe=()=>{
 enable(null);put('power','Ожидание данных');dots.forEach(x=>x.classList.remove('lit'));
 for(const id of ['z0','z1','z2','powerState','preset','level','rev','src'])put(id,'—');
 for(const id of ['number','rtt','uptime','heap','low','keys','when'])put(id,'—');
 for(let i=0;i<3;i++)$('k'+i).classList.remove('on');
 $('read').disabled=true;
};
function render(s,d){
 const t=num(d);
 if(s.data&&num(d,18)<num(s.data,18))return;
 if(s.up!==undefined && ((t-s.up)>>>0)>=0x80000000)return;
 s.up=t;s.fresh=performance.now();s.data=d;paint(d);enable(s);
 const sec=Math.floor(t/1000);
 put('uptime',[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(v=>String(v).padStart(2,'0')).join(':'));
 put('heap',num(d,4).toLocaleString('ru')+' Б');
 put('low',num(d,8).toLocaleString('ru')+' Б');
 put('when',new Date().toLocaleTimeString('ru'));
 const pressed=[];
 for(let i=0;i<3;i++){
   const on=!!(d[12]&(1<<i));
   $('k'+i).classList.toggle('on',on);
   if(on)pressed.push('SW'+(i+1));
 }
 put('keys',pressed.length?(pressed.length===1?'Нажата ':'Нажаты ')+pressed.join(', '):'Все кнопки отпущены');
}
let active=null,profile=null,again;
function stop(){
 const s=active;active=null;clearTimeout(again);wipe();
 if(s){clearTimeout(s.wait);clearInterval(s.poll);clearInterval(s.hello);if(s.c)s.c.end(true)}
}
function retry(s,why){
 if(active!==s)return;
 stop();put("broker","Отключён");put('esp','Нет подтверждения');put("msg",why+" Повтор через 2 с.");
 again=setTimeout(begin,2000);
}
function publish(s,name,data){
 if(active!==s||!s.c.connected)return;
 s.c.publish(s.path+name,data,{qos:0,retain:false},err=>{if(err)retry(s,"Ошибка отправки.")});
}
async function request(s,op=0,value=0){
 if(!s||s!==active||!s.keys||s.pending)return;
 if(s.n===0xffffffff)return retry(s,"Обновление сеанса.");
 $('read').disabled=true;
 const token=randomBytes(16),n=++s.n,h=join(prefix(3),s.salt,seq(n));
 const x=s.data;
 if(op && (!s.ok||!x||performance.now()-s.fresh>4000||document.hidden)){enable(s);return;}
 const body=join(token,[op,value],seq(x?num(x,18):0),seq(x?num(x):0));
 const p=s.pending={token,n,op};enable(s);
 if(op)put('msg','Ожидаем подтверждения ESP32…');
 try{
  const c=await crypto.subtle.encrypt(algorithm(3,n,h),s.keys[3],body);
  if(active!==s)return;
  const bytes=join(h,new Uint8Array(c));
  s.wait=setTimeout(()=>retry(s,"Нет ответа ESP32 за 5 с."),5000);
  p.start=performance.now();publish(s,'cmd',bytes);
 }catch{retry(s,"Ошибка шифрования запроса.")}
}
async function accept(s,topic,b){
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
   s.keys=keys;clearTimeout(s.wait);put('esp','Проверяем ответ');
   await request(s);return;
 }
 if(!s.keys||!((k===4&&b.length===97&&topic===s.path+'ack')||
     (k===5&&b.length===81&&topic===s.path+'state'))||!same(s.salt,b.subarray(5,37)))return;
 const n=num(b,37),p=s.pending;
 if(!n||(k===4?(!p||p.n!==n||p.start===undefined):(!s.ok||n<=s.state)))return;
 let d;
 try{d=new Uint8Array(await crypto.subtle.decrypt(algorithm(k,n,b.subarray(0,41)),s.keys[k],b.subarray(41)))}
 catch{return}
 const data=k===5?d:d.subarray(16);
 if(active!==s||data.length!==24||data[12]>7||data[13]>1||data[14]>7||
    data[15]>4||data[16]<1||data[16]>3||data[17]>5||data[22]>3||data[23]>4)return;
 if(k===5){
   if(n<=s.state)return;
   s.state=n;render(s,d);
   if(s.data[22]&1)put('msg',messages[4]);
   else if(s.data[22]===2 && $('msg').textContent===messages[5])put('msg','Пульт готов.',true);
   return;
 }
 if(s.pending!==p||!same(p.token,d.subarray(0,16)))return;
 const finish=performance.now();
 if(finish-p.start>5000)return retry(s,"Запоздалый ответ.");
 s.pending=null;clearTimeout(s.wait);s.ok=true;s.last=finish;
 put('esp','Ответ проверен',true);put('number','№ '+n);put('rtt',(finish-p.start).toFixed(1).replace('.',',')+' мс');
 render(s,data);enable(s);
 const rc=data[17];
 if(s.data[22]&1)put('msg',messages[4]);
 else if(!(s.data[22]&2))put('msg',messages[5]);
 else if(rc)put('msg',messages[rc]);
 else put('msg',p.op?'Команда подтверждена ESP32.':'Защищённое соединение · AES-256-GCM',true);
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
  const fail=()=>retry(s,"Проверь интернет, адрес кластера, порт WSS и доступ сайта.");
  c.on('error',fail);c.on('close',fail);
  s.wait=setTimeout(fail,16000);
  c.on('message',(topic,p,packet)=>{
    if(!packet.retain&&packet.qos===0&&p.length<=97&&active===s)
      accept(s,topic,new Uint8Array(p)).catch(()=>retry(s,'Ошибка обработки сообщения.'));
  });
  c.on('connect',()=>{
   if(active!==s)return;
   c.subscribe(['proof','ack','state'].map(t=>s.path+t),{qos:0},(err,a)=>{
    if(active!==s)return;
    if(err||a?.length!==3||a.some(x=>x.qos!==0))return retry(s,'Подписка отклонена.');
    clearTimeout(s.wait);put('broker','Подключён',true);put('esp','Ожидание платы');
    s.wait=setTimeout(()=>retry(s,'Плата не подтвердила сеанс. Проверь её подключение и пару файлов.'),30000);
    const hello=join(first,new Uint8Array(mac));
    s.hello=setInterval(()=>{if(active===s&&!s.salt)publish(s,'open',hello)},2000);
    publish(s,'open',hello);
    s.poll=setInterval(()=>{
      if(active!==s||!s.ok)return;
      const t=performance.now();
      if(t-s.fresh>4000)enable(s);
      if(t-s.fresh>8000)return retry(s,'Данные устарели.');
      if(t-s.last>=20000)request(s);
    },500);
   });
  });
 }catch{retry(s,'Не удалось запустить MQTT. Проверь файлы сайта.')}
}
$('connect').onclick=async()=>{
 if(!window.isSecureContext||!crypto.subtle||typeof mqtt==='undefined')
   return put('msg','Открой index.html из распакованной папки в Edge или Chrome.');
 const f=$('file').files[0],pass=$('pass').value;
 if(!f||!f.name.endsWith('.profile')||f.size>4096||!pass)return put('msg','Выбери файл .profile и введи фразу.');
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
  profile={auth,master,host:q.host,id:q.id,user:q.user,password:q.password};root.fill(0);
  $('file').value='';$('login').hidden=true;$('dash').hidden=false;begin();
 }catch{put('msg','Не удалось открыть профиль. Проверь файл и фразу.')}
 finally{$('pass').value='';$('connect').disabled=false}
};
$('read').onclick=()=>request(active);
let nextPress=0;
function send(op,value){
 const now=performance.now();
 if(!active?.data||active.pending||now<nextPress)return;
 nextPress=now+450;
 request(active,op,value);
}
$('power').onclick=()=>send(1,active.data[13]?0:1);
$('mode').onclick=()=>send(5,(active.data[15]+1)%4);
$('up').onclick=()=>send(6,active.data[16]+1);
$('down').onclick=()=>send(6,active.data[16]-1);
for(let i=0;i<3;i++){
 $('on'+i).onclick=()=>send(2+i,1);
 $('off'+i).onclick=()=>send(2+i,0);
}
function lock(){profile=null;stop();$('login').hidden=false;$('dash').hidden=true;put('msg','');$('pass').value='';$('file').value=''}
$('exit').onclick=lock;window.addEventListener('pagehide',lock);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)enable(null);
 if(!document.hidden&&active?.ok){
  if(performance.now()-active.fresh>8000)begin();else request(active);
 }
});
})();
