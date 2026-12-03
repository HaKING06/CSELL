const DB_NAME = 'csell-local-v1';
const DB_VERSION = 1;
const APP_VERSION = '1.2.1';
const MAX_LOCK_HOURS = 169;
const API_ROOT = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en';
const CATALOG_FILES = {
  skin: 'skins_not_grouped.json', agent: 'agents.json', case: 'crates.json', sticker: 'stickers.json',
  sticker_slab: 'sticker_slabs.json', charm: 'keychains.json', music_kit: 'music_kits.json',
  patch: 'patches.json', graffiti: 'graffiti.json', collectible: 'collectibles.json', key: 'keys.json'
};
const LABELS = {
  skin:'Skin', agent:'Ajan', case:'Kasa & kapsül', sticker:'Sticker', sticker_slab:'Sticker Slab',
  charm:'Charm', music_kit:'Müzik kiti', patch:'Patch', graffiti:'Graffiti', collectible:'Koleksiyon ürünü', key:'Kasa anahtarı', other:'Diğer'
};
const PILL_CATEGORIES = ['skin','case','agent','sticker','sticker_slab','charm','music_kit','patch','graffiti','collectible','key'];
const state = { db:null, trades:[], settings:{ feeRate:2, feeFixed:0, lockHours:168, nextId:1 }, catalog:new Map(), catalogPromises:new Map(), catalogUpdated:new Map(), activePage:'dashboard', queueTab:null, queueItems:[], editor:{ recordId:null, category:'skin', main:null, charm:null, slab:null, extras:[], selectedItem:null }, detailId:null, filters:{ search:'',status:'all',type:'all',wear:'all',from:'',to:'',sort:'date-desc' } };
const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
const locale = () => window.CSELL_I18N?.locale?.() || 'tr-TR';

