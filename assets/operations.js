"use strict";
async function operation(action, payload={}) {
  const res=await panelFetch(API+"service",{method:"POST",headers:await authHeaders(),body:JSON.stringify({action,...payload})});
  if(!res.ok) throw new Error(await serverError(res,"İşlem tamamlanamadı"));
  return res.json();
}
let queueVersion=0, stockRows=[], ownerMode=false;
function setupOperations(role){
  ownerMode=role==="owner";
  if(ownerMode)setupPayroll();
  document.querySelectorAll("[data-owner]").forEach(node=>node.hidden=!ownerMode);
  field("expense-month").value=dayKey(new Date()).slice(0,7);
  field("expense-date").value=dayKey(new Date());
  field("stock-form").onsubmit=saveStock;
  field("expense-form").onsubmit=saveExpense;
  field("expense-month").onchange=loadExpenses;
  field("inventory-name").onchange=()=>selectStock(field("inventory-name").value);
  field("request-list").onclick=decideTicket;
  field("expense-list").onclick=removeExpense;
  field("stock-list").onclick=e=>{
    const btn=e.target.closest("[data-stock]");
    if(btn)selectStock(btn.dataset.stock);
  };
}
async function refreshQueue(){
  const version=++queueVersion;
  try{
    const rows=await operation("queue");
    if(stopped||version!==queueVersion)return;
    const list=field("request-list");
    const calls=rows.filter(r=>r.kind==="waiter").length;
    field("waiting").textContent=rows.length;
    field("queue-link").hidden=!rows.length;
    field("queue-link").textContent=calls+" garson çağrısı · "+(rows.length-calls)+" sipariş bekliyor →";
    field("queue-info").textContent=rows.length?"En eski talepler önce gösteriliyor.":"Bekleyen çağrı veya sipariş yok.";
    const html=rows.map(r=>{
      const table=lastTables.find(t=>t.id===r.table_id);
      const call=r.kind==="waiter";
      const total=r.items.reduce((s,i)=>s+i.price*i.quantity,0);
      return '<article class="service-box request '+(call?'call':'')+'"><small>'+
        new Date(r.created_at).toLocaleString("tr-TR")+'</small><h2>'+esc(table?.name||"Masa")+' · '+(call?"Garson çağrısı":"Sipariş")+'</h2>'+
        r.items.map(i=>'<div class="rank"><span>'+i.quantity+' × '+esc(i.name)+'</span><b>'+money(i.quantity*i.price)+'</b></div>').join("")+
        (r.note?'<p>Not: '+esc(r.note)+'</p>':'')+(call?'':'<strong>'+money(total)+'</strong>')+
        '<div class="tools" data-id="'+esc(r.id)+'" data-table="'+esc(r.table_id)+'"><button class="btn btn-primary" data-action="approved">'+
        (call?'Karşılandı':'Onayla')+'</button><button class="btn btn-outline" data-action="rejected">'+(call?"Kapat":"Reddet")+'</button></div></article>';
    }).join("");
    if(list.dataset.version!==html){list.innerHTML=html;list.dataset.version=html;}
  }catch(e){if(version===queueVersion)field("queue-info").textContent="Talepler yenilenemedi. Bağlantıyı kontrol edin.";}
}
async function decideTicket(e){
  const btn=e.target.closest("[data-action]");
  if(!btn)return;
  const group=btn.parentNode, action=btn.dataset.action;
  if(action==="rejected"&&!confirm("Bu talep kapatılsın mı?"))return;
  group.querySelectorAll("button").forEach(b=>b.disabled=true);
  try{
    const result=await operation(action,{id:group.dataset.id,table:group.dataset.table});
    showToast(result.state===action?"Talep işlendi.":"Talep başka bir cihazda işlendi.");
    await fetchTables();
  }catch(err){showToast(err.message);}
  finally{group.querySelectorAll("button").forEach(b=>b.disabled=false);}
}
function selectStock(name){
  const item=stockRows.find(i=>i.name===name);
  field("inventory-name").value=name;
  field("quantity").value=item?.quantity??"";
  field("minimum").value=item?.minimum??5;
  field("quantity").focus();
}
async function loadStock(){
  const list=field("stock-list");
  try{
    const [rows,menu]=await Promise.all([operation("inventory"),panelFetch(API+"menu?panel=1",{headers:await authHeaders()}).then(r=>r.json())]);
    stockRows=rows;
    const names=new Set([...menu.categories.flatMap(c=>c.items),...menu.featured,...rows].map(i=>i.name));
    const select=field("inventory-name"),prev=select.value;
    select.replaceChildren(new Option("Ürün seçin",""),...Array.from(names).sort((a,b)=>a.localeCompare(b,"tr")).map(n=>new Option(n,n)));
    select.value=prev;
    const low=rows.filter(r=>r.quantity<=r.minimum).length;
    field("stock-summary").textContent=rows.length+" ürün takipte · "+low+" düşük stok";
    list.innerHTML=rows.map(r=>'<div class="rank"><span>'+esc(r.name)+'<small>Eşik '+r.minimum+'</small></span><b class="'+(r.quantity<=r.minimum?"low":"")+'">'+r.quantity+' adet</b><button class="btn btn-outline" data-stock="'+esc(r.name)+'">Sayım</button></div>').join("")||"<p>Takip etmek için bir menü ürünü seçip mevcut adedi girin.</p>";
  }catch(e){list.textContent="Stok listesi yüklenemedi.";}
}
async function saveStock(e){
  e.preventDefault();
  const form=e.target,btn=form.querySelector("button");
  btn.disabled=true;
  try{
    await operation("count",{name:field("inventory-name").value,quantity:field("quantity").valueAsNumber,minimum:field("minimum").valueAsNumber});
    form.reset();await loadStock();showToast("Stok güncellendi.");
  }catch(err){showToast(err.message);}finally{btn.disabled=false;}
}
let monthVersion=0, expenseAttempt;
async function loadExpenses(){
  const list=field("expense-list"),month=field("expense-month").value;
  const version=++monthVersion;
  field("expense-total").textContent="…";
  list.textContent="Yükleniyor…";
  try{
    const rows=await operation("expenses",{month});
    if(version!==monthVersion)return;
    field("expense-total").textContent=money(rows.reduce((s,r)=>s+Number(r.amount),0));
    const totals=new Map();
    rows.forEach(r=>totals.set(r.category,(totals.get(r.category)||0)+Number(r.amount)));
    list.innerHTML='<div class="tools">'+Array.from(totals,([name,sum])=>'<b>'+esc(name)+' · '+money(sum)+'</b>').join("")+'</div>'+
      (rows.map(r=>'<div class="rank"><span>'+esc(r.category)+'<small>'+esc(r.spent_on.split("-").reverse().join("."))+' · '+esc(r.note)+'</small></span><b>'+money(r.amount)+'</b>'+(r.staff?'<small>Personel kaydı</small>':'<button class="btn btn-outline" data-expense="'+esc(r.id)+'">Sil</button>')+'</div>').join("")||"<p>Bu ay kayıtlı gider yok.</p>");
  }catch(e){list.textContent=e.message;}
}
async function saveExpense(e){
  e.preventDefault();
  const form=e.target,btn=form.querySelector("button");
  btn.disabled=true;
  const row={date:field("expense-date").value,category:field("expense-category").value,amount:field("expense-amount").valueAsNumber,note:field("expense-note").value};
  const signature=JSON.stringify(row);
  if(expenseAttempt?.signature!==signature)expenseAttempt={signature,id:crypto.randomUUID()};
  try{
    await operation("spend",{...row,id:expenseAttempt.id});
    expenseAttempt=null;
    field("expense-amount").value=field("expense-note").value="";
    field("expense-month").value=row.date.slice(0,7);
    await loadExpenses();showToast("Gider kaydedildi.");
  }catch(err){showToast(err.message);}finally{btn.disabled=false;}
}
async function removeExpense(e){
  const btn=e.target.closest("[data-expense]");
  if(!btn||!confirm("Bu gider kaydı silinsin mi?"))return;
  try{await operation("removeExpense",{id:btn.dataset.expense});await loadExpenses();}
  catch(err){showToast(err.message);}
}
function operationsView(view){
  for(const key of ["queue","inventory","expenses","payroll"])field("view-"+key).style.display=key===view?"block":"none";
  if(ownerMode&&view==="payroll")loadPayroll();
  if(view==="queue")refreshQueue();
  if(ownerMode&&view==="inventory")loadStock();
  if(ownerMode&&view==="expenses")loadExpenses();
}
