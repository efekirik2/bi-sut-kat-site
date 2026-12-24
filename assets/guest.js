"use strict";
const tableKey = new URLSearchParams(location.hash.slice(1)).get("masa");
const requestIds = {};
const tracking = new Set();
async function guestRequest(action, extra={}) {
  const response=await fetch("/.netlify/functions/service",{
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({slug,key:tableKey,action,...extra})
  });
  const result=await response.json();
  if(!response.ok) throw new Error(result.error || "İşlem tamamlanamadı.");
  return result;
}
function ticketKey(kind){return "ticket-"+tableKey+"-"+kind;}
function remember(kind,id) {
  try {
    if(id) sessionStorage.setItem(ticketKey(kind),id);
    else sessionStorage.removeItem(ticketKey(kind));
  } catch {}
}
function track(kind,id) {
  if(tracking.has(kind))return;
  tracking.add(kind);
  remember(kind,id);
  const isOrder=kind==="order";
  const message=byId(kind+"-status");
  const button=byId(kind+"-send");
  button.disabled=true;
  async function check(){
    if(document.hidden){setTimeout(check,8000);return;}
    try {
      const {state}=await guestRequest("status",{id});
      if(state==="pending"){
        message.textContent=isOrder?"Siparişiniz personel onayını bekliyor.":"Garson çağrınız iletildi.";
        setTimeout(check,7000);
        return;
      }
      message.textContent=state==="approved" ?
        (isOrder?"Siparişiniz onaylandı ve adisyona eklendi.":"Garson çağrınız karşılandı.") :
        (isOrder?"Siparişiniz kabul edilmedi. Lütfen personelle görüşün.":"Çağrınız kapatıldı.");
      remember(kind,null);
      tracking.delete(kind);
      button.disabled=false;
    } catch {message.textContent="Durum kontrol edilemedi. Yeniden deneniyor…";setTimeout(check,15000);}
  }
  check();
}
async function submitTicket(kind) {
  const order=kind==="order";
  const button=byId(kind+"-send");
  if(button.disabled || (order&&!choices.size))return;
  const payload=order?{items:Array.from(choices.values(),c=>({id:c.item.id,quantity:c.qty,cents:c.cost})),note:byId("order-note").value.trim()}:{};
  const signature=JSON.stringify(payload);
  if(requestIds[kind]?.signature!==signature)requestIds[kind]={id:crypto.randomUUID(),signature};
  const id=requestIds[kind].id;
  button.disabled=true;
  const message=byId(kind+"-status");
  const feedback=order?byId("send-feedback"):message;
  feedback.textContent="Gönderiliyor…";
  if(order) modal.inert=true;
  try {
    await guestRequest(kind,{id,...payload});
    delete requestIds[kind];
    if(order){
      choices.clear();
      byId("chosen-items").replaceChildren();
      byId("order-note").value="";
      tray.hidden=true;
      feedback.textContent="";
      modal.close();
    }
    message.textContent=order?"Sipariş onaya gönderildi.":"Garson çağrınız iletildi.";
    track(kind,id);
  }catch(error){
    button.disabled=false;
    feedback.textContent=error.message;
  }finally{modal.inert=false;}
}
async function initTable(){
  if(!tableKey)return;
  const box=byId("table-service");
  box.hidden=false;
  const title=byId("table-label");
  try{
    const table=await guestRequest("identify");
    title.textContent="Masa · "+table.name;
    byId("waiter-send").hidden=false;
    byId("submit-order").hidden=false;
    byId("order-help").textContent=table.name+" için siparişiniz personel onayından sonra adisyona eklenir.";
    for(const kind of ["waiter","order"]){
      byId(kind+"-send").onclick=()=>submitTicket(kind);
      try{const id=sessionStorage.getItem(ticketKey(kind));if(id)track(kind,id);}catch{}
    }
  }catch{title.textContent="Masa doğrulanamadı. Kodu tekrar okutun veya garsona danışın.";}
}
initTable();