function openDb(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,DB_VERSION);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('trades'))db.createObjectStore('trades',{keyPath:'id'});
      if(!db.objectStoreNames.contains('settings'))db.createObjectStore('settings',{keyPath:'key'});
      if(!db.objectStoreNames.contains('catalog'))db.createObjectStore('catalog',{keyPath:'key'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
function dbRequest(store,method,value){
  return new Promise((resolve,reject)=>{
    const tx=state.db.transaction(store,method==='getAll'||method==='get'?'readonly':'readwrite');
    const objectStore=tx.objectStore(store);
    let req;
    if(method==='getAll')req=objectStore.getAll();
    else if(method==='get')req=objectStore.get(value);
    else if(method==='delete')req=objectStore.delete(value);
    else if(method==='clear')req=objectStore.clear();
    else req=objectStore.put(value);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
function createTrade(record){
  return new Promise((resolve,reject)=>{
    const tx=state.db.transaction(['trades','settings'],'readwrite');
    const settings=tx.objectStore('settings');
    const request=settings.get('app');
    let nextId;
    request.onsuccess=()=>{
      const saved=request.result?.value||state.settings;
      const sequence=Number(saved.nextId)||1;
      nextId=sequence+1;
      record.id='C-'+String(sequence).padStart(6,'0');
      tx.objectStore('trades').add(record);
      settings.put({key:'app',value:{...saved,nextId}});
    };
    tx.oncomplete=()=>{state.settings.nextId=nextId;resolve()};
    tx.onabort=()=>reject(tx.error);
  });
}
const money=(value)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}).format((Number(value)||0)/100);
const cents=(value)=>Math.round((Number.parseFloat(value)||0)*100);
const clampLockHours=(value)=>Math.min(MAX_LOCK_HOURS,Math.max(0,Math.round(Number(value)||0)));
const recordLockHours=(record)=>clampLockHours(record.lockHours??((Number(record.lockDays)||0)*24));
function setLockInputs(daysInput,hoursInput,totalHours){const hours=clampLockHours(totalHours);daysInput.value=Math.floor(hours/24);hoursInput.value=hours%24}
const feeCents=(gross,settings=state.settings)=>gross>0?Math.max(1,Math.ceil(gross*(Number(settings.feeRate)||0)/100))+Math.round(Number(settings.feeFixed)||0):0;
const netCents=(gross,settings=state.settings)=>Math.max(0,gross-feeCents(gross,settings));
const escapeHtml=(value)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function safeUrl(value){try{const u=new URL(value,location.href);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
function itemName(item){return item?.market_hash_name||item?.name||'İsimsiz item'}
function itemImage(item){const url=item?.image||item?.icon_url||item?.icon_url_large;return url?safeUrl(url):''}
function rarityColor(item){const color=item?.rarity?.color||'';return /^#[0-9a-f]{6}$/i.test(color)?color:'#75918b'}
function categoryName(category){const label=LABELS[category]||LABELS.other;return window.CSELL_I18N?.translate?.(label)||label}
function itemSearchLabel(category){if(window.CSELL_LANGUAGE!=='en')return `${categoryName(category)} ara`;return ({skin:'Search skins',case:'Search cases and capsules',agent:'Search agents',sticker:'Search stickers',sticker_slab:'Search sticker slabs',charm:'Search charms',music_kit:'Search music kits',patch:'Search patches',graffiti:'Search graffiti',collectible:'Search collectibles',key:'Search case keys'})[category]||`Search ${categoryName(category)}`}
function localDateTime(value){const d=value instanceof Date?value:new Date(value);if(Number.isNaN(d.getTime()))return '—';return new Intl.DateTimeFormat(locale(),{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d)}
function shortDate(value){const d=value instanceof Date?value:new Date(value);if(Number.isNaN(d.getTime()))return '—';return new Intl.DateTimeFormat(locale(),{day:'2-digit',month:'short',year:'numeric'}).format(d)}
function localInputValue(date=new Date()){
  const offset=date.getTimezoneOffset();
  return new Date(date.getTime()-offset*60000).toISOString().slice(0,16);
}
function selectedImage(item,className='item-thumb'){
  const src=itemImage(item),alt=itemName(item);
  return `<span class="${className}">${src?`<img loading="lazy" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`:'<span class="item-thumb-fallback">◈</span>'}</span>`;
}
function updateImageFallbacks(root=document){
  $$('img',root).forEach(img=>{if(img.dataset.fallbackBound)return;img.dataset.fallbackBound='1';img.addEventListener('error',()=>{const parent=img.parentElement;img.remove();if(parent&&!parent.textContent.trim())parent.textContent='◈';},{once:true})})
}
function saleLines(recordOrEditor=state.editor,actual=false){
  const lines=[];
  const add=(key,item,raw,kind)=>{if(item){const gross=typeof raw==='number'?Math.round(raw):cents(raw);lines.push({key,item,name:itemName(item),category:item.category||kind||'other',gross,kind})}};
  if(recordOrEditor?.main){
    const e=recordOrEditor;
    const actualMap=actual?(e.actualPrices||{}):null;
    add('main',e.main,actualMap?.main??e.mainSale,'main');
    if(e.charm)add('charm',e.charm,actualMap?.charm??e.charmSale,'charm');
    if(e.slab)add('slab',e.slab,actualMap?.slab??e.slabSale,'sticker_slab');
    (e.extras||[]).forEach(extra=>add(extra.lineId||extra.id,extra.item||extra,actualMap?.[extra.lineId||extra.id]??extra.sale,'extra'));
  }
  return lines;
}
function totalsFor(record,actual=false){
  const lines=saleLines(record,actual);
  const gross=lines.reduce((sum,line)=>sum+line.gross,0);
  const net=lines.reduce((sum,line)=>sum+netCents(line.gross,(actual&&record.saleFees)||state.settings),0);
  const cost=Number(record.buyCents)||0;
  return {gross,net,fees:gross-net,profit:net-cost,lines};
}
function unlockAt(record){return new Date(new Date(record.boughtAt).getTime()+recordLockHours(record)*3600000)}
function isReady(record,now=Date.now()){return unlockAt(record).getTime()<=now}
function realizedProfit(record){return record.soldAt?totalsFor(record,true).profit:0}
function plannedProfit(record){return record.soldAt?0:totalsFor(record,false).profit}
function returnOnCost(record,profit){
  return Number(record.buyCents)>0?profit/Number(record.buyCents):null;
}
function saleMinutes(record){
  if(!record.soldAt||!record.boughtAt)return null;
  const elapsed=Date.parse(record.soldAt)-Date.parse(record.boughtAt);
  return Number.isFinite(elapsed)&&elapsed>=0?Math.floor(elapsed/60000):null;
}
function saleDuration(record){
  const minutes=saleMinutes(record);
  if(minutes===null)return '';
  const unit=new Intl.NumberFormat(locale(),{style:'unit',unit:minutes>=60?'hour':'minute',unitDisplay:'short'});
  if(minutes<60)return unit.format(minutes);
  const hours=Math.floor(minutes/60);
  if(hours<24)return unit.format(hours);
  const days=new Intl.NumberFormat(locale(),{style:'unit',unit:'day',unitDisplay:'short'}).format(Math.floor(hours/24));
  return hours%24?days+' '+unit.format(hours%24):days;
}
function profitRate(record,profit){
  const rate=returnOnCost(record,profit);
  return rate===null?'':new Intl.NumberFormat(locale(),{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:2}).format(rate);
}
function profitMarkup(record,profit){
  const rate=profitRate(record,profit);
  return (record.soldAt?'':'~')+money(profit)+(rate?'<small class="trade-metric">'+rate+'</small>':'');
}
function saleStatusMarkup(record){
  const duration=saleDuration(record);
  return statusMarkup(record)+(duration?'<small class="trade-metric">'+duration+'</small>':'');
}
function toast(message,type='success'){
  const node=document.createElement('div');node.className=`toast${type==='error'?' error':''}`;node.innerHTML=`<span>${type==='error'?'!':'✓'}</span><span>${escapeHtml(message)}</span>`;
  $('#toast-region').append(node);setTimeout(()=>node.remove(),3600)
}

function setCatalogStatus(kind,text){
  const el=$('#catalog-state');el.className=`catalog-state ${kind==='loading'?'loading':kind==='error'?'error':''}`;el.lastElementChild.textContent=text;
  const settings=$('#settings-catalog-status');if(settings)settings.textContent=kind==='ready'?'Güncel ve önbelleğe alınmış':kind==='loading'?'Yükleniyor…':'Çevrimdışı';
}
async function ensureCatalog(category,force=false){
  if(!CATALOG_FILES[category])return [];
  const memoryAge=Date.now()-(state.catalogUpdated.get(category)||0);
  if(!force&&state.catalog.has(category)&&memoryAge<6*3600000)return state.catalog.get(category);
  if(memoryAge>=6*3600000)state.catalog.delete(category);
  if(!force&&state.catalogPromises.has(category))return state.catalogPromises.get(category);
  let staleItems=null;
  const promise=(async()=>{
    setCatalogStatus('loading','Katalog yükleniyor');
    if(!force){
      try{const saved=await dbRequest('catalog','get',category);if(saved?.items?.length){staleItems=saved.items;const age=Date.now()-new Date(saved.updatedAt||0).getTime();if(age<24*3600000){state.catalog.set(category,saved.items);state.catalogUpdated.set(category,Date.now());setCatalogStatus('ready','Katalog hazır');return saved.items}}}catch{}
    }
    const local=await fetch(`./data/catalog/${encodeURIComponent(category)}.json`,{cache:force?'reload':'no-cache'}).catch(()=>null);
    if(local?.ok){
      try{const bundle=await local.json();const list=Array.isArray(bundle)?bundle:bundle.items;if(Array.isArray(list)&&list.length){const items=list.map(item=>({...item,category:item.category||category}));state.catalog.set(category,items);state.catalogUpdated.set(category,Date.now());await dbRequest('catalog','put',{key:category,items,updatedAt:new Date().toISOString()});setCatalogStatus('ready','Katalog hazır');return items}}catch{}
    }
    const response=await fetch(`${API_ROOT}/${CATALOG_FILES[category]}`,{mode:'cors',cache:force?'reload':'no-cache',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error(`Katalog yanıtı: ${response.status}`);
    const source=await response.json();
    const items=(Array.isArray(source)?source:[]).map(item=>({...item,category}));
    state.catalog.set(category,items);state.catalogUpdated.set(category,Date.now());
    await dbRequest('catalog','put',{key:category,items,updatedAt:new Date().toISOString()});
    setCatalogStatus('ready','Katalog güncel');return items;
  })().catch(error=>{
    const cached=state.catalog.get(category)||staleItems;
    setCatalogStatus('error','Katalog çevrimdışı');
    console.warn(`CSELL catalog ${category}:`,error);
    if(cached){state.catalog.set(category,cached);state.catalogUpdated.set(category,Date.now())}
    if(cached)return cached;
    return [];
  }).finally(()=>state.catalogPromises.delete(category));
  state.catalogPromises.set(category,promise);return promise;
}

function navigate(page){
  const key=page||'dashboard';if(!$(`#page-${key}`))return;
  state.activePage=key;$$('.page').forEach(node=>node.classList.toggle('active',node.id===`page-${key}`));
  $$('.nav-link').forEach(node=>node.classList.toggle('active',node.dataset.page===key));
  const label={dashboard:'Genel bakış',history:'Geçmiş kayıtlar',reports:'Raporlar',settings:'Ayarlar'}[key]||'Genel bakış';$('#current-section').textContent=label;
  $('#sidebar').classList.remove('mobile-open');$('#mobile-scrim').classList.remove('open');
  if(key==='history')renderHistory();if(key==='reports')renderReports();if(key==='settings')renderSettings();
  window.scrollTo({top:0,behavior:'smooth'});
}
function getRecordStatus(record){if(record.soldAt)return 'sold';return isReady(record)?'ready':'active'}
function itemWear(item){if(item?.wear?.name)return item.wear.name;if(typeof item?.wear==='string')return item.wear;const match=itemName(item).match(/\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)/i);return match?match[1]:''}
function statusMarkup(record){const status=getRecordStatus(record);if(status==='sold')return '<span class="status-badge status-sold">Satıldı</span>';if(status==='ready')return '<span class="status-badge status-ready">Satışa hazır</span>';return '<span class="status-badge status-active">Trade kilitli</span>'}
function recordMainItem(record){return record.main||{name:record.name,category:record.category,image:record.image}}
function itemCell(record,small=false){
  const main=recordMainItem(record),lineNames=[];
  if(record.charm)lineNames.push('Charm');if(record.slab)lineNames.push('Sticker Slab');for(const extra of record.extras||[])lineNames.push(categoryName(extra.item?.category||extra.category));
  const item=main||{},name=itemName(item),wear=item.wear?.name||item.wear||'';
  const thumb=selectedImage(item,`item-thumb${small?' compact-thumb':''}`);
  return `<div class="item-cell">${thumb}<span class="item-copy"><strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong><small><i class="rarity-dot" style="background:${escapeHtml(rarityColor(item))}"></i>${escapeHtml(categoryName(item.category||record.category))}${wear?` · ${escapeHtml(wear)}`:''}${lineNames.length?` · +${lineNames.length} item`:''}</small></span></div>`;
}
function renderDashboard(){
  const now=new Date(),month=now.getMonth(),year=now.getFullYear();
  const sold=state.trades.filter(t=>t.soldAt),active=state.trades.filter(t=>!t.soldAt);
  const total= sold.reduce((sum,t)=>sum+realizedProfit(t),0);
  const monthTrades=sold.filter(t=>{const d=new Date(t.soldAt);return d.getMonth()===month&&d.getFullYear()===year});
  const monthProfit=monthTrades.reduce((sum,t)=>sum+realizedProfit(t),0);
  const invested=active.reduce((sum,t)=>sum+(Number(t.buyCents)||0),0);
  const spent=state.trades.reduce((sum,t)=>sum+(Number(t.buyCents)||0),0);
  const forecast=active.reduce((sum,t)=>sum+plannedProfit(t),0);
  $('#metric-total-profit').textContent=money(total);$('#metric-month-profit').textContent=money(monthProfit);
  $('#metric-invested').textContent=money(invested);$('#metric-total-spent').textContent=money(spent);$('#metric-forecast').textContent=money(forecast);
  $('#month-trades').textContent=`${monthTrades.length} satış`;
  $('#spent-count').textContent=`${state.trades.length} alış`;
  $('#month-label').textContent=new Intl.DateTimeFormat(locale(),{month:'long'}).format(now);
  $('#active-count').textContent=`${active.length} aktif kayıt`;
  $('#today-label').textContent=new Intl.DateTimeFormat(locale(),{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
  $('#nav-trade-count').textContent=String(state.trades.length);
  $('#year-now').textContent=String(year);
  const tbody=$('#recent-body');const sorted=[...state.trades].sort((a,b)=>new Date(b.updatedAt||b.boughtAt)-new Date(a.updatedAt||a.boughtAt)).slice(0,5);
  tbody.innerHTML=sorted.map(record=>{
    const profit=record.soldAt?realizedProfit(record):plannedProfit(record);
    const when=record.soldAt?record.soldAt:record.boughtAt;
    return `<tr data-record="${escapeHtml(record.id)}"><td>${itemCell(record)}</td><td><span class="date-cell">${escapeHtml(shortDate(when))}<small>${escapeHtml(new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(when)))}</small></span></td><td class="money">${money(record.buyCents)}</td><td class="money ${profit>=0?'money-positive':'money-negative'}">${profitMarkup(record,profit)}</td><td>${saleStatusMarkup(record)}</td><td><button class="row-action" data-action="detail" data-id="${escapeHtml(record.id)}" title="İşlem ayrıntısı" aria-label="İşlem ayrıntısı">↗</button></td></tr>`
  }).join('');
  $('#dashboard-empty').hidden=state.trades.length!==0;
  $('#recent-body').closest('.table-wrap').hidden=state.trades.length===0;
  renderTradeQueue();renderProfitChart();updateImageFallbacks();
}
function countdown(target){
  const ms=new Date(target).getTime()-Date.now();if(ms<=0)return 'Açıldı';
  const d=Math.floor(ms/86400000),h=Math.floor((ms%86400000)/3600000),m=Math.floor((ms%3600000)/60000);
  if(window.CSELL_LANGUAGE==='en')return d>0?`${d}d ${String(h).padStart(2,'0')}h`:`${String(h).padStart(2,'0')}h ${String(m).padStart(2,'0')}m`;
  return d>0?`${d}g ${String(h).padStart(2,'0')}s`:`${String(h).padStart(2,'0')}s ${String(m).padStart(2,'0')}d`;
}
function renderTradeQueue(){
  const ready=state.trades.filter(t=>!t.soldAt&&isReady(t)).sort((a,b)=>unlockAt(b)-unlockAt(a));
  const locked=state.trades.filter(t=>!t.soldAt&&!isReady(t)).sort((a,b)=>unlockAt(a)-unlockAt(b));
  $('#ready-count').textContent=String(ready.length);$('#locked-count').textContent=String(locked.length);
  state.queueTab??=ready.length||!locked.length?'ready':'locked';
  const isReadyTab=state.queueTab==='ready';
  state.queueItems=isReadyTab?ready:locked;
  $$('.queue-tab').forEach(button=>{
    const active=button.dataset.queueTab===state.queueTab;
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
    button.tabIndex=active?0:-1;
  });
  $('#unlock-list').setAttribute('aria-labelledby',`queue-tab-${state.queueTab}`);
  $('#queue-title').textContent=isReadyTab?'Satışa hazır':'Yakında açılacaklar';
  const link=$('#queue-view-all');link.dataset.historyStatus=isReadyTab?'ready':'locked';link.textContent=isReadyTab?(window.CSELL_LANGUAGE==='en'?'View all ready items →':'Tüm satışa hazırları gör →'):(window.CSELL_LANGUAGE==='en'?'View all locked items →':'Tüm kilitli kayıtları gör →');
  link.hidden=!state.queueItems.length;
  $('#unlock-list').dataset.queueDirty='true';
  renderQueuePreview();
}

function renderQueuePreview(){
  const container=$('#unlock-list');
  if(!container.clientWidth)return;
  const layout=getComputedStyle(container);
  const rowHeight=parseFloat(layout.gridAutoRows);
  const columns=layout.gridTemplateColumns.split(' ').length;
  const height=parseFloat(layout.maxHeight)||container.clientHeight;
  const count=Math.min(state.queueItems.length,Math.max(1,Math.floor(height/rowHeight))*columns);
  if(!container.dataset.queueDirty&&container.childElementCount===Math.max(1,count))return;
  const isReadyTab=state.queueTab==='ready';
  const focusedId=container.contains(document.activeElement)?document.activeElement.dataset.id:null;
  const items=state.queueItems.slice(0,count);
  delete container.dataset.queueDirty;
  if(!items.length){container.innerHTML=`<div class="empty-unlocks">${isReadyTab?'Satışa hazır kayıt bulunmuyor.':'Aktif trade kilidi bulunmuyor.'}</div>`}
  else container.innerHTML=items.map(record=>{
    const item=recordMainItem(record),image=itemImage(item),date=unlockAt(record),profit=plannedProfit(record);
    const secondary=isReadyTab?(window.CSELL_LANGUAGE==='en'?`Cost ${money(record.buyCents)} · Target ${money(profit)}`:`Alış ${money(record.buyCents)} · Hedef ${money(profit)}`):`${escapeHtml(shortDate(date))} · ${escapeHtml(new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit'}).format(date))}`;
    const status=isReadyTab?(window.CSELL_LANGUAGE==='en'?'Ready to sell':'Satışa hazır'):`${escapeHtml(countdown(date))}<small>${window.CSELL_LANGUAGE==='en'?'left':'kaldı'}</small>`;
    return `<button type="button" class="unlock-item" data-action="detail" data-id="${escapeHtml(record.id)}"><span class="unlock-thumb">${image?`<img loading="lazy" src="${escapeHtml(image)}" alt="">`:'◈'}</span><span class="unlock-item-copy"><strong>${escapeHtml(itemName(item))}</strong><small>${secondary}</small></span><span class="unlock-countdown${isReadyTab?' is-ready':''}"${isReadyTab?'':` data-countdown="${escapeHtml(date.toISOString())}"`}>${status}</span></button>`
  }).join('');
  if(focusedId){
    const focusTarget=[...container.querySelectorAll('button')].find(button=>button.dataset.id===focusedId)
      ||(items.length?$('#queue-view-all'):$(`#queue-tab-${state.queueTab}`));
    focusTarget.focus({preventScroll:true});
  }
  updateImageFallbacks(container);
}
function chartSvg(values,labels){
  const width=720,height=132,left=8,right=8,top=7,bottom=20,innerW=width-left-right,innerH=height-top-bottom;
  const all=[...values,0];let max=Math.max(...all),min=Math.min(...all);if(max===min){max+=1;min=Math.min(0,min)}const pad=Math.max((max-min)*.12,1);max+=pad;min-=pad*.28;
  const y=(v)=>top+(max-v)/(max-min)*innerH;
  const point=(arr,i)=>`${left+(arr.length<=1?innerW/2:i*innerW/(arr.length-1))},${y(arr[i])}`;
  const path=values.map((value,i)=>{
    const [x,y]=point(values,i).split(',');
    if(!i)return `M${x},${y}`;
    return `L${x},${y}`;
  }).join(' ');
  const baseline=y(0),area=values.length?`${path} L ${left+innerW},${baseline} L ${left},${baseline} Z`:'';
  const grid=[0,1,2,3].map(i=>{const gy=top+i*innerH/3;return `<line class="grid-line" x1="${left}" y1="${gy}" x2="${width-right}" y2="${gy}"/>`}).join('');
  const labelIdx=[0,Math.floor((labels.length-1)/3),Math.floor(2*(labels.length-1)/3),labels.length-1].filter((n,i,a)=>n>=0&&a.indexOf(n)===i);
  const xLabels=labelIdx.map(i=>`<text class="axis-label" x="${left+(labels.length<=1?innerW/2:i*innerW/(labels.length-1))}" y="${height-3}" text-anchor="${i===0?'start':i===labels.length-1?'end':'middle'}">${escapeHtml(labels[i]||'')}</text>`).join('');
  const markerStep=Math.max(1,Math.ceil(values.length/60));
  const points=values.map((v,i)=>(i%markerStep===0||i===values.length-1||v!==0)?`<circle class="chart-point" cx="${left+(values.length<=1?innerW/2:i*innerW/(values.length-1))}" cy="${y(v)}" r="2.5"/>`:'').join('');
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="chartGradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#a9ec84" stop-opacity=".17"/><stop offset="100%" stop-color="#a9ec84" stop-opacity="0"/></linearGradient></defs>${grid}<line class="grid-line" x1="${left}" y1="${baseline}" x2="${width-right}" y2="${baseline}"/>${values.some(v=>v!==0)?`<path class="chart-area" d="${area}"/>`:''}${path?`<path class="chart-line" d="${path}"/>`:''}${points}${xLabels}</svg>`;
}
function tradeActivity(records,range,now=new Date()){
  const events=[];
  for(const record of records){
    const purchase=new Date(record.boughtAt);
    if(record.boughtAt&&purchase<=now)events.push({record,date:purchase,sale:false});
    const sale=new Date(record.soldAt);
    if(record.soldAt&&sale<=now)events.push({record,date:sale,sale:true});
  }
  const days=Number(range)||30, allTime=range==='all';
  const dayNumber=date=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
  const monthNumber=date=>date.getFullYear()*12+date.getMonth();
  const earliest=events.reduce((first,{date})=>date<first?date:first,now);
  const longHistory=allTime&&dayNumber(now)-dayNumber(earliest)>=730;
  const yearly=longHistory&&monthNumber(now)-monthNumber(earliest)>=180;
  const monthly=longHistory||days===365;
  const granularity=yearly?'year':monthly?'month':'day';
  const start=allTime?earliest:days===365
    ?new Date(now.getFullYear(),now.getMonth()-11,1)
    :new Date(now.getFullYear(),now.getMonth(),now.getDate()-days+1);
  const indexOf=date=>yearly?date.getFullYear()-start.getFullYear()
    :monthly?monthNumber(date)-monthNumber(start):dayNumber(date)-dayNumber(start);
  const buckets=Array.from({length:indexOf(now)+1},(_,i)=>({
    date:yearly?new Date(start.getFullYear()+i,0,1)
      :monthly?new Date(start.getFullYear(),start.getMonth()+i,1)
      :new Date(start.getFullYear(),start.getMonth(),start.getDate()+i),
    purchases:0,sales:0,cost:0,expected:0,realized:0,cumulative:0
  }));
  for(const {record,date,sale} of events){
    const bucket=buckets[indexOf(date)];
    if(!bucket)continue;
    if(sale){
      bucket.sales++;
      bucket.realized+=realizedProfit(record);
    }else{
      bucket.purchases++;
      bucket.cost+=Number(record.buyCents)||0;
      bucket.expected+=totalsFor(record,false).profit;
    }
  }
  const summary={cost:0,expected:0,realized:0,purchases:0,sales:0,inactive:0};
  for(const bucket of buckets){
    for(const key of ['cost','expected','realized','purchases','sales'])summary[key]+=bucket[key];
    if(!bucket.purchases&&!bucket.sales)summary.inactive++;
    bucket.cumulative=summary.realized;
  }
  return {buckets,summary,granularity};
}

function activityPlot(buckets,cumulative){
  const width=720,height=160;
  const values=[0,...buckets.flatMap(bucket=>cumulative?[bucket.cumulative]:[bucket.expected,bucket.realized])];
  const min=Math.min(...values),max=Math.max(...values);
  const interval=Math.max((max-min)/3,100);
  const step=10**Math.floor(Math.log10(interval));
  const tickStep=(Math.ceil(interval/step)<=2?2:Math.ceil(interval/step)<=5?5:10)*step;
  const lower=Math.floor(min/tickStep)*tickStep,upper=Math.max(lower+tickStep,Math.ceil(max/tickStep)*tickStep);
  const y=value=>8+(upper-value)/(upper-lower)*144;
  const ticks=Array.from({length:(upper-lower)/tickStep+1},(_,i)=>lower+i*tickStep)
    .map(value=>({value,y:y(value)}));
  const slot=width/buckets.length;
  const x=index=>(index+.5)*slot;
  const grid=ticks.map(tick=>`<line class="grid-line ${tick.value===0?'activity-baseline':''}" x1="0" x2="720" y1="${tick.y}" y2="${tick.y}"/>`).join('');
  let series;
  if(cumulative){
    const line=buckets.map((bucket,i)=>i?`H${x(i)} V${y(bucket.cumulative)}`:`M0,${y(0)} H${x(i)} V${y(bucket.cumulative)}`).join(' ');
    const end=y(buckets.at(-1).cumulative);
    series=`<path class="activity-area" d="${line} H720 V${y(0)} H0 Z"/><path class="chart-line" d="${line} H720"/><circle class="chart-point" cx="${x(buckets.length-1)}" cy="${end}" r="3"/>`;
  }else{
    const size=Math.min(16,slot*.35),gap=Math.min(1,slot*.08),baseline=y(0);
    series=buckets.map((bucket,i)=>[['expected','purchases'],['realized','sales']].map(([key,count],column)=>{
      if(!bucket[count])return '';
      const valueY=y(bucket[key]);
      return `<rect class="activity-bar activity-${key}" x="${x(i)+(column?gap:-size-gap)}" y="${Math.min(baseline,valueY)}" width="${size}" height="${Math.max(2,Math.abs(baseline-valueY))}" rx="1"/>`;
    }).join('')).join('');
  }
  const svg=`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${grid}${series}</svg>`;
  return {svg,ticks};
}

function renderProfitChart(){
  const range=$('#chart-range').value;
  const cumulative=$('#chart-mode-total').getAttribute('aria-pressed')==='true';
  const {buckets,summary,granularity}=tradeActivity(state.trades,range);
  const chart=$('#profit-chart'),cursor=$('#activity-cursor');
  const previous=buckets[Number(cursor.value)];
  const keepSelection=cursor.dataset.range===range&&cursor.dataset.date===previous?.date.toISOString();
  const selected=keepSelection?Number(cursor.value):buckets.length-1;
  const english=window.CSELL_LANGUAGE==='en';
  const dateFormat=new Intl.DateTimeFormat(locale(),granularity==='day'?{day:'numeric',month:'long',year:'numeric'}:granularity==='month'?{month:'long',year:'numeric'}:{year:'numeric'});
  const axisFormat=new Intl.DateTimeFormat(locale(),granularity==='day'?{day:'numeric',month:'short'}:granularity==='month'?{month:'short',year:'2-digit'}:{year:'numeric'});
  const axisMoney=new Intl.NumberFormat(locale(),{style:'currency',currency:'USD',maximumFractionDigits:0});
  const {svg,ticks}=activityPlot(buckets,cumulative);
  chart.innerHTML=svg+'<span class="activity-crosshair" aria-hidden="true"></span>';
  const yLabels=$('#activity-y-labels');
  const axisValues=ticks.map(tick=>axisMoney.format(tick.value/100));
  yLabels.style.setProperty('--activity-axis-width',`${Math.max(...axisValues.map(value=>value.length))}ch`);
  yLabels.innerHTML=ticks.map((tick,index)=>`<span style="top:${tick.y/1.6}%">${escapeHtml(axisValues[index])}</span>`).join('');
  const axis=[0,Math.floor((buckets.length-1)/2),buckets.length-1];
  $('#activity-x-labels').innerHTML=[...new Set(axis)].map((i)=>`<span>${escapeHtml(axisFormat.format(buckets[i].date))}</span>`).join('');
  $('#activity-chart-legend').hidden=cumulative;
  $('#activity-total-legend').hidden=!cumulative;
  $('#activity-cost').textContent=money(summary.cost);
  $('#activity-expected').textContent=money(summary.expected);
  $('#chart-total').textContent=money(summary.realized);
  const units=granularity==='day'?(english?'Inactive days':'Boş gün'):granularity==='month'?(english?'Inactive months':'Boş ay'):(english?'Inactive years':'Boş yıl');
  $('#activity-inactive-label').textContent=units;
  $('#activity-inactive').textContent=new Intl.NumberFormat(locale()).format(summary.inactive);
  cursor.max=buckets.length-1;
  cursor.dataset.range=range;

  const selectBucket=index=>{
    const bucket=buckets[index];
    const date=dateFormat.format(bucket.date);
    const countText=english?`${bucket.purchases} purchases · ${bucket.sales} sales`:`${bucket.purchases} alış · ${bucket.sales} satış`;
    const status=bucket.purchases||bucket.sales?countText:(english?'No activity':'İşlem yok');
    cursor.value=index;
    cursor.dataset.date=bucket.date.toISOString();
    cursor.setAttribute('aria-valuetext',`${date}, ${status}`);
    chart.lastElementChild.style.left=`${(index+.5)/buckets.length*100}%`;
    $('#activity-date').textContent=date;
    $('#activity-counts').textContent=status;
    $('#activity-detail-cost').textContent=money(bucket.cost);
    $('#activity-detail-expected').textContent=money(bucket.expected);
    $('#activity-detail-realized').textContent=money(bucket.realized);
    $('#activity-detail-cumulative').textContent=money(bucket.cumulative);
  };
  cursor.oninput=()=>selectBucket(Number(cursor.value));
  cursor.onpointermove=event=>{
    if(event.pointerType==='mouse'&&!event.buttons){
      const rect=chart.getBoundingClientRect();
      selectBucket(Math.max(0,Math.min(buckets.length-1,Math.floor((event.clientX-rect.left)/rect.width*buckets.length))));
    }
  };
  selectBucket(selected);
}

function historyRows(){
  const q=state.filters.search.toLocaleLowerCase('tr');
  let records=state.trades.filter(record=>{
    const allItems=[recordMainItem(record),record.charm,record.slab,...(record.extras||[]).map(e=>e.item||e)].filter(Boolean);
    const matchesSearch=!q||record.id.toLocaleLowerCase('tr').includes(q)||allItems.some(item=>itemName(item).toLocaleLowerCase('tr').includes(q));
    const matchesStatus=state.filters.status==='all'||(state.filters.status==='sold'?!!record.soldAt:state.filters.status==='ready'?!record.soldAt&&isReady(record):state.filters.status==='locked'?!record.soldAt&&!isReady(record):!record.soldAt);
    const categories=allItems.map(x=>x.category||record.category||'other');
    const matchesType=state.filters.type==='all'||categories.includes(state.filters.type)||(state.filters.type==='other'&&categories.some(c=>!Object.hasOwn(LABELS,c)));
    const matchesWear=state.filters.wear==='all'||allItems.some(item=>itemWear(item)===state.filters.wear);
    const date=new Date(record.boughtAt),from=state.filters.from?new Date(`${state.filters.from}T00:00:00`):null,to=state.filters.to?new Date(`${state.filters.to}T23:59:59.999`):null;
    const matchesDate=(!from||date>=from)&&(!to||date<=to);
    return matchesSearch&&matchesStatus&&matchesType&&matchesWear&&matchesDate;
  });
  const sort=state.filters.sort;
  records.sort((a,b)=>{
  if(sort==='date-asc')return new Date(a.boughtAt)-new Date(b.boughtAt);
    if(sort==='id-desc'||sort==='id-asc'){const order=(Number(a.id.replace(/\D/g,''))||0)-(Number(b.id.replace(/\D/g,''))||0);return sort==='id-desc'?-order:order}
    if(sort==='profit-desc')return (b.soldAt?realizedProfit(b):plannedProfit(b))-(a.soldAt?realizedProfit(a):plannedProfit(a));
    if(sort==='profit-asc')return (a.soldAt?realizedProfit(a):plannedProfit(a))-(b.soldAt?realizedProfit(b):plannedProfit(b));
    if(sort==='cost-desc')return b.buyCents-a.buyCents;
    return new Date(b.boughtAt)-new Date(a.boughtAt);
  });return records;
}
function renderHistory(){
  const body=$('#history-body'),rows=historyRows();
  body.innerHTML=rows.map(record=>{
    const total=totalsFor(record,!!record.soldAt),profit=record.soldAt?total.profit:plannedProfit(record),date=record.soldAt?record.soldAt:record.boughtAt;
    const items=[recordMainItem(record),record.charm,record.slab,...(record.extras||[]).map(x=>x.item||x)].filter(Boolean);
    const category=items[0]?.category||record.category;
    const status=statusMarkup(record);
    const duration=saleDuration(record);
    return `<tr data-record="${escapeHtml(record.id)}"><td><span class="transaction-id">${escapeHtml(record.id)}</span></td><td>${itemCell(record,true)}</td><td><span class="date-cell">${escapeHtml(shortDate(date))}<small>${escapeHtml(new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(date)))}</small></span></td><td class="money">${money(record.buyCents)}</td><td class="money">${record.soldAt?money(total.net):`~${money(totalsFor(record).net)}`}</td><td class="money ${profit>=0?'money-positive':'money-negative'}">${profitMarkup(record,profit)}</td><td>${status}${duration?'<small class="trade-metric">'+duration+'</small>':''}</td><td><span class="row-actions"><button class="row-action" data-action="detail" data-id="${escapeHtml(record.id)}" title="Ayrıntı" aria-label="Ayrıntı">↗</button><button class="row-action" data-action="edit" data-id="${escapeHtml(record.id)}" title="Düzenle" aria-label="Düzenle">✎</button><button class="row-action delete" data-action="delete" data-id="${escapeHtml(record.id)}" title="Sil" aria-label="Sil">×</button></span></td></tr>`
  }).join('');
  $('#history-empty').hidden=rows.length>0;$('#history-body').closest('.table-wrap').hidden=rows.length===0;
  $('#result-count').textContent=`${rows.length} / ${state.trades.length} kayıt`;
  const sold=state.trades.filter(t=>t.soldAt),open=state.trades.filter(t=>!t.soldAt);
  $('#history-summary').innerHTML=`<span class="summary-chip">Toplam kayıt <strong>${state.trades.length}</strong></span><span class="summary-chip">Aktif <strong>${open.length}</strong></span><span class="summary-chip">Satıldı <strong>${sold.length}</strong></span><span class="summary-chip">Gerçekleşen kâr <strong>${money(sold.reduce((s,t)=>s+realizedProfit(t),0))}</strong></span>`;
  updateImageFallbacks();
}
function renderReports(){
  const option=$('#report-month').value||'current',now=new Date();let start,end;
  if(option==='previous'){start=new Date(now.getFullYear(),now.getMonth()-1,1);end=new Date(now.getFullYear(),now.getMonth(),1)}
  else if(option==='year'){start=new Date(now.getFullYear(),0,1);end=new Date(now.getFullYear()+1,0,1)}
  else if(option==='all'){start=new Date(0);end=new Date(8640000000000000)}
  else {start=new Date(now.getFullYear(),now.getMonth(),1);end=new Date(now.getFullYear(),now.getMonth()+1,1)}
  const range=state.trades.filter(t=>new Date(t.soldAt||t.boughtAt)>=start&&new Date(t.soldAt||t.boughtAt)<end);
  const sold=range.filter(t=>t.soldAt),active=range.filter(t=>!t.soldAt),profit=sold.reduce((s,t)=>s+realizedProfit(t),0),forecast=active.reduce((s,t)=>s+plannedProfit(t),0);
  $('#report-cards').innerHTML=[['Gerçekleşen kâr',money(profit),`${sold.length} tamamlanan satış`],['Tahmini açık kâr',money(forecast),`${active.length} aktif işlem`],['Satış geliri',money(sold.reduce((s,t)=>s+totalsFor(t,true).net,0)),`komisyon sonrası`],['Yatırılan tutar',money(range.reduce((s,t)=>s+t.buyCents,0)),`${range.length} toplam işlem`]].map((x,i)=>`<article class="report-card"><small>${x[0]}</small><strong class="${i===0&&profit>=0?'money-positive':''}">${x[1]}</strong><span>${x[2]}</span></article>`).join('');
  const months=Array.from({length:12},(_,i)=>new Date(now.getFullYear(),now.getMonth()-11+i,1));
  const monthValues=months.map(month=>state.trades.filter(t=>t.soldAt&&new Date(t.soldAt).getFullYear()===month.getFullYear()&&new Date(t.soldAt).getMonth()===month.getMonth()).reduce((s,t)=>s+realizedProfit(t)/100,0));
  $('#monthly-chart').innerHTML=state.trades.length?chartSvg(monthValues,months.map(d=>new Intl.DateTimeFormat(locale(),{month:'short'}).format(d))):'<div class="chart-placeholder">İşlem kayıtların oluştukça rapor burada görünür.</div>';
  const catMap=new Map();for(const t of sold){const cat=categoryName(recordMainItem(t).category||t.category);catMap.set(cat,(catMap.get(cat)||0)+realizedProfit(t))}
  const catRows=[...catMap].sort((a,b)=>b[1]-a[1]),maxCat=Math.max(1,...catRows.map(x=>Math.abs(x[1])));
  $('#category-report').innerHTML=catRows.length?catRows.slice(0,7).map(([name,value])=>`<div class="category-line"><span>${escapeHtml(name)}</span><span class="category-bar"><i style="width:${Math.max(3,Math.abs(value)/maxCat*100)}%"></i></span><strong class="${value<0?'money-negative':''}">${money(value)}</strong></div>`).join(''):'<div class="chart-placeholder">Satış kaydı bulunmuyor.</div>';
  const itemMap=new Map();for(const t of sold){const name=itemName(recordMainItem(t)),entry=itemMap.get(name)||{name,count:0,cost:0,sale:0,profit:0};const result=totalsFor(t,true);entry.count++;entry.cost+=t.buyCents;entry.sale+=result.net;entry.profit+=result.profit;itemMap.set(name,entry)}
  const items=[...itemMap.values()].sort((a,b)=>b.profit-a.profit);
  $('#item-report-body').innerHTML=items.slice(0,10).map(x=>`<tr><td><span class="item-copy"><strong>${escapeHtml(x.name)}</strong></span></td><td>${x.count}</td><td class="money">${money(x.cost/x.count)}</td><td class="money">${money(x.sale/x.count)}</td><td class="money ${x.profit>=0?'money-positive':'money-negative'}">${money(x.profit)}</td></tr>`).join('');
  $('#report-empty').hidden=items.length>0;$('#item-report-body').closest('.table-wrap').hidden=items.length===0;
}
function renderSettings(){
  $('#setting-fee-rate').value=state.settings.feeRate;$('#setting-fee-fixed').value=(state.settings.feeFixed/100).toFixed(2);setLockInputs($('#setting-lock-days'),$('#setting-lock-hours'),state.settings.lockHours);
  $('#setting-language').value=window.CSELL_LANGUAGE==='tr'?'tr':'en';
  $('#settings-record-count').textContent=`${state.trades.length} işlem`;
  const cached=state.catalog.size;$('#settings-catalog-status').textContent=cached?`${cached} kategori önbelleğe alındı`:'İlk kullanımda yüklenir';
}

function renderCategoryPills(){
  $('#category-pills').innerHTML=PILL_CATEGORIES.map(category=>`<button type="button" class="category-pill${state.editor.category===category?' active':''}" data-category="${category}">${escapeHtml(categoryName(category))}</button>`).join('');
}
function normalizedItem(item,category){return {...item,category:item.category||category,market_hash_name:item.market_hash_name||item.name}}
function matchingItems(category,query){
  const values=state.catalog.get(category)||[];const q=(query||'').trim().toLocaleLowerCase('tr');
  if(!q)return values.slice(0,45);
  const tokens=q.split(/\s+/).filter(Boolean);
  return values.filter(item=>{const name=itemName(item).toLocaleLowerCase('tr');return tokens.every(token=>name.includes(token))}).slice(0,50);
}
function renderResults(container,items,category,selectAction){
  if(!items.length){container.innerHTML='<div class="results-empty">Eşleşme bulunamadı. İstersen ürünü adını yazarak ekle.</div>';return}
  container.innerHTML=items.map((item,index)=>{
    const safe=normalizedItem(item,category),image=itemImage(safe),rarity=safe.rarity?.name||safe.type||categoryName(category),color=rarityColor(safe);
    return `<button type="button" class="result-item" role="option" data-select-kind="${selectAction}" data-index="${index}"><span class="result-thumb">${image?`<img loading="lazy" src="${escapeHtml(image)}" alt="">`:'◈'}</span><span class="result-copy"><strong>${escapeHtml(itemName(safe))}</strong><small><i class="rarity-dot" style="display:inline-block;width:5px;height:5px;border-radius:50%;background:${escapeHtml(color)}"></i> ${escapeHtml(rarity)}</small></span></button>`
  }).join('');
  container._results=items.map(item=>normalizedItem(item,category));updateImageFallbacks(container);
}
function renderMainResults(){
  const q=$('#item-search').value;const results=$('#item-results');
  if(!state.catalog.has(state.editor.category)){results.innerHTML='<div class="results-empty">Katalog hazırlanıyor…</div>';return}
  renderResults(results,matchingItems(state.editor.category,q),state.editor.category,'main');
}
function inferCategoryFromQuery(query,current=state.editor.category){
  const q=String(query||'').trim().toLocaleLowerCase('tr-TR').normalize('NFKC');if(!q)return current;
  const has=pattern=>pattern.test(q);
  if(has(/\b(capsule|capsules|capsül|kapsül)\b/))return 'case';
  if(has(/\b(case\s*key|keys?|anahtarlar?)\b/))return 'key';
  if(has(/\b(case|cases|kasa|kasalar|package|paket)\b/))return 'case';
  if(has(/\b(sticker\s*slab|slab|slablı|slabli)\b/))return 'sticker_slab';
  if(has(/\b(sticker|stickers|etiket|etiketler)\b/))return 'sticker';
  if(has(/\b(charm|charms|keychain|keychains|anahtarlık|anahtarlik)\b/))return 'charm';
  if(has(/\b(agent|agents|ajan|ajanlar)\b/))return 'agent';
  if(has(/\b(music\s*kit|müzik\s*kiti|muzik\s*kiti)\b/))return 'music_kit';
  if(has(/\b(patch|patches|yama|yamalar)\b/))return 'patch';
  if(has(/\b(graffiti|graffitis|grafiti|sprey)\b/))return 'graffiti';
  if(has(/\b(collectible|collectibles|koleksiyon|collectible\s*pin)\b/))return 'collectible';
  if(has(/\b(key|keys|anahtar|anahtarlar)\b/))return 'key';
  return current;
}
async function refreshMainResults(){
  const input=$('#item-search'),query=input.value,category=inferCategoryFromQuery(query);
  $('#item-results').hidden=false;
  if(category!==state.editor.category){state.editor.category=category;state.editor.main=null;$('#selected-main').hidden=true;renderCategoryPills();$('#item-picker-label').textContent=itemSearchLabel(category);updateSalePreview()}
  const requestedCategory=state.editor.category;$('#picker-loading').hidden=false;
  if(!state.catalog.has(requestedCategory))await ensureCatalog(requestedCategory);
  $('#picker-loading').hidden=true;
  if(state.editor.category===requestedCategory&&input.value===query)renderMainResults();
}
async function setMainCategory(category){
  state.editor.category=category;state.editor.main=null;state.editor.selectedItem=null;
  $('#item-search').value='';$('#item-results').hidden=true;$('#selected-main').hidden=true;$('#manual-item-toggle').checked=false;$('#manual-fields').hidden=true;$('#manual-name').value='';$('#manual-image').value='';renderCategoryPills();
  $('#item-picker-label').textContent=itemSearchLabel(category);
  updateSalePreview();$('#picker-loading').hidden=false;await ensureCatalog(category);$('#picker-loading').hidden=true;renderMainResults();
}
function selectMainItem(item){
  state.editor.main=item;$('#manual-item-toggle').checked=false;$('#manual-fields').hidden=true;$('#manual-name').value='';$('#manual-image').value='';$('#item-results').innerHTML='';$('#item-results').hidden=true;$('#item-search').value='';
  const card=$('#selected-main');card.hidden=false;
  card.innerHTML=`${selectedImage(item)}<span class="selected-item-copy"><strong>${escapeHtml(itemName(item))}</strong><small>${escapeHtml(categoryName(item.category))}${item.rarity?.name?` · ${escapeHtml(item.rarity.name)}`:''}</small></span><button type="button" data-clear-main aria-label="Ürünü kaldır">×</button>`;
  $('#item-picker-label').textContent='Seçilen ürün';updateImageFallbacks(card);updateSalePreview();if($('#mark-sold').checked)renderActualPrices();
}
async function setupMiniPicker(type){
  const category=type==='charm'?'charm':'sticker_slab';const input=$(`#${type}-search`);const results=$(`#${type}-results`);
  await ensureCatalog(category);renderResults(results,matchingItems(category,input.value),category,type);
}
function selectAttachment(type,item){
  state.editor[type]=item;const holder=$(`#selected-${type}`);holder.hidden=false;
  const img=itemImage(item);holder.innerHTML=`${img?`<img loading="lazy" src="${escapeHtml(img)}" alt="">`:''}<strong title="${escapeHtml(itemName(item))}">${escapeHtml(itemName(item))}</strong><button type="button" data-clear-attachment="${type}" aria-label="Kaldır">×</button>`;
  $(`#${type}-results`).innerHTML='';$(`#${type}-search`).value='';updateImageFallbacks(holder);updateSalePreview();if($('#mark-sold').checked)renderActualPrices();
}
function selectedSaleEntries(){
  const lines=[];if(state.editor.main)lines.push({key:'main',name:itemName(state.editor.main),price:cents($('#main-sale').value)});
  if(state.editor.charm)lines.push({key:'charm',name:itemName(state.editor.charm),price:cents($('#charm-sale').value)});
  if(state.editor.slab)lines.push({key:'slab',name:itemName(state.editor.slab),price:cents($('#slab-sale').value)});
  state.editor.extras.forEach(item=>lines.push({key:item.lineId,name:itemName(item),price:cents($(`[data-extra-price="${CSS.escape(item.lineId)}"]`)?.value)}));return lines;
}
function updateSalePreview(){
  const lines=selectedSaleEntries(),container=$('#sale-lines-preview');const raw=lines.reduce((sum,x)=>sum+x.price,0),net=lines.reduce((sum,x)=>sum+netCents(x.price),0);
  container.innerHTML=`${lines.map(line=>`<div class="sale-preview-row"><span>${escapeHtml(line.name)}</span><strong>${money(line.price)} <span>− ${money(feeCents(line.price))} →</span> ${money(netCents(line.price))}</strong></div>`).join('')}<div class="sale-preview-row total"><span>Toplam net satış <small>(%${escapeHtml(state.settings.feeRate)} komisyon sonrası)</small></span><strong>${money(net)}</strong></div>`;
  updateProfitEstimate();
}
function updateProfitEstimate(){
  const buy=cents($('#buy-price').value),lines=selectedSaleEntries();
  const sold=$('#mark-sold').checked;
  const saleFees=state.trades.find(record=>record.id===state.editor.recordId)?.saleFees||state.settings;
  const actualLines=lines.map(line=>{const input=$(`[data-actual-price="${CSS.escape(line.key)}"]`);return input?cents(input.value):line.price});
  const actual=actualLines.reduce((sum,price)=>sum+netCents(price,saleFees),0);
  const expected=lines.reduce((sum,line)=>sum+netCents(line.price),0);
  const value=(sold?actual:expected)-buy;
  $('#estimate-profit').textContent=money(value);$('#estimate-profit').style.color=value<0?'#e99797':'#bdf191';
  $('#estimate-label').textContent=sold?'Gerçekleşen net kâr':'Komisyon sonrası tahmini kâr';
  const gross=sold?actualLines.reduce((sum,price)=>sum+price,0):lines.reduce((sum,line)=>sum+line.price,0);
  const net=sold?actual:expected,fees=gross-net,profit=net-buy;
  $('#estimate-detail').textContent=lines.length?`${money(gross)} satış − ${money(fees)} kesinti − ${money(buy)} alış`:'Satış fiyatlarını girince hesaplanır';
  $('#profit-target-value').textContent=profit>0?`+${money(profit)}`:money(profit);
  $('#profit-target-value').classList.toggle('negative',profit<0);
  $('#profit-target-title').textContent=sold?(window.CSELL_LANGUAGE==='en'?'Realized profit':'Gerçekleşen net kâr'):(window.CSELL_LANGUAGE==='en'?'Live profit target':'Canlı kâr hedefi');
  const feeRate=sold?saleFees.feeRate:state.settings.feeRate;
  $('#profit-target-detail').textContent=lines.length?(window.CSELL_LANGUAGE==='en'?`${money(net)} net proceeds − ${money(buy)} purchase · ${lines.length} item${lines.length===1?'':'s'} · ${feeRate}% fee`:`${money(net)} net satış − ${money(buy)} alış · ${lines.length} ürün · %${feeRate} komisyon`):(window.CSELL_LANGUAGE==='en'?'Enter sale prices to see the target profit':'Satış fiyatlarını girince hedef kâr burada görünür.');
}
function editorLineRows(){
  const rows=[];if(state.editor.main)rows.push({key:'main',name:itemName(state.editor.main),expected:$('#main-sale').value});
  if(state.editor.charm)rows.push({key:'charm',name:itemName(state.editor.charm),expected:$('#charm-sale').value});
  if(state.editor.slab)rows.push({key:'slab',name:itemName(state.editor.slab),expected:$('#slab-sale').value});
  state.editor.extras.forEach(item=>rows.push({key:item.lineId,name:itemName(item),expected:$(`[data-extra-price="${CSS.escape(item.lineId)}"]`)?.value||''}));return rows;
}
function renderActualPrices(record=null){
  const rows=editorLineRows(),container=$('#actual-prices');
  if(!rows.length){container.innerHTML='<div class="results-empty">Önce ürün seç.</div>';return}
  const old={...(record?.actualPrices||{})};
  container.querySelectorAll('[data-actual-price]').forEach(input=>{if(input.value!=='')old[input.dataset.actualPrice]=cents(input.value)});
  container.innerHTML=rows.map(row=>{const previous=old[row.key]!==undefined?(Number(old[row.key])/100).toFixed(2):row.expected;return `<label class="actual-price-row"><span>${escapeHtml(row.name)}</span><input type="number" data-actual-price="${escapeHtml(row.key)}" min="0" step="0.01" value="${escapeHtml(previous)}" placeholder="0.00" aria-label="${escapeHtml(row.name)} gerçek satış fiyatı"></label>`}).join('');
  container.querySelectorAll('input').forEach(input=>input.addEventListener('input',updateProfitEstimate));
}
function updateUnlockPreview(){
  const bought=new Date($('#bought-at').value||Date.now()),hours=clampLockHours((Number($('#lock-days').value)||0)*24+(Number($('#lock-hours').value)||0)),unlock=new Date(bought.getTime()+hours*3600000),days=Math.floor(hours/24),remainingHours=hours%24;
  $('#lock-info').textContent=window.CSELL_LANGUAGE==='en'?`Unlocks ${days} day${days===1?'':'s'}${remainingHours?` and ${remainingHours} hour${remainingHours===1?'':'s'}`:''} after purchase (max 7 days, 1 hour).`:`Kilit alıştan ${days} gün${remainingHours?` ${remainingHours} saat`:''} sonra açılır (en fazla 7 gün 1 saat).`;
  $('#unlock-preview-date').textContent=localDateTime(unlock);
}
function clearEditor(){
  state.editor={recordId:null,category:'skin',main:null,charm:null,slab:null,extras:[],selectedItem:null};
  $('#trade-form').reset();$('#dialog-id').textContent='';$('#dialog-title').textContent='Yeni işlem oluştur';$('#save-trade').innerHTML='Kaydı oluştur <span>→</span>';
  $('#bought-at').value=localInputValue();setLockInputs($('#lock-days'),$('#lock-hours'),state.settings.lockHours);
  $('#has-charm').checked=false;$('#has-slab').checked=false;$('#charm-picker').hidden=true;$('#slab-picker').hidden=true;
  $('#selected-main').hidden=true;$('#selected-charm').hidden=true;$('#selected-slab').hidden=true;$('#manual-item-toggle').checked=false;$('#manual-fields').hidden=true;$('#manual-name').value='';$('#manual-image').value='';
  $('#main-sale').value='';$('#charm-sale').value='';$('#slab-sale').value='';$('#buy-price').value='';$('#trade-notes').value='';$('#extra-attachment-form').hidden=true;$('#extra-selected-list').innerHTML='';$('#actual-prices').innerHTML='';$('#actual-prices').hidden=true;$('#mark-sold').checked=false;setSaleFields();$('#realized-section').hidden=false;
  $('#item-search').value='';$('#item-results').innerHTML='';$('#item-results').hidden=true;$('#extra-search').value='';$('#extra-results').innerHTML='';
  renderCategoryPills();$('#item-picker-label').textContent=itemSearchLabel('skin');updateSalePreview();updateUnlockPreview();
}
async function openTradeDialog(recordId=null,completeSale=false){
  clearEditor();const record=recordId?state.trades.find(item=>item.id===recordId):null;
  $('#trade-dialog').showModal();
  if(record){
    state.editor.recordId=record.id;state.editor.category=record.main?.category||record.category||'skin';
    renderCategoryPills();$('#item-picker-label').textContent=itemSearchLabel(state.editor.category);
    state.editor.main=record.main||{name:record.name,market_hash_name:record.name,category:record.category,image:record.image};
    state.editor.charm=record.charm||null;state.editor.slab=record.slab||null;state.editor.extras=structuredClone(record.extras||[]);
    $('#dialog-id').textContent=record.id;$('#dialog-title').textContent='İşlemi düzenle';$('#save-trade').innerHTML='Değişiklikleri kaydet <span>→</span>';
    $('#buy-price').value=(record.buyCents/100).toFixed(2);$('#main-sale').value=(record.mainSale/100).toFixed(2);$('#bought-at').value=localInputValue(new Date(record.boughtAt));setLockInputs($('#lock-days'),$('#lock-hours'),recordLockHours(record));
    $('#trade-notes').value=record.notes||'';$('#has-charm').checked=!!record.charm;$('#has-slab').checked=!!record.slab;$('#charm-picker').hidden=!record.charm;$('#slab-picker').hidden=!record.slab;
    if(record.charm){$('#charm-sale').value=(record.charmSale/100).toFixed(2);selectAttachment('charm',record.charm)}
    if(record.slab){$('#slab-sale').value=(record.slabSale/100).toFixed(2);selectAttachment('slab',record.slab)}
    for(const extra of state.editor.extras){extra.lineId ||= extra.id||`extra-${crypto.randomUUID()}`;extra.category=extra.item?.category||extra.category||'other'}
    renderExtraSelected();
    selectMainItem(state.editor.main);
    $('#mark-sold').checked=!!record.soldAt||completeSale;
    setSaleFields(record);
    if(completeSale)$('#sold-at').focus();
  } else {setMainCategory('skin')}
  updateSalePreview();updateUnlockPreview();
}
function setSaleFields(record){
  const sold=$('#mark-sold').checked;
  const input=$('#sold-at');
  $('#sale-date-field').hidden=!sold;
  $('#actual-prices').hidden=!sold;
  input.required=sold;
  if(!sold)return;
  if(!input.value)input.value=localInputValue(record?.soldAt?new Date(record.soldAt):new Date());
  renderActualPrices(record);
}
function renderExtraSelected(){
  const container=$('#extra-selected-list');container.innerHTML=state.editor.extras.map(item=>`<div class="extra-selected-row"><strong>${escapeHtml(itemName(item))}</strong><label class="input-prefix"><span>$</span><input type="number" min="0" step="0.01" value="${escapeHtml(((item.sale||0)/100).toFixed(2))}" data-extra-price="${escapeHtml(item.lineId)}" aria-label="${escapeHtml(itemName(item))} satış fiyatı"></label><button type="button" data-remove-extra="${escapeHtml(item.lineId)}" aria-label="Itemi kaldır">×</button></div>`).join('');
  container.querySelectorAll('input').forEach(input=>input.addEventListener('input',()=>{const extra=state.editor.extras.find(x=>x.lineId===input.dataset.extraPrice);if(extra)extra.sale=cents(input.value);updateSalePreview();if($('#mark-sold').checked)renderActualPrices()}));
  updateSalePreview();
}
function chooseExtra(item){
  const lineId=`extra-${crypto.randomUUID()}`;state.editor.extras.push({...item,lineId,sale:0});renderExtraSelected();$('#extra-results').innerHTML='';$('#extra-search').value='';
  if($('#mark-sold').checked)renderActualPrices();
}
function editorRecord(){
  const main=state.editor.main;
  const extras=state.editor.extras.map(item=>({...item,sale:cents($(`[data-extra-price="${CSS.escape(item.lineId)}"]`)?.value)}));
  const actualPrices={};$$('[data-actual-price]').forEach(input=>actualPrices[input.dataset.actualPrice]=cents(input.value));
  return {main,charm:state.editor.charm,slab:state.editor.slab,extras,category:main?.category||state.editor.category,name:itemName(main),image:itemImage(main),mainSale:cents($('#main-sale').value),charmSale:cents($('#charm-sale').value),slabSale:cents($('#slab-sale').value),buyCents:cents($('#buy-price').value),boughtAt:new Date($('#bought-at').value),lockHours:clampLockHours(Number($('#lock-days').value)*24+Number($('#lock-hours').value)),notes:$('#trade-notes').value.trim(),actualPrices,soldAt:$('#mark-sold').checked?new Date($('#sold-at').value):null,updatedAt:new Date().toISOString()};
}
function addRecordEvent(record,type,description,at=new Date().toISOString()){
  record.events=[...(record.events||[]),{type,description,at}];
}
async function saveEditor(event){
  event.preventDefault();
  if($('#save-trade').disabled)return;
  if(!state.editor.main){toast('Önce bir ürün seç veya ürün adını kendin yaz.','error');return}
  if(!$('#buy-price').value||Number($('#buy-price').value)<0){$('#buy-price').focus();toast('Toplam alış maliyetini gir.','error');return}
  const record=editorRecord();
  if(!Number.isFinite(record.boughtAt.getTime())){toast('Geçerli bir alış tarihi ve saati seç.','error');return}
  const previous=state.trades.find(t=>t.id===state.editor.recordId),eventTime=new Date().toISOString();
  if(record.soldAt){
    if(!Number.isFinite(record.soldAt.getTime())||record.soldAt<record.boughtAt||record.soldAt.getTime()>Date.now()){
      $('#sold-at').focus();
      toast('Satış zamanı alış ile şu an arasında olmalı.','error');
      return;
    }
    record.soldAt=previous?.soldAt&&$('#sold-at').value===localInputValue(new Date(previous.soldAt))?previous.soldAt:record.soldAt.toISOString();
    record.saleFees=previous?.saleFees??{feeRate:state.settings.feeRate,feeFixed:state.settings.feeFixed};
  }
  record.boughtAt=previous?.boughtAt&&$('#bought-at').value===localInputValue(new Date(previous.boughtAt))?previous.boughtAt:record.boughtAt.toISOString();
  if(previous){
    record.id=previous.id;record.createdAt=previous.createdAt||previous.updatedAt||previous.boughtAt;record.events=previous.events||[{type:'created',description:'İşlem kaydı oluşturuldu',at:record.createdAt}];
    if(!previous.soldAt&&record.soldAt)addRecordEvent(record,'sold','Satış tamamlandı; gerçek fiyatlar kaydedildi.',record.soldAt);
    else if(previous.soldAt&&record.soldAt&&(previous.soldAt!==record.soldAt||JSON.stringify(previous.actualPrices)!==JSON.stringify(record.actualPrices)))addRecordEvent(record,'sale-edited','Satış bilgileri güncellendi.',eventTime);
    else addRecordEvent(record,'updated','İşlem bilgileri güncellendi.',eventTime);
  }else{
    record.createdAt=eventTime;
    addRecordEvent(record,'created','İşlem kaydı oluşturuldu',eventTime);
    if(record.soldAt)addRecordEvent(record,'sold','Satış tamamlandı; gerçek fiyatlar kaydedildi.',record.soldAt);
  }
  const button=$('#save-trade');
  button.disabled=true;
  try{
    if(previous)await dbRequest('trades','put',record);
    else await createTrade(record);
  }catch{
    toast('İşlem kaydedilemedi. Tekrar deneyin.','error');
    return;
  }finally{button.disabled=false}
  const duration=saleDuration(record);
  if(record.soldAt&&!previous?.soldAt&&duration){
    const phrase=window.CSELL_LANGUAGE==='en'?'Sold after':'Satış süresi';
    toast(`${phrase} · ${duration} · ${money(realizedProfit(record))} ${profitRate(record,realizedProfit(record))}`.trim());
  }else toast(`${record.id} ${previous?'güncellendi':'kaydedildi'}.`);
  $('#trade-dialog').close();await refreshTrades();
}
function toggleAttachment(type,checked){
  const picker=$(`#${type}-picker`);picker.hidden=!checked;
  if(!checked){state.editor[type]=null;$(`#selected-${type}`).hidden=true;$(`#${type}-sale`).value=''}else setupMiniPicker(type);
  updateSalePreview();if($('#mark-sold').checked)renderActualPrices();
}

function comparableSales(record){
  const name=itemName(recordMainItem(record));
  return state.trades
    .filter(other=>other.id!==record.id&&other.soldAt&&itemName(recordMainItem(other))===name)
    .sort((a,b)=>Date.parse(b.soldAt)-Date.parse(a.soldAt))
    .slice(0,3);
}
function openDetail(id){
  const record=state.trades.find(item=>item.id===id);if(!record)return;state.detailId=id;
  const detailPrice=(key,planned)=>record.soldAt?(record.actualPrices?.[key]??planned):planned;
  const itemList=[{key:'main',item:recordMainItem(record),price:detailPrice('main',record.mainSale)},{key:'charm',item:record.charm,price:detailPrice('charm',record.charmSale)},{key:'slab',item:record.slab,price:detailPrice('slab',record.slabSale)},...(record.extras||[]).map(extra=>{const key=extra.lineId||extra.id;return {key,item:extra.item||extra,price:detailPrice(key,extra.sale??0)}})].filter(row=>row.item);
  const actual=totalsFor(record,true),expected=totalsFor(record,false),profit=record.soldAt?actual.profit:expected.profit;
  const duration=saleDuration(record);
  const unlock=unlockAt(record),timeline=[{description:'Ürün alış zamanı',at:record.boughtAt,type:'buy'},{description:isReady(record)?'Trade koruması kalktı':'Trade koruması kalkacak',at:unlock.toISOString(),type:'unlock'},...(record.events||[])].sort((a,b)=>new Date(a.at)-new Date(b.at));
  $('#detail-id').textContent=record.id;$('#detail-title').textContent=itemName(recordMainItem(record));
  $('#detail-content').innerHTML=`<div class="detail-items">${itemList.map((row,index)=>`<div class="detail-item">${selectedImage(row.item)}<div><strong>${escapeHtml(itemName(row.item))}</strong><small>${escapeHtml(index===0?'Ana ürün':categoryName(row.item.category||'other'))} · ${record.soldAt?'gerçek satış':'tahmini satış'}</small></div><b>${money(row.price)}</b></div>`).join('')}</div><div class="detail-stats"><div class="detail-stat"><small>Toplam alış maliyeti</small><strong>${money(record.buyCents)}</strong></div><div class="detail-stat"><small>${record.soldAt?'Gerçekleşen net kâr':'Tahmini net kâr'}</small><strong class="${profit>=0?'money-positive':'money-negative'}">${profitMarkup(record,profit)}</strong></div><div class="detail-stat"><small>${record.soldAt?'Net satış':'Tahmini net satış'}</small><strong>${money(record.soldAt?actual.net:expected.net)}</strong></div><div class="detail-stat"><small>Ürün satış ücretleri</small><strong>${money(record.soldAt?actual.fees:expected.fees)}</strong></div>${duration?`<div class="detail-stat"><small>Satış süresi</small><strong>${duration}</strong></div>`:''}</div><div class="detail-lock">◷ Trade kilidinin açılış saati <span>·</span>${escapeHtml(localDateTime(unlock))}${record.soldAt?`<span>·</span>Satış ${escapeHtml(localDateTime(record.soldAt))}`:''}</div><div class="detail-timeline">${timeline.map(event=>`<div class="timeline-entry"><span>${event.type==='sold'?'✓':event.type==='updated'||event.type==='sale-edited'?'↻':'●'}</span><span>${escapeHtml(event.description)}<small>${escapeHtml(localDateTime(event.at))}</small></span></div>`).join('')}</div>${record.notes?`<div class="detail-notes">${escapeHtml(record.notes)}</div>`:''}`;
  const comparisons=comparableSales(record);
  if(comparisons.length){
    $('#detail-content').insertAdjacentHTML('beforeend',`<section class="comparable-sales"><h3>Aynı ürünün son satışları</h3><ul>${comparisons.map(other=>{
      const profit=realizedProfit(other),rate=profitRate(other,profit),duration=saleDuration(other);
      return `<li><span>${shortDate(other.soldAt)}${duration?' · '+duration:''}</span><strong class="${profit>=0?'money-positive':'money-negative'}">${money(profit)}${rate?' · '+rate:''}</strong></li>`;
    }).join('')}</ul></section>`);
  }
  $('#detail-sold').hidden=!!record.soldAt;$('#detail-sold').textContent='Satıldı olarak işaretle';$('#detail-dialog').showModal();updateImageFallbacks($('#detail-content'));
}
async function deleteTrade(id){
  const record=state.trades.find(item=>item.id===id);if(!record)return;
  if(!confirm(`${record.id} — ${itemName(recordMainItem(record))} kaydı silinsin mi?`))return;
  await dbRequest('trades','delete',id);if(state.detailId===id)$('#detail-dialog').close();await refreshTrades();toast(`${id} silindi.`);
}

function exportCsv(){
  const rows=historyRows();if(!rows.length){toast('Dışa aktarılacak kayıt bulunmuyor.','error');return}
  const headers=['İşlem No','Durum','Item','Kategori','Ek itemler','Alış zamanı','Trade açılış zamanı','Kilit (saat)','Alış maliyeti USD','Tahmini brüt satış USD','Tahmini komisyon USD','Tahmini net satış USD','Tahmini net kâr USD','Gerçek satış zamanı','Gerçek net satış USD','Gerçekleşen net kâr USD','Net getiri (%)','Satış süresi (dakika)','Kayıt günlüğü','Not'].map(value=>window.CSELL_I18N?.translate?.(value)||value);
  const quote=(v)=>`"${String(v??'').replaceAll('"','""')}"`;
  const translate=value=>window.CSELL_I18N?.translate?.(value)||value;
  const data=rows.map(r=>{const expected=totalsFor(r),actual=totalsFor(r,true),extras=[r.charm,r.slab,...(r.extras||[]).map(x=>x.item||x)].filter(Boolean).map(itemName).join(' · '),log=(r.events||[]).map(event=>`${localDateTime(event.at)} ${translate(event.description)}`).join(' | ');return [r.id,translate(r.soldAt?'Satıldı':isReady(r)?'Satışa hazır':'Trade kilitli'),itemName(recordMainItem(r)),categoryName(recordMainItem(r).category||r.category),extras,localDateTime(r.boughtAt),localDateTime(unlockAt(r)),recordLockHours(r),(r.buyCents/100).toFixed(2),(expected.gross/100).toFixed(2),(expected.fees/100).toFixed(2),(expected.net/100).toFixed(2),(expected.profit/100).toFixed(2),r.soldAt?localDateTime(r.soldAt):'',r.soldAt?(actual.net/100).toFixed(2):'',r.soldAt?(actual.profit/100).toFixed(2):'',r.soldAt&&returnOnCost(r,actual.profit)!==null?(returnOnCost(r,actual.profit)*100).toFixed(2):'',saleMinutes(r),log,r.notes||'']});
  const prefix=window.CSELL_LANGUAGE==='en'?'csell-trade-history':'csell-islem-gecmisi';
  const csv='\uFEFF'+[headers,...data].map(row=>row.map(quote).join(',')).join('\r\n');downloadBlob(csv,`${prefix}-${new Date().toISOString().slice(0,10)}.csv`,'text/csv;charset=utf-8');toast(`${rows.length} kayıt CSV olarak indirildi.`);
}
function backupData(){return {app:'CSELL',schemaVersion:1,exportedAt:new Date().toISOString(),settings:state.settings,trades:state.trades}}
function exportJson(){const payload=JSON.stringify(backupData(),null,2),prefix=window.CSELL_LANGUAGE==='en'?'csell-backup':'csell-yedek';downloadBlob(payload,`${prefix}-${new Date().toISOString().slice(0,10)}.json`,'application/json');toast('CSELL yedeği indirildi.')}
function downloadBlob(content,name,type){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
async function restoreJson(file){
  try{const payload=JSON.parse(await file.text());if(payload.app!=='CSELL'||!Array.isArray(payload.trades))throw new Error('Bu dosya CSELL yedeği değil.');
    if(!confirm(`${payload.trades.length} kayıt yüklenecek. Mevcut kayıtlar aynı işlem numaraları için güncellenecek. Devam edilsin mi?`))return;
    let restored=0;for(const record of payload.trades){if(!record.id||!record.boughtAt||!record.main)continue;const normalized={...record,lockHours:recordLockHours(record)};delete normalized.lockDays;await dbRequest('trades','put',normalized);restored++}
    if(payload.settings)state.settings={...state.settings,...payload.settings,lockHours:clampLockHours(payload.settings.lockHours??(payload.settings.lockDays!==undefined?Number(payload.settings.lockDays)*24:state.settings.lockHours))};delete state.settings.lockDays;
    const highestId=Math.max(0,...state.trades.map(record=>Number(String(record.id||'').replace(/\D/g,''))||0),...payload.trades.map(record=>Number(String(record.id||'').replace(/\D/g,''))||0));state.settings.nextId=Math.max(Number(state.settings.nextId)||1,highestId+1);
    await dbRequest('settings','put',{key:'app',value:state.settings});await refreshTrades();toast(`${restored} kayıt yedekten yüklendi.`)
  }catch(error){toast(error.message||'Yedek dosyası okunamadı.','error')}
}
async function refreshTrades(){state.trades=await dbRequest('trades','getAll');renderDashboard();if(state.activePage==='history')renderHistory();if(state.activePage==='reports')renderReports();if(state.activePage==='settings')renderSettings()}

function attachEvents(){
  document.addEventListener('click',async event=>{
    if(!event.target.closest('.item-picker-wrap'))$('#item-results').hidden=true;
    const page=event.target.closest('[data-page]');if(page){if(page.dataset.historyStatus){state.filters.status=page.dataset.historyStatus;$('#filter-status').value=state.filters.status}navigate(page.dataset.page);return}
    const add=event.target.closest('[data-action="add"]');if(add){openTradeDialog();return}
    const action=event.target.closest('[data-action]');if(action?.dataset.id){if(action.dataset.action==='detail')openDetail(action.dataset.id);if(action.dataset.action==='edit')openTradeDialog(action.dataset.id);if(action.dataset.action==='delete')deleteTrade(action.dataset.id);return}
    const category=event.target.closest('[data-category]');if(category){setMainCategory(category.dataset.category);return}
    const result=event.target.closest('[data-select-kind]');if(result){const list=result.closest('.item-results'),item=list?._results?.[Number(result.dataset.index)];if(!item)return;const kind=result.dataset.selectKind;if(kind==='main')selectMainItem(item);else if(kind==='charm'||kind==='slab')selectAttachment(kind,item);else if(kind==='extra')chooseExtra(item);return}
    const removeExtra=event.target.closest('[data-remove-extra]');if(removeExtra){state.editor.extras=state.editor.extras.filter(x=>x.lineId!==removeExtra.dataset.removeExtra);renderExtraSelected();return}
    const clearAttachment=event.target.closest('[data-clear-attachment]');if(clearAttachment){const type=clearAttachment.dataset.clearAttachment;state.editor[type]=null;$(`#selected-${type}`).hidden=true;updateSalePreview();return}
    if(event.target.closest('[data-clear-main]')){state.editor.main=null;$('#selected-main').hidden=true;updateSalePreview();return}
    if(event.target.closest('[data-close-dialog]')){$('#trade-dialog').close();return}
    if(event.target.closest('[data-close-detail]')){$('#detail-dialog').close();return}
  });
  $('#quick-add').addEventListener('click',()=>openTradeDialog());
  $('#trade-form').addEventListener('submit',saveEditor);
  const refreshSearch=()=>{if(document.activeElement===$('#item-search'))refreshMainResults()};
  $('#item-search').addEventListener('focus',refreshSearch);
  $('#item-search').addEventListener('input',refreshSearch);
  $('#item-search').addEventListener('keydown',event=>{if(event.key==='Escape'){$('#item-results').hidden=true;event.preventDefault()}});
  $('#manual-item-toggle').addEventListener('change',event=>{$('#manual-fields').hidden=!event.target.checked;if(event.target.checked){state.editor.main=null;$('#selected-main').hidden=true;$('#item-results').innerHTML='';$('#item-results').hidden=true;$('#item-search').value=''}else if(String(state.editor.main?.id||'').startsWith('manual-')){state.editor.main=null;$('#selected-main').hidden=true;updateSalePreview()} });
  $('#manual-name').addEventListener('input',()=>{
    const name=$('#manual-name').value.trim();if(!name)return;
    state.editor.main={id:`manual-${crypto.randomUUID()}`,name,market_hash_name:name,category:state.editor.category,image:safeUrl($('#manual-image').value)};
    $('#selected-main').hidden=false;$('#selected-main').innerHTML=`${selectedImage(state.editor.main)}<span class="selected-item-copy"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(categoryName(state.editor.category))} · elle eklendi</small></span>`;updateSalePreview();
  });
  $('#manual-image').addEventListener('input',()=>{if(state.editor.main){state.editor.main.image=safeUrl($('#manual-image').value);$('#selected-main').innerHTML=`${selectedImage(state.editor.main)}<span class="selected-item-copy"><strong>${escapeHtml(itemName(state.editor.main))}</strong><small>${escapeHtml(categoryName(state.editor.category))} · elle eklendi</small></span>`;updateImageFallbacks($('#selected-main'))}});
  $('#has-charm').addEventListener('change',event=>toggleAttachment('charm',event.target.checked));
  $('#has-slab').addEventListener('change',event=>toggleAttachment('slab',event.target.checked));
  for(const type of ['charm','slab'])$(`#${type}-search`).addEventListener('input',async()=>{const category=type==='charm'?'charm':'sticker_slab';if(!state.catalog.has(category))await ensureCatalog(category);renderResults($(`#${type}-results`),matchingItems(category,$(`#${type}-search`).value),category,type)});
  $('#more-attachments').addEventListener('click',async()=>{$('#extra-attachment-form').hidden=false;const category=$('#extra-category').value;await ensureCatalog(category);renderResults($('#extra-results'),matchingItems(category,$('#extra-search').value),category,'extra')});
  $('#extra-category').addEventListener('change',async event=>{const category=event.target.value;$('#extra-search').value='';await ensureCatalog(category);renderResults($('#extra-results'),matchingItems(category,''),category,'extra')});
  $('#extra-search').addEventListener('input',async()=>{const category=$('#extra-category').value;if(!state.catalog.has(category))await ensureCatalog(category);renderResults($('#extra-results'),matchingItems(category,$('#extra-search').value),category,'extra')});
  $('#close-extra').addEventListener('click',()=>$('#extra-attachment-form').hidden=true);
  for(const selector of ['#buy-price','#main-sale','#charm-sale','#slab-sale'])$(selector).addEventListener('input',()=>{updateSalePreview();if($('#mark-sold').checked)renderActualPrices()});
  $('#bought-at').addEventListener('input',updateUnlockPreview);
  const updateLockFields=(daysId,hoursId)=>{const days=$(`#${daysId}`),hours=$(`#${hoursId}`),total=clampLockHours((Number(days.value)||0)*24+(Number(hours.value)||0));setLockInputs(days,hours,total);updateUnlockPreview()};
  for(const id of ['lock-days','lock-hours'])$(`#${id}`).addEventListener('input',()=>updateLockFields('lock-days','lock-hours'));
  for(const id of ['setting-lock-days','setting-lock-hours'])$(`#${id}`).addEventListener('input',()=>updateLockFields('setting-lock-days','setting-lock-hours'));
  const queueTabs=$$('.queue-tab');
  queueTabs.forEach((button,index)=>{
    button.addEventListener('click',()=>{state.queueTab=button.dataset.queueTab;renderTradeQueue()});
    button.addEventListener('keydown',event=>{
      const destinations={ArrowLeft:(index+queueTabs.length-1)%queueTabs.length,ArrowRight:(index+1)%queueTabs.length,Home:0,End:queueTabs.length-1};
      const next=queueTabs[destinations[event.key]];
      if(!next)return;
      event.preventDefault();
      next.click();
      next.focus();
    });
  });
  const queueResize=new ResizeObserver(()=>renderQueuePreview());
  queueResize.observe($('.lock-panel'));
  window.addEventListener('resize',()=>renderQueuePreview());
  $('#mark-sold').addEventListener('change',()=>{setSaleFields(state.trades.find(t=>t.id===state.editor.recordId));updateProfitEstimate()});
  $('#detail-edit').addEventListener('click',()=>{const id=state.detailId;$('#detail-dialog').close();openTradeDialog(id)});
  $('#detail-sold').addEventListener('click',()=>{$('#detail-dialog').close();openTradeDialog(state.detailId,true)});
  $('#filter-search').addEventListener('input',event=>{state.filters.search=event.target.value;renderHistory()});
  $('#filter-status').addEventListener('change',event=>{state.filters.status=event.target.value;renderHistory()});
  $('#filter-type').addEventListener('change',event=>{state.filters.type=event.target.value;renderHistory()});
  $('#filter-wear').addEventListener('change',event=>{state.filters.wear=event.target.value;renderHistory()});
  $('#filter-from').addEventListener('change',event=>{state.filters.from=event.target.value;renderHistory()});
  $('#filter-to').addEventListener('change',event=>{state.filters.to=event.target.value;renderHistory()});
  $('#filter-sort').addEventListener('change',event=>{state.filters.sort=event.target.value;renderHistory()});
  $$('.sort-head').forEach(button=>button.addEventListener('click',()=>{const key=button.dataset.sort,current=state.filters.sort;const next=key==='profit'?(current==='profit-desc'?'profit-asc':'profit-desc'):key==='id'?(current==='id-desc'?'id-asc':'id-desc'):(current==='date-desc'?'date-asc':'date-desc');state.filters.sort=next;$('#filter-sort').value=['date-desc','date-asc','profit-desc','profit-asc','cost-desc'].includes(next)?next:'date-desc';renderHistory()}));
  $('#clear-filters').addEventListener('click',()=>{$('#filter-search').value='';$('#filter-status').value='all';$('#filter-type').value='all';$('#filter-wear').value='all';$('#filter-from').value='';$('#filter-to').value='';$('#filter-sort').value='date-desc';state.filters={search:'',status:'all',type:'all',wear:'all',from:'',to:'',sort:'date-desc'};renderHistory()});
  $('#export-csv').addEventListener('click',exportCsv);$('#export-json').addEventListener('click',exportJson);$('#backup-json').addEventListener('click',exportJson);
  $('#restore-file').addEventListener('change',event=>{const file=event.target.files?.[0];if(file)restoreJson(file);event.target.value=''});
  $('#chart-range').addEventListener('change',renderProfitChart);
  $$('#activity-modes button').forEach(button=>button.addEventListener('click',()=>{
    $$('#activity-modes button').forEach(mode=>mode.setAttribute('aria-pressed',String(mode===button)));
    renderProfitChart();
  }));
  $('#report-month').addEventListener('change',renderReports);
  $('#setting-language').addEventListener('change',async event=>{
    const language=event.target.value==='tr'?'tr':'en';state.settings.language=language;
    await dbRequest('settings','put',{key:'app',value:state.settings});
    try{localStorage.setItem('csell-language',language)}catch{}
    try{sessionStorage.setItem('csell-return-page',state.activePage)}catch{}
    location.reload();
  });
  $('#save-settings').addEventListener('click',async()=>{
    const feeRate=Math.min(100,Math.max(0,Number($('#setting-fee-rate').value)||0));const feeFixed=Math.max(0,cents($('#setting-fee-fixed').value));const lockHours=clampLockHours(Number($('#setting-lock-days').value)*24+Number($('#setting-lock-hours').value));
    state.settings={...state.settings,feeRate,feeFixed,lockHours};delete state.settings.lockDays;await dbRequest('settings','put',{key:'app',value:state.settings});renderSettings();renderDashboard();toast('Hesaplama ayarları kaydedildi.')
  });
  $('#delete-all').addEventListener('click',async()=>{if(!confirm('Bu tarayıcıda saklanan tüm işlem kayıtları silinsin mi? Bu işlem geri alınamaz.'))return;await dbRequest('trades','clear');state.trades=[];state.settings.nextId=1;await dbRequest('settings','put',{key:'app',value:state.settings});await refreshTrades();toast('Tüm işlem kayıtları silindi.')});
  $('#mobile-menu').addEventListener('click',()=>{$('#sidebar').classList.add('mobile-open');$('#mobile-scrim').classList.add('open')});$('#mobile-scrim').addEventListener('click',()=>{$('#sidebar').classList.remove('mobile-open');$('#mobile-scrim').classList.remove('open')});
  for(const dialog of [$('#trade-dialog'),$('#detail-dialog')])dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
  setInterval(()=>{let unlocked=false;$$('[data-countdown]').forEach(node=>{if(node.firstChild)node.firstChild.nodeValue=countdown(node.dataset.countdown);if(new Date(node.dataset.countdown).getTime()<=Date.now())unlocked=true});if(unlocked)renderDashboard()},1000);
  setInterval(()=>{if(state.activePage==='dashboard')renderProfitChart()},60000);
}

async function init(){
  try{
    state.db=await openDb();
    const saved=await dbRequest('settings','get','app');if(saved?.value)state.settings={...state.settings,...saved.value,lockHours:clampLockHours(saved.value.lockHours??(saved.value.lockDays!==undefined?Number(saved.value.lockDays)*24:state.settings.lockHours))};delete state.settings.lockDays;
    if(state.settings.language==='tr'||state.settings.language==='en'){
      window.CSELL_LANGUAGE=state.settings.language;
      try{localStorage.setItem('csell-language',window.CSELL_LANGUAGE)}catch{}
    }
    state.trades=await dbRequest('trades','getAll');
    for(const record of state.trades){const lockHours=recordLockHours(record);if(record.lockHours!==lockHours||Object.hasOwn(record,'lockDays')){record.lockHours=lockHours;delete record.lockDays;await dbRequest('trades','put',record)}}
    await dbRequest('settings','put',{key:'app',value:state.settings});
  }catch(error){
    console.error('CSELL local storage:',error);toast('Yerel veritabanı açılamadı. Tarayıcı depolama iznini kontrol et.','error');
  }
  $('#app-version').textContent=APP_VERSION;attachEvents();renderDashboard();renderSettings();window.CSELL_I18N?.apply();
  $('#chart-range').value='30';
  try{const returnPage=sessionStorage.getItem('csell-return-page');if(returnPage){sessionStorage.removeItem('csell-return-page');navigate(returnPage)}}catch{}
  if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./service-worker.js').catch(()=>{});
}
init();
