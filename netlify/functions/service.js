const {personnel,staffExpenses}=require("./lib/personnel");
const {sb,json,withRestaurant,wrap}=require("./lib/supabase");
const uuid=x=>typeof x==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const invalid=()=>json(400,{error:"Bilgileri kontrol edin."});
const missing=()=>json(404,{error:"Masa veya istek bulunamadı."});
const label=(v,n)=>typeof v==="string"?v.trim().slice(0,n):"";
function price(s){
  let n=String(s).replace(/\s/g,"").replace(/^(?:₺|TL)|(?:₺|TL)$/gi,"");
  if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(n)) n=n.replaceAll(".","");
  return /^\d+(?:[.,]\d{1,2})?$/.test(n)?Number(n.replace(",",".")):null;
}
async function ticket(rid,table,b,items=[]){
  const state=await sb("/rpc/handle_ticket",{method:"POST",body:JSON.stringify({
    p_rid:rid,p_table:table,p_id:b.id,p_action:b.action,p_items:items,p_note:label(b.note,160)
  })});
  if(state==="missing")return missing();
  if(state==="busy")return json(429,{error:"Bekleyen talep var. Biraz sonra tekrar deneyin."});
  return json(200,{state});
}
function validCart(items){
  return Array.isArray(items)&&items.length>0&&items.length<=40&&items.every(i=>i&&Number.isInteger(i.quantity)&&i.quantity>=1&&i.quantity<=99);
}
async function guest(b){
  if(!uuid(b.key)||!/^([a-z0-9-]{1,80})$/.test(b.slug))return missing();
  const [t]=await sb("/tables?qr_key=eq."+b.key+"&select=id,name,restaurant_id,restaurants!inner(slug)&restaurants.slug=eq."+b.slug);
  if(!t)return missing();
  const rid=t.restaurant_id;
  if(b.action==="identify")return json(200,{name:t.name});
  if(!uuid(b.id))return invalid();
  if(b.action==="status"){
    const [request]=await sb("/table_requests?restaurant_id=eq."+rid+"&table_id=eq."+t.id+"&id=eq."+b.id+"&select=state");
    return request?json(200,request):missing();
  }
  if(b.action==="waiter")return ticket(rid,t.id,b);
  if(b.action!=="order"||!validCart(b.items))return invalid();
  const rows=(await Promise.all(["menu_items","featured_dishes"].map(table=>
    sb("/"+table+"?restaurant_id=eq."+rid+"&select=id,name,price")))).flat();
  const items=[];
  for(const line of b.items){
    const product=rows.find(p=>p.id===line.id);
    const amount=product&&price(product.price);
    if(!product||amount==null||Math.round(amount*100)!==line.cents)
      return json(409,{error:"Menü değişti. Sayfayı yenileyip yeniden seçin."});
    items.push({name:product.name,price:amount,quantity:line.quantity});
  }
  return ticket(rid,t.id,b,items);
}
const panel=withRestaurant(async(event,rid,role)=>{
  const b=event.payload;
  const scope="?restaurant_id=eq."+rid;
  if(b.action==="queue")return json(200,await sb("/table_requests"+scope+"&state=eq.pending&select=id,table_id,kind,items,note,created_at&order=created_at.asc"));
  if(["approved","rejected","staff"].includes(b.action)){
    if(!uuid(b.table)||!uuid(b.id))return invalid();
    if(b.action!=="staff")return ticket(rid,b.table,b);
    if(!validCart(b.items)||!b.items.every(i=>label(i.name,200)&&Number.isFinite(i.price)&&i.price>=0))return invalid();
    return ticket(rid,b.table,b,b.items);
  }
  if(role!=="owner")return json(403,{error:"İşletme sahibi yetkisi gerekiyor."});
  if(["payroll","addEmployee","employeeStatus","addEntry","removeEntry"].includes(b.action))return personnel(rid,b);
  if(b.action==="inventory")return json(200,await sb("/inventory"+scope+"&select=name,quantity,minimum&order=name.asc"));
  if(b.action==="count"){
    const name=label(b.name,200);
    if(!name||![b.quantity,b.minimum].every(v=>Number.isInteger(v)&&v>=0&&v<=1000000))return invalid();
    await sb("/inventory?on_conflict=restaurant_id,name",{method:"POST",headers:{Prefer:"resolution=merge-duplicates"},
      body:JSON.stringify([{restaurant_id:rid,name,quantity:b.quantity,minimum:b.minimum}])});
    return json(200,{ok:true});
  }
  if(b.action==="spend"){
    if(!uuid(b.id)||!/^\d{4}-\d\d-\d\d$/.test(b.date)||!label(b.category,50)||!Number.isFinite(b.amount)||b.amount<0.01||b.amount>999999999)return invalid();
    await sb("/expenses",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates"},body:JSON.stringify([{
      id:b.id,restaurant_id:rid,spent_on:b.date,amount:b.amount,category:label(b.category,50),note:label(b.note,160)
    }])});
    return json(201,{ok:true});
  }
  if(b.action==="expenses"){
    if(!/^\d{4}-(0[1-9]|1[012])$/.test(b.month))return invalid();
    const end=new Date(b.month+"-01T00:00:00Z");
    end.setUTCMonth(end.getUTCMonth()+1);
    const path="/expenses"+scope+"&spent_on=gte."+b.month+"-01&spent_on=lt."+end.toISOString().slice(0,10)+"&select=id,spent_on,amount,category,note&order=spent_on.desc,created_at.desc,id";
    const rows=[];
    for(;;){
      const page=await sb(path+"&limit=500&offset="+rows.length);
      rows.push(...page);
      if(page.length<500){
        const staff=await staffExpenses(rid,b.month+"-01",end.toISOString().slice(0,10));
        return json(200,rows.concat(staff).sort((a,b)=>b.spent_on.localeCompare(a.spent_on)));
      }
    }
  }
  if(b.action==="removeExpense"&&uuid(b.id)){
    await sb("/expenses"+scope+"&id=eq."+b.id,{method:"DELETE"});
    return json(200,{ok:true});
  }
  return invalid();
});
exports.handler=wrap(async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"POST gerekli."});
  if(!event.body||event.body.length>32000)return invalid();
  let b;
  try{b=JSON.parse(event.body);}catch{return invalid();}
  if(!b||typeof b.action!=="string")return invalid();
  try{
    if(b.key!==undefined)return await guest(b);
    return await panel({...event,payload:b});
  }catch{return json(500,{error:"İşlem tamamlanamadı. Tekrar deneyin."});}
});
