"use strict";
const field = id => document.getElementById(id);
const money = value => Number(value).toLocaleString("tr-TR",{style:"currency",currency:"TRY",minimumFractionDigits:0,maximumFractionDigits:2});
const fold = s => s.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu,"").replaceAll("ı","i");
function filterDishes(query) {
  const q=fold(query.trim());
  document.querySelectorAll("#panel-body .category").forEach(section=>{
    let shown=0;
    section.querySelectorAll(".menu-pick-row").forEach(row=>{
      const match=fold(section.querySelector("h4").textContent+" "+row.querySelector(".name").textContent).includes(q);
      row.style.display=match?"":"none";
      if(match) shown++;
    });
    section.style.display=shown?"":"none";
  });
}
function serviceBoard() {
  const active=lastTables.filter(t=>t.order_id).sort((a,b)=>Date.parse(a.opened_at)-Date.parse(b.opened_at));
  const total=lastTables.length;
  field("occupancy").value=total?active.length/total:0;
  field("availability").textContent=(total-active.length)+" boş masa · "+active.length+" dolu masa · %"+Math.round(field("occupancy").value*100)+" doluluk";
  field("k-count").textContent=active.length+" açık adisyon · "+active.reduce((sum,t)=>sum+t.items.reduce((n,i)=>n+Number(i.quantity),0),0)+" ürün";
  const list=field("tickets");
  const html=active.map(t=>{
    const elapsed=Math.max(0,Math.floor((Date.now()-Date.parse(t.opened_at))/60000));
    return '<button class="ticket '+(elapsed>=30?'late':'')+'" data-table="'+esc(t.id)+'"><span><b>'+esc(t.name)+'</b><small>'+elapsed+' dk açık</small></span>'+
      t.items.map(i=>'<span><b>'+esc(i.quantity)+' × '+esc(i.name)+(i.note?'<small>'+esc(i.note)+'</small>':'')+'</b></span>').join("")+
      '<strong>Adisyonu aç →</strong></button>';
  }).join("") || "<p>Şu anda açık adisyon yok.</p>";
  if(list.dataset.rendered!==html){list.innerHTML=html;list.dataset.rendered=html;}
  field("k-sync").textContent="Son kontrol "+new Date().toLocaleTimeString("tr-TR");
}
function openTicket(event) {
  const button=event.target.closest("[data-table]");
  const table=button && lastTables.find(t=>t.id===button.dataset.table);
  if(table) openTable(table.id,table.name);
}
const dayKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
let reportSnapshot=null, reportSequence=0;
function preset(days) {
  const end=new Date(),start=new Date();
  start.setDate(end.getDate()-days+1);
  field("report-date").value=dayKey(start);
  field("report-end").value=dayKey(end);
  loadReport();
}
async function loadReport() {
  if(!field("report-date").value) return preset(1);
  const seq=++reportSequence;
  const start=field("report-date").value,end=field("report-end").value||start;
  const from=new Date(start+"T00:00:00"),to=new Date(end+"T00:00:00");
  to.setDate(to.getDate()+1);
  const span=Math.round((to-from)/86400000);
  reportSnapshot=null;
  field("csv").disabled=true;
  field("results").hidden=true;
  const status=field("report-status");
  if(span<1||span>31){status.textContent="Başlangıç ve bitiş sırasını kontrol edin. En fazla 31 gün seçin.";return;}
  status.textContent="Satışlar yükleniyor…";
  try {
    const q=new URLSearchParams({from:from.toISOString(),to:to.toISOString(),detail:"1"});
    const res=await panelFetch(API+"report?"+q,{headers:await authHeaders()});
    if(!res.ok) throw new Error("Satış verileri alınamadı.");
    const data=await res.json();
    if(seq!==reportSequence)return;
    renderReport(data);
    field("average").textContent=money(data.count?data.total/data.count:0);
    field("units").textContent=data.products.reduce((n,p)=>n+p.quantity,0);
    field("products").innerHTML=data.products.map((p,i)=>'<div class="rank"><span>'+(i+1)+'. '+esc(p.name)+'<small>'+p.quantity+' adet</small></span><b>'+money(p.amount)+'</b></div>').join("")||"<p>Bu dönemde satılan ürün yok.</p>";
    const totals=new Map();
    for(let d=new Date(from);d<to;d.setDate(d.getDate()+1)) totals.set(dayKey(d),0);
    data.bills.forEach(b=>{
      const day=dayKey(new Date(b.closed_at));
      totals.set(day,(totals.get(day)||0)+b.total);
    });
    const max=Math.max(1,...totals.values());
    field("chart-bars").innerHTML=Array.from(totals,([date,value])=>'<div class="chart-col"><div class="chart-bar-wrap"><div class="chart-bar" style="height:'+100*value/max+'%" title="'+money(value)+'"><span class="val">'+money(value)+'</span></div></div><div class="day">'+date.slice(8)+'.'+date.slice(5,7)+'</div></div>').join("");
    field("chart-note").textContent=span+" gün · "+money(data.total);
    reportSnapshot={...data,start,end};
    field("csv").disabled=!data.count;
    field("results").hidden=false;
    status.textContent="";
  } catch(e){if(seq===reportSequence)status.textContent=e.message;}
}
function downloadSales(){
  const d=reportSnapshot;
  if(!d)return;
  const rows=[["Tarih","Masa","Ödeme","İndirim (TL)","Satış (TL)"],
    ...d.bills.map(b=>[new Date(b.closed_at).toLocaleString("tr-TR"),b.table,b.payment,b.discount.toFixed(2).replace(".",","),b.total.toFixed(2).replace(".",",")]),
    [],["Ürün","Adet","İndirim öncesi (TL)"],...d.products.map(p=>[p.name,p.quantity,p.amount.toFixed(2).replace(".",",")])];
  const quote=value=>'"'+String(value).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const csv=rows.map(row=>row.map(quote).join(";")).join("\r\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
  link.download=restaurant.slug+"-"+d.start+"-"+d.end+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
