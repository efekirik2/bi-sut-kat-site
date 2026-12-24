"use strict";
let payData, workerId, payVersion=0;
const payRows=id=>payData.entries.filter(e=>e.employee_id===id);
const dueText=n=>n<0?money(-n)+" fazla ödendi":n===0?"Bakiye yok":money(n)+" kalan";
const payAttempts=new Map();
async function payWrite(action,payload) {
  const signature=JSON.stringify([action,payload]);
  if(!payAttempts.has(signature))payAttempts.set(signature,crypto.randomUUID());
  const id=payAttempts.get(signature);
  await operation(action,{...payload,id});
  payAttempts.delete(signature);
  return id;
}
function setupPayroll(){
  field("pay-month").value=dayKey(new Date()).slice(0,7);
  field("pay-date").value=dayKey(new Date());
  field("pay-month").onchange=loadPayroll;
  field("pay-export").onclick=exportPayroll;
  const kind=field("pay-kind");
  kind.replaceChildren(...Object.entries(payTypes).map(([k,v])=>new Option(v,k)));
  kind.onchange=()=>{field("pay-rate").value="";field("pay-units").value="1";payPreview();};
  field("entry-form").oninput=payPreview;
  field("worker-form").onsubmit=async ev=>{
    ev.preventDefault();
    const form=ev.target,btn=form.querySelector("button");
    btn.disabled=true;
    try{
      workerId=await payWrite("addEmployee",{name:form.elements.person.value.trim(),job:form.elements.job.value.trim()});
      form.reset();field("new-worker").open=false;
      await loadPayroll();
    }catch(e){showToast(e.message);}finally{btn.disabled=false;}
  };
  field("workers").onclick=async ev=>{
    const btn=ev.target.closest("button");
    if(!btn||!payData)return;
    if(btn.dataset.person){
      workerId=btn.dataset.person;
      drawPayroll();
      field("worker-account").scrollIntoView({block:"start"});
    }else if(btn.dataset.archive){
      const p=payData.people.find(x=>x.id===btn.dataset.archive);
      if(p.active&&!confirm("Personel arşivlensin mi? Geçmiş kayıtlar korunur."))return;
      try{await operation("employeeStatus",{id:p.id,active:!p.active});await loadPayroll();}
      catch(e){showToast(e.message);}
    }
  };
  field("entry-form").onsubmit=async ev=>{
    ev.preventDefault();
    if(!payData||!workerId)return;
    const btn=field("pay-save");
    btn.disabled=true;
    try{
      await payWrite("addEntry",{employee:workerId,month:payData.month,kind:kind.value,date:field("pay-date").value,
        rate:field("pay-rate").valueAsNumber,units:field("pay-units").valueAsNumber,
        method:field("pay-method").value,note:field("pay-note").value});
      await loadPayroll();
      showToast("Personel hareketi kaydedildi.");
    }catch(e){showToast(e.message);}finally{btn.disabled=false;}
  };
  field("worker-lines").onclick=async ev=>{
    const id=ev.target.closest("[data-entry]")?.dataset.entry;
    if(!id||!confirm("Bu personel hareketi ve varsa giderlere yansıyan tutarı silinsin mi?"))return;
    try{await operation("removeEntry",{id});await loadPayroll();}
    catch(e){showToast(e.message);}
  };
}
async function loadPayroll(){
  const month=field("pay-month").value,version=++payVersion;
  payData=null;
  field("worker-account").hidden=true;
  field("pay-export").disabled=true;
  field("pay-summary").replaceChildren();
  field("workers").replaceChildren();
  field("pay-status").textContent="Personel kayıtları yükleniyor…";
  try{
    const data=await operation("payroll",{month});
    if(version!==payVersion)return;
    payData={...data,month};
    if(!data.people.some(p=>p.id===workerId))workerId=data.people.find(p=>p.active)?.id;
    field("pay-status").textContent="";
    field("pay-export").disabled=!data.entries.length;
    drawPayroll();
  }catch(e){if(version===payVersion)field("pay-status").textContent=e.message;}
}
function drawPayroll(){
  const {people,entries}=payData;
  const total=payrollTotals(entries);
  const balances=people.map(p=>payrollTotals(payRows(p.id)).balance);
  const due=balances.reduce((sum,b)=>sum+Math.max(b,0),0);
  field("pay-summary").innerHTML=[["Personel maliyeti",total.cost,"green"],["Ücret ve avans ödemeleri",total.paid,"blue"],["Ödenecek bakiye",due,"red"],["Ek giderler",total.extra,"blue"]]
    .map(([title,value,color])=>'<div class="dash-card '+color+'"><div class="dash-lbl">'+title+'</div><div class="dash-amt">'+money(value)+'</div></div>').join("");
  field("workers").innerHTML=people.map((p,i)=>'<div class="rank '+(workerId===p.id?"selected":"")+'"><span><strong>'+esc(p.name)+'</strong><small>'+esc(p.job)+(p.active?"":" · Arşivde")+'</small></span><b>'+dueText(balances[i])+'</b><button class="btn btn-outline" data-person="'+p.id+'">Detay</button><button class="btn btn-outline" data-archive="'+p.id+'">'+(p.active?"Arşivle":"Geri al")+'</button></div>').join("")||"<p>İlk çalışanı ekleyerek başlayın.</p>";
  const p=people.find(p=>p.id===workerId);
  field("worker-account").hidden=!p;
  if(!p){field("new-worker").open=true;return;}
  const rows=payRows(p.id),t=payrollTotals(rows);
  field("worker-title").textContent=p.name+" · "+p.job;
  field("worker-amounts").textContent="Hakediş "+money(t.earned)+" · Ödenen "+money(t.paid)+" · "+dueText(t.balance)+" · Ek gider "+money(t.extra);
  field("entry-form").hidden=!p.active;
  field("entry-form").reset();
  field("pay-date").value=dayKey(new Date());
  field("pay-kind").value=rows.some(r=>r.kind==="salary")?"payment":"salary";
  payPreview();
  field("worker-lines").innerHTML=rows.map(r=>'<div class="rank"><span>'+esc(payTypes[r.kind])+'<small>'+esc([r.entry_date.split("-").reverse().join("."),r.method,["daily","overtime"].includes(r.kind)?r.units+" × "+money(r.rate):"",r.note].filter(Boolean).join(" · "))+'</small></span><b>'+money(r.amount)+'</b><button class="btn btn-outline" data-entry="'+r.id+'">Sil</button></div>').join("")||"<p>Bu dönem için hareket yok.</p>";
}
function payPreview(){
  const k=field("pay-kind").value,multiple=["daily","overtime"].includes(k);
  field("pay-unit-box").hidden=!multiple;
  field("pay-unit-label").textContent=k==="daily"?"Gün":"Saat";
  field("rate-label").textContent=k==="daily"?"Günlük ücret (₺)":k==="overtime"?"Saatlik ücret (₺)":"Tutar (₺)";
  field("method-box").hidden=wages.includes(k);
  const amount=(multiple?field("pay-units").valueAsNumber:1)*field("pay-rate").valueAsNumber;
  field("pay-guide").textContent=(amount>0?money(amount)+" · ":"")+"Hakediş dönemi "+payData.month+" · "+(wages.includes(k)?"Ödeme yapıldığında ayrıca ücret ödemesi veya avans kaydedin.":"Gider ayı "+field("pay-date").value.slice(0,7));
}
function exportPayroll(){
  if(!payData)return;
  const rows=[["Dönem","Tarih","Personel","Görev","İşlem","Birim","Birim fiyat","Tutar","Ödeme yöntemi","Not"]];
  for(const r of payData.entries){
    const p=payData.people.find(p=>p.id===r.employee_id);
    rows.push([payData.month,r.entry_date,p.name,p.job,payTypes[r.kind],...[r.units,r.rate,r.amount].map(n=>String(n).replace(".",",")),r.method,r.note]);
  }
  const quote=v=>'"'+String(v).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\ufeff",rows.map(row=>row.map(quote).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  link.download="personel-"+payData.month+".csv";
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
