"use strict";
let layoutDraft=null, chosen=null, layoutDirty=false, moving=false, extraRows=0, saving=false;
const activeTables=()=>layoutDraft.rows.filter(t=>t.active);
const atSlot=n=>activeTables().find(t=>t.slot===n);
function emptySlot(){
  const used=new Set(activeTables().map(t=>t.slot));
  let i=0;while(used.has(i))i++;
  return i;
}
function layoutMessage(text){field("layout-status").textContent=text;}
async function planRequest(data){
  const res=await panelFetch(API+"tables?plan=1",{headers:await authHeaders(),method:data?"PUT":"GET",body:data?JSON.stringify(data):undefined});
  if(!res.ok)throw new Error(await serverError(res,"Plan yüklenemedi"));
  return res.json();
}
async function editFloor(reset=false){
  if(layoutDraft&&layoutDirty&&!reset)return;
  if(layoutDirty&&!confirm("Kaydedilmemiş düzeni bırakıp kayıtlı planı yüklemek istiyor musunuz?"))return;
  field("plan-controls").inert=true;
  layoutMessage("Plan yükleniyor…");
  try{
    layoutDraft=await planRequest();
    layoutDirty=false;moving=false;extraRows=0;
    chosen=activeTables()[0]||null;
    drawFloor();
    layoutMessage("Masayı sürükleyin veya seçip Taşı düğmesine dokunun.");
  }catch(e){layoutMessage(e.message);}
  finally{field("plan-controls").inert=!layoutDraft;}
}
function changed(){
  layoutDirty=true;
  layoutMessage("Değişiklikler kaydedilmedi.");
  drawFloor();
}
function drawFloor(){
  const tables=activeTables(),width=layoutDraft.width;
  field("plan-width").value=width;
  field("plan-count").textContent=tables.length+" masa · "+tables.reduce((a,t)=>a+Number(t.seats),0)+" kişilik kapasite";
  field("plan-save").disabled=!layoutDirty;
  const board=field("plan-board");
  board.style.setProperty("--columns",width);
  const rows=Math.max(3,Math.ceil((Math.max(-1,...tables.map(t=>t.slot))+1)/width)+1)+extraRows;
  const map=new Map(tables.map(t=>[t.slot,t]));
  board.replaceChildren();
  for(let i=0;i<Math.min(1000,rows*width);i++){
    const t=map.get(i),cell=document.createElement("button");
    cell.type="button";
    cell.className="place"+(t?" placed":"")+(t&&t===chosen?" current":"");
    cell.dataset.slot=i;
    cell.ariaLabel=(t?t.name:"Boş alan")+", sıra "+(Math.floor(i/width)+1)+", sütun "+(i%width+1);
    cell.innerHTML=t?'<b>'+esc(t.name)+'</b><small>'+t.seats+' kişi</small>':"＋";
    cell.onclick=()=>{
      if(moving&&chosen)return moveTo(i);
      if(t){chosen=t;drawFloor();board.children[i].focus({preventScroll:true});}
      else addTables(1,i);
    };
    if(t){
      cell.onpointerdown=ev=>startDrag(ev,t);
      cell.onkeydown=ev=>{
        const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-width,ArrowDown:width}[ev.key];
        if(!delta||i+delta<0||i+delta>=1000)return;
        ev.preventDefault();chosen=t;moveTo(i+delta);board.children[i+delta]?.focus();
      };
    }
    board.append(cell);
  }
  field("selected-table").hidden=!chosen;
  if(chosen){
    field("plan-name").value=chosen.name;
    field("plan-seats").value=chosen.seats;
    field("plan-move").textContent=moving?"Taşımayı iptal et":"Taşı";
  }
  const archived=layoutDraft.rows.filter(t=>!t.active);
  field("archives").hidden=!archived.length;
  field("restore-list").replaceChildren();
  for(const t of archived){
    const b=document.createElement("button");
    b.className="btn btn-outline";b.textContent=t.name+" · Geri al";
    b.onclick=()=>{t.slot=emptySlot();t.active=true;chosen=t;moving=false;changed();};
    field("restore-list").append(b);
  }
}
function moveTo(slot){
  const other=atSlot(slot);
  if(other)other.slot=chosen.slot;
  chosen.slot=slot;moving=false;changed();
}
function startDrag(ev,t){
  if(!ev.isPrimary||ev.button!==0)return;
  const tile=ev.currentTarget;
  tile.setPointerCapture(ev.pointerId);
  let target,dragging=false;
  tile.onpointermove=e=>{
    if(!dragging&&Math.hypot(e.clientX-ev.clientX,e.clientY-ev.clientY)<6)return;
    dragging=true;
    tile.classList.add("dragging");
    tile.style.transform="translate("+(e.clientX-ev.clientX)+"px,"+(e.clientY-ev.clientY)+"px)";
    target?.classList.remove("drop");
    target=document.elementsFromPoint(e.clientX,e.clientY).find(el=>el!==tile&&el.matches(".place"));
    target?.classList.add("drop");
  };
  tile.onpointercancel=()=>drawFloor();
  tile.onpointerup=()=>{
    tile.onpointermove=null;
    if(!dragging)return;
    tile.onclick=null;chosen=t;
    if(target)moveTo(Number(target.dataset.slot));else drawFloor();
  };
}
function addTables(count,slot){
  if(!Number.isInteger(count)||count<1||count>100||layoutDraft.rows.length+count>1000)return layoutMessage("Bir seferde 1–100 masa ekleyin.");
  const used=new Set(layoutDraft.rows.map(t=>fold(t.name)));
  let i=1;
  for(let j=0;j<count;j++){
    while(used.has("masa "+i))i++;
    chosen={id:null,name:"Masa "+i++,seats:4,active:true,slot:slot??emptySlot()};
    layoutDraft.rows.push(chosen);
  }
  moving=false;changed();
}
function archiveTable(){
  if(lastTables.some(t=>t.id===chosen.id&&t.order_id))return layoutMessage("Önce açık adisyonu kapatın.");
  if(chosen.id)chosen.active=false;
  else layoutDraft.rows=layoutDraft.rows.filter(t=>t!==chosen);
  chosen=activeTables()[0]||null;moving=false;changed();
}
function editSelected(){
  const name=field("plan-name").value.trim(),seats=field("plan-seats").valueAsNumber;
  if(!name||!Number.isInteger(seats)||seats<1||seats>50){layoutMessage("Ad ve 1–50 arasında kapasite girin.");drawFloor();return;}
  chosen.name=name;chosen.seats=seats;changed();
}
async function saveFloor(){
  if(!layoutDirty||saving)return;
  saving=true;field("plan-controls").inert=true;
  try{
    await planRequest(layoutDraft);
    layoutDirty=false;layoutDraft=null;
    await Promise.all([fetchTables(),editFloor()]);
    if(layoutDraft)layoutMessage("Plan kaydedildi. Servis ekranı güncellendi.");
  }catch(e){layoutMessage(e.message);}
  finally{saving=false;field("plan-controls").inert=!layoutDraft;}
}
window.addEventListener("beforeunload",ev=>{if(layoutDirty){ev.preventDefault();ev.returnValue="";}});
function renderGrid(tables){
  const grid=field("grid"),width=tables[0]?.width||4;
  grid.style.setProperty("--columns",width);
  const term=fold(field("table-search").value.trim());
  const list=tables.filter(t=>fold(t.name).includes(term)&&(activeFilter==="all"||!!t.order_id===(activeFilter==="occupied")));
  const stamp=JSON.stringify(list.map(t=>[t.id,t.name,t.slot,t.seats,t.order_id,t.total,width]));
  if(grid.dataset.stamp===stamp)return;
  grid.dataset.stamp=stamp;
  grid.replaceChildren();
  if(!list.length){grid.innerHTML='<p class="grid-empty">Gösterilecek masa yok.</p>';return;}
  for(const t of list){
    const b=document.createElement("button");
    b.className="table-tile"+(t.order_id?" occupied":"");
    b.style.gridColumn=t.slot%width+1;b.style.gridRow=Math.floor(t.slot/width)+1;
    b.innerHTML='<span class="tile-name">'+esc(t.name)+'</span><small>'+t.seats+' kişi</small><span>'+(t.order_id?money(t.total):"Boş")+'</span>';
    b.onclick=()=>openTable(t.id,t.name);
    grid.append(b);
  }
}
function setupFloor(){
  const width=field("plan-width");
  for(let i=2;i<=12;i++)width.add(new Option(i,i));
}
let productGroups=[];
async function readProducts(){
  const host=field("product-list");
  field("list-print").disabled=true;
  host.textContent="Menü yükleniyor…";
  try{
    const res=await panelFetch(API+"menu?panel=1",{headers:await authHeaders()});
    if(!res.ok)throw Error();
    const data=await res.json();
    productGroups=[{title:"Öne çıkanlar",items:data.featured},...data.categories].filter(g=>g.items?.length);
    host.innerHTML=productGroups.map((g,index)=>'<section class="service-box"><div class="page-head"><h2>'+esc(g.title)+'</h2><button class="btn btn-outline" onclick="printProducts('+index+')">Yazdır</button></div>'+
      g.items.map(item=>'<div class="rank"><span>'+esc(item.name)+'</span><b>'+esc(itemPrice(item))+'</b></div>').join("")+'</section>').join("")||"Henüz ürün eklenmedi.";
    field("list-print").disabled=!productGroups.length;
  }catch{host.textContent="Menü alınamadı.";}
}
function itemPrice(item){
  const value=catalogPrice(item.price);
  return value===null?String(item.price||"—"):money(value);
}
function printProducts(index){
  const groups=index===undefined?productGroups:[productGroups[index]];
  printHTML("<h2>"+esc(restaurant.name)+"</h2>"+groups.map(g=>"<hr><h3>"+esc(g.title)+"</h3>"+g.items.map(item=>'<div class="row"><span class="n">'+esc(item.name)+'</span><span>'+esc(itemPrice(item))+'</span></div>').join("")).join(""));
}
