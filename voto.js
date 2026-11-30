'use strict';
const el=id=>document.getElementById(id);
const uid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const createNode=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
let selected=[], pollId='', owner='', voter='', pending=false, lastData=null, revision=0, confirmingClose=false;
const messages={CLOSED:'La votazione è chiusa.',TRY_LATER:'Ci sono molte nuove proposte. Riprova fra un minuto.',FULL:'La votazione ha raggiunto il limite di partecipanti.'};
async function rpc(name,body){
  const response=await fetch(LUME_API+'/rest/v1/rpc/lume_dinner_'+name,{method:'POST',headers:{apikey:LUME_PUBLIC_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(!response.ok)throw Error(messages[data?.message]||'Il servizio di voto non è disponibile. Riprova.');
  return data;
}
function keyFor(key){let value=localStorage.getItem(key);if(!uid.test(value||'')){value=crypto.randomUUID();localStorage.setItem(key,value);}return value;}
// Same wording as features/menus/pollModel.js: the link preview is shared by every poll, so the text names the venues.
function inviteText(names,link){const list=names.map(n=>String(n||'').replace(/\s+/g,' ').trim()).filter(Boolean);return ['Dove mangiamo? Votate qui 👇',...(list.length?[list.map(n=>'• '+n).join('\n')]:[]),link].join('\n\n');}
function shareURL(){return location.origin+location.pathname+'#'+pollId;}
const ART=[[/pesce|seafood|fish|frutti di mare|crudo/,'🐟','#1F6F8B'],[/sushi|giappon|japan|ramen|poke/,'🍣','#2F4B8F'],[/cines|chinese|dim sum/,'🥟','#B3261E'],
  [/indian|curry/,'🍛','#C98A1B'],[/thai|vietnam|asiat|asian|corean|korean/,'🍜','#1F7A4D'],[/messican|mexican|tacos|latin/,'🌮','#D2691E'],[/burger|american|fast food/,'🍔','#8C2F3F'],
  [/kebab|turk|libanes|lebanese|greek|grec|araba|falafel/,'🥙','#7A5C2E'],[/steak|griglia|grill|carne|braceria|bbq/,'🥩','#6B2A2A'],[/gelat|ice cream/,'🍨','#1F9AA8'],
  [/panin|sandwich|piadin|toast|focacc/,'🥪','#B07A20'],[/vegan|vegetar|salad|insalat/,'🥗','#3E8E5A']];
// Simulatore 28/11: le foto di repertorio erano identiche su ogni locale e sembravano foto vere del posto.
// Ora un simbolo su colore per ogni tipo di locale, mai una foto che non è di quel locale.
function coverFor(text){
  const t=key(text);
  if(/pizz/.test(t))return {emoji:'🍕',color:'#C0462B'};
  for(const [re,emoji,color] of ART)if(re.test(t))return {emoji,color};
  if(/(caff|colazion|pasticc|bakery|forno|cornett)/.test(t))return {emoji:'🥐',color:'#A0672E'};
  if(/\b(bar|pub|aperitiv|cocktail|vino|enotec|birr)/.test(t))return {emoji:'🍸',color:'#6B3FA0'};
  if(/(italian|trattor|osteria|pasta|emilian|roman|toscan|ligur|piemont|lombard|sicil|napolet|pugli|sard|venet|bolognes)/.test(t))return {emoji:'🍝',color:'#B5651D'};
  return {emoji:'🍽️',color:'#5B4A3F'};
}
function coverNode(text){
  const c=coverFor(text);
  const d=createNode('div',c.emoji,'photo art');d.style.background=c.color;d.setAttribute('aria-hidden','true');return d;
}
// Link alla scheda nella web app: osm-n123 resta com'è, i menù del catalogo diventano menu-<id>.
function appKey(id){const v=String(id||'');return /^osm-[nw]\d{1,19}$/.test(v)?v:/^[a-z0-9][a-z0-9-]{0,79}$/.test(v)?'menu-'+v:'';}
// Prenota su TheFork (affiliazione Awin TheFork Italia 127369: l'id affiliato va messo in AWIN_AFFILIATE).
const AWIN_MERCHANT='127369', AWIN_AFFILIATE='';
const NOT_BOOKABLE=/\b(bar|pub|caff|cafe|coffee|gelat|ice cream|pasticc|bakery|panett|forno|fast food|kebab|paninot|piadin|cornett|colazion)/;
function cityOf(v){const parts=String(v.address||'').split(',').map(x=>x.trim()).filter(Boolean);return parts.length>1?parts[parts.length-1]:'';}
function bookingUrl(v){
  if(!v?.name||NOT_BOOKABLE.test(String(v.detail||'').toLowerCase()))return '';
  const url='https://www.thefork.it/search?queryText='+encodeURIComponent([v.name,cityOf(v)].filter(Boolean).join(' '));
  return /^\d{3,12}$/.test(AWIN_AFFILIATE)?'https://www.awin1.com/cread.php?awinmid='+AWIN_MERCHANT+'&awinaffid='+AWIN_AFFILIATE+'&ued='+encodeURIComponent(url):url;
}
function bookingClick(v){fetch(LUME_API+'/rest/v1/rpc/lume_booking_click',{method:'POST',headers:{apikey:LUME_PUBLIC_KEY,'Content-Type':'application/json'},body:JSON.stringify({place_key:String(v.id||'').slice(0,120),place_name:String(v.name||'').slice(0,160),city:cityOf(v).slice(0,120),source:'thefork',surface:'voto'}),keepalive:true}).catch(()=>{});}
function note(message){el('notice').textContent=message;}
const APP_STORE='https://apps.apple.com/app/id6766882490';
// iPhone, iPad e computer vanno all'App Store; Android (nessuna app per ora) alla guida nel browser.
function appStoreDevice(){const ua=navigator.userAgent||'';return !/Android/i.test(ua);}
// Eventi anonimi su PostHog UE, stesso id delle visite (index.html): nessun cookie, nessun profilo.
function track(name,props){try{fetch('https://eu.i.posthog.com/batch/',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
  body:JSON.stringify({api_key:'phc_Apqm5dffp2idn2RTbJcqpBc5L7oAfGtz7EhjZfwnNYGi',batch:[{event:name,distinct_id:localStorage.getItem('mangiu.analytics.id')||'anonimo',
  properties:{...props,$process_person_profile:false,$lib:'mangiu-sito'}}]})}).catch(()=>{});}catch{}}
const key=t=>String(t||'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
let places=null, place=null, placeVenues=[], activePlace=-1;
const shards=new Map(), LIMIT=40;
async function loadJSON(url){const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('La guida non è disponibile. Riprova.');return r.json();}
function showDraft(){
  el('draftLabel').hidden=!selected.length;
  el('draft').replaceChildren(...selected.map(v=>{const li=createNode('li',v.name),x=createNode('button','✕');x.type='button';x.setAttribute('aria-label','Togli '+v.name);
    x.onclick=()=>{selected=selected.filter(o=>o.id!==v.id);showDraft();renderVenues();};li.append(x);return li;}));
  el('create').disabled=pending||selected.length<2||selected.length>3;
}
function closePlaces(){el('places').hidden=true;el('place').setAttribute('aria-expanded','false');activePlace=-1;}
function suggestPlaces(){
  const k=key(el('place').value);if(!places||k.length<2){closePlaces();return;}
  const starts=[],inside=[];
  for(const p of places.localita){const n=p._k??=key(p[0]);if(n.startsWith(k))starts.push(p);else if(inside.length<8&&n.includes(' '+k))inside.push(p);if(starts.length>=8)break;}
  const found=[...starts,...inside].slice(0,8);
  el('places').replaceChildren(...found.map((p,i)=>{const li=document.createElement('li'),b=createNode('button',p[0]+' ');b.type='button';b.id='place-'+i;b.setAttribute('role','option');
    b.append(createNode('span','('+p[1]+') · '+p[2]+(p[2]===1?' locale':' locali')));b.onclick=()=>choosePlace(p);li.append(b);return li;}));
  if(!found.length)el('places').append(createNode('li','Nessuna località con questo nome.','tiny meta'));
  el('places').hidden=false;el('place').setAttribute('aria-expanded','true');activePlace=-1;
}
async function choosePlace(p){
  closePlaces();place=p;el('place').value=p[0]+' ('+p[1]+')';note('Carico i locali…');
  try{const file='guida/z/'+p[3].toString(16).padStart(2,'0')+'.json';
    if(!shards.has(file))shards.set(file,await loadJSON(file));
    if(place!==p)return;placeVenues=shards.get(file)[p[0]+'|'+p[1]]||[];note('');
  }catch(e){note(e.message||'La guida non è disponibile. Riprova.');return;}
  el('venueBox').hidden=false;el('query').value='';renderVenues();el('query').focus();
}
function asOption(v){
  return {id:v[0],name:v[1],address:[v[3],place[0]].filter(Boolean).join(', ').slice(0,320),detail:[v[2],v[5]?'menu verificato su Mangiù':''].filter(Boolean).join(' · '),destination:v[4]||''};
}
function renderVenues(){
  if(!place)return;const words=key(el('query').value).split(' ').filter(Boolean);
  const hits=placeVenues.filter(v=>{if(!/[a-zà-ÿ]{2}/i.test(v[1]||''))return false;const text=key(v[1]+' '+v[2]+' '+v[3]);return words.every(w=>text.includes(w));});
  el('hint').textContent=!hits.length?'Nessun locale trovato. Prova con un’altra parola.':hits.length>LIMIT?'Ne mostro '+LIMIT+' su '+hits.length+': scrivi il nome per trovare gli altri.':'';
  el('choices').replaceChildren(...hits.slice(0,LIMIT).map(v=>{
    const row=createNode('label','','checkrow'),box=document.createElement('input'),text=createNode('span',v[1]);box.type='checkbox';box.checked=selected.some(o=>o.id===v[0]);
    if(v[5])text.append(' ',createNode('span','· menu verificato','badge'));
    const meta=[v[2],v[3]].filter(Boolean).join(' · ');if(meta)text.append(createNode('small',meta));
    row.append(box,text);
    box.onchange=()=>{if(box.checked&&selected.length>=3){box.checked=false;note('Puoi scegliere fino a tre locali.');return;}
      selected=box.checked?[...selected,asOption(v)]:selected.filter(o=>o.id!==v[0]);note('');showDraft();};
    return row;}));
}
function setup(){
  el('room').hidden=true;el('setup').hidden=false;el('retry').hidden=true;note('');
  const input=location.hash.startsWith('#prepara=')?location.hash.slice(9):'';
  if(input){try{const list=JSON.parse(decodeURIComponent(input));if(!Array.isArray(list)||list.length<2||list.length>3||list.some(v=>!v?.name||!v.id))throw Error();selected=list;el('picker').hidden=true;showDraft();return;}catch{note('La proposta non è leggibile. Puoi crearne una nuova.');}}
  el('picker').hidden=false;showDraft();if(!places)loadJSON('guida/localita.json').then(d=>{places=d;if(document.activeElement===el('place'))suggestPlaces();}).catch(e=>note(e.message));
}
function event(kind){fetch(LUME_API+'/rest/v1/rpc/lume_dinner_event',{method:'POST',headers:{apikey:LUME_PUBLIC_KEY,'Content-Type':'application/json'},body:JSON.stringify({poll_id:pollId,event_kind:kind}),keepalive:true}).catch(()=>{});}
function render(data){
  lastData=data;const total=data.counts.reduce((a,b)=>a+b,0),max=Math.max(...data.counts);
  const leaders=data.options.filter((_,i)=>total&&data.counts[i]===max);
  el('title').textContent=data.closed?'Il risultato':'Dove mangiamo?';
  const head=data.closed?'Votazione chiusa':data.myChoice==null?'Tocca il posto che preferisci':'Hai votato. Puoi cambiare fino alla chiusura';
  const lead=leaders.length===1?(data.closed?'Ha vinto ':'In testa: ')+leaders[0].name:leaders.length>1?'Pari: '+leaders.map(v=>v.name).join(' e '):'';
  el('summary').replaceChildren(head+' · ',createNode('b',total===1?'1 voto':total+' voti'),lead?' · '+lead:'');
  el('options').replaceChildren();
  data.options.forEach((v,i)=>{
    const mine=data.myChoice===i, card=createNode('article','','opt'+(mine?' mine':'')+(total&&data.counts[i]===max&&(data.closed||leaders.length===1)?' lead':''));
    const pick=createNode('button','','pick');pick.type='button';
    const parts=String(v.detail||'').split(' · ').map(x=>x.trim()).filter(Boolean);
    const fair=parts.filter(x=>/^(Prezzo onesto|Prezzi nella media|Caro per )/.test(x)), price=parts.filter(x=>/^Sui .+ a piatto$/.test(x));
    const kind=parts.filter(x=>!fair.includes(x)&&!price.includes(x));
    const img=coverNode(v.name+' '+v.detail);
    const body=createNode('div','','body');body.append(createNode('p',v.name,'name'));
    if(kind.length)body.append(createNode('p',kind.join(' · '),'line1'));
    if(v.address)body.append(createNode('p',v.address,'addr'));
    if(fair.length||price.length){const pills=createNode('div','','pills');price.forEach(x=>pills.append(createNode('span',x.replace(/^Sui /,'~ '),'pill')));fair.forEach(x=>pills.append(createNode('span',x,'pill'+(x==='Prezzo onesto'?' good':''))));body.append(pills);}
    pick.append(img,body,createNode('span',mine?'✓':'','check'));
    pick.disabled=data.closed||pending||voter==='';
    pick.setAttribute('aria-label',(mine?'Hai votato ':'Vota ')+v.name);
    if(!data.closed&&!mine)pick.onclick=()=>act(async()=>{render(await rpc('vote',{poll_id:pollId,voter_key:voter,picked:i}));if(navigator.vibrate)navigator.vibrate(12);});
    const tally=createNode('div','','tally'),bar=createNode('div','','bar'),fill=createNode('i','');fill.style.width=(total?100*data.counts[i]/total:0)+'%';bar.append(fill);
    tally.append(bar,createNode('span',data.counts[i]+(data.counts[i]===1?' voto':' voti'),'count'));
    const links=createNode('div','','links'),key=appKey(v.id);
    if(key){const m=createNode('a',/Sui .+ a piatto|·.+€/.test(v.detail||'')?'Menù e prezzi':'Scheda del locale','menu');m.href='app.html#locale/'+key;links.append(m);}
    const map=createNode('a','Indicazioni');map.href='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(v.destination||[v.name,v.address].filter(Boolean).join(', '));map.onclick=()=>event('directions');map.target='_blank';map.rel='noopener noreferrer';links.append(map);
    // Sul locale in testa (o vincitore): Prenota. Stessa logica dell'app, features/discovery/booking.js.
    const winner=total&&data.counts[i]===max&&(data.closed||leaders.length===1);
    const book=winner?bookingUrl(v):'';
    if(book){const b=createNode('a','Prenota','book');b.href=book;b.target='_blank';b.rel='noopener';b.onclick=()=>bookingClick(v);links.prepend(b);}
    card.append(pick,tally,links);el('options').append(card);
  });
  el('until').textContent=data.closed?'I risultati restano consultabili per 30 giorni dalla creazione.':'Si chiude il '+new Date(data.endsAt).toLocaleString('it-IT',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})+'.';
  el('close').hidden=!owner||data.closed;el('cancelClose').hidden=!confirmingClose||data.closed;el('close').textContent=confirmingClose?'Conferma chiusura':'Chiudi la votazione';el('credit').hidden=!data.options.some(v=>/^osm[-:]/.test(v.id));
  // Dopo il voto (o a voto chiuso) chi è arrivato dal link vede Mangiù e un solo pulsante: su iPhone e computer
  // l'App Store, su Android (app non ancora disponibile) la guida nel browser vicino ai locali votati.
  const voted=data.myChoice!=null||data.closed, store=appStoreDevice();el('join').hidden=!!owner||!voted;
  const spot=[data.options[data.myChoice],...data.options].find(v=>/^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?$/.test(v?.destination||''));
  const get=el('getApp');
  if(store){get.href=APP_STORE;get.textContent='Scarica Mangiù';get.target='_blank';}
  else{get.href='app.html#valuta'+(spot?'/'+spot.destination.split(',').map(n=>(+n).toFixed(5)).join(','):'');get.textContent='Apri Mangiù';get.removeAttribute('target');}
  get.onclick=()=>track('voto_scarica_app',{verso:store?'app_store':'web'});
  // Un voto firmato propone di seguire chi l'ha mandato: così un voto diventa un amico su Mangiù.
  const host=data.host&&uid.test(data.host.id||'')?data.host:null;
  el('hostLink').hidden=!host||!!owner||!voted;
  if(host){el('hostLink').textContent='Segui '+host.nome+' su Mangiù';el('hostLink').href='app.html#profilo/'+host.id;el('hostLink').onclick=()=>track('voto_segui_host',{});}
  el('whatsapp').href='https://wa.me/?text='+encodeURIComponent(inviteText(data.options.map(v=>[v.name,v.address].filter(Boolean).join(' · ')),shareURL()));
}
async function refresh(){
  const seq=++revision;const data=await rpc('status',{poll_id:pollId,voter_key:voter||null});
  if(seq!==revision||pending)return;if(!data)throw Error('Questa proposta è scaduta o il link è incompleto.');
  el('retry').hidden=true;render(data);
}
async function act(fn){
  if(pending)return;pending=true;revision++;if(lastData)render(lastData);showDraft();note('');
  try{await fn();}catch(e){note(e.message||'Operazione non riuscita. Riprova.');}finally{pending=false;if(lastData)render(lastData);showDraft();}
}
async function openRoom(){
  pollId=location.hash.slice(1);el('setup').hidden=true;el('room').hidden=false;el('close').hidden=true;
  try{voter=keyFor('lume.voter.'+pollId);owner=localStorage.getItem('lume.owner.'+pollId)||'';}catch{voter='';owner='';}
  note(voter?'':'Per registrare il voto, consenti i dati locali in questo browser.');
  try{await refresh();if(!owner&&lastData)event('received');}catch(e){note(e.message);el('retry').hidden=false;}
}
function route(){confirmingClose=false;revision++;lastData=null;el('link').hidden=true;if(uid.test(location.hash.slice(1)))openRoom();else setup();}
el('place').oninput=()=>{place=null;el('venueBox').hidden=true;suggestPlaces();};
el('place').onkeydown=e=>{const items=[...el('places').querySelectorAll('button')];if(el('places').hidden||!items.length)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();activePlace=(activePlace+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items.forEach((b,i)=>b.setAttribute('aria-selected',i===activePlace));el('place').setAttribute('aria-activedescendant',items[activePlace].id);}
  else if(e.key==='Enter'){e.preventDefault();(items[activePlace]||items[0]).click();}else if(e.key==='Escape')closePlaces();};
el('query').oninput=renderVenues;
el('create').onclick=()=>act(async()=>{
  const draft=JSON.stringify(selected);const last=JSON.parse(localStorage.getItem('lume.dinner.draft')||'null');
  const secret=last?.draft===draft&&uid.test(last.secret)?last.secret:crypto.randomUUID();
  localStorage.setItem('lume.dinner.draft',JSON.stringify({draft,secret}));
  const id=await rpc('create',{owner_key:secret,venues:selected});if(!uid.test(id))throw Error('Link non disponibile. Riprova.');
  localStorage.setItem('lume.owner.'+id,secret);localStorage.removeItem('lume.dinner.draft');
  location.hash=id;
});
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(shareURL());note('Link copiato.');}catch{el('link').hidden=false;el('link').value=shareURL();el('link').select();}};
el('cancelClose').onclick=()=>{confirmingClose=false;render(lastData);note('');};
el('close').onclick=()=>act(async()=>{if(!confirmingClose){confirmingClose=true;note('Conferma per rendere definitivo il risultato.');return;}
  if(!await rpc('close',{poll_id:pollId,owner_key:owner}))throw Error('Può chiudere solo chi ha creato la votazione.');
  render(await rpc('status',{poll_id:pollId,voter_key:voter}));});
el('retry').onclick=openRoom;window.addEventListener('hashchange',route);
setInterval(()=>{if(pollId&&!pending&&!document.hidden&&lastData&&!lastData.closed)refresh().catch(()=>note('Aggiornamento in attesa. Controlla la connessione.'));},8000);
route();
