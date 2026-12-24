const {sb,json}=require("./supabase");
const {payTypes,wages}=require("../../../assets/pay-types");
const validMonth=m=>typeof m==="string"&&/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const validDate=d=>typeof d==="string"&&validMonth(d.slice(0,7))&&/^\d{4}-\d\d-\d\d$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const clean=v=>typeof v==="string"?v.trim().slice(0,120):"";
const validNumber=(n,max)=>Number.isFinite(n)&&n>0&&n<=max&&Math.abs(n*100-Math.round(n*100))<0.00001;
async function all(path){
  const rows=[];
  for(;;){
    const page=await sb(path+"&limit=500&offset="+rows.length);
    rows.push(...page);
    if(page.length<500)return rows;
  }
}
async function staffExpenses(rid,start,end){
  const entries=await all("/staff_entries?restaurant_id=eq."+rid+"&entry_date=gte."+start+"&entry_date=lt."+end+
    "&kind=not.in.("+wages.join(",")+")&select=id,entry_date,amount,kind,method,employees(name)&order=entry_date.desc,id");
  return entries.map(e=>({id:e.id,spent_on:e.entry_date,amount:e.amount,category:"Personel",staff:true,
    note:[e.employees.name,payTypes[e.kind],e.method].join(" · ")}));
}
async function personnel(rid,b){
  const bad=()=>json(400,{error:"Personel, dönem ve tutar bilgilerini kontrol edin."});
  const scope="?restaurant_id=eq."+rid;
  const post=(table,row)=>sb("/"+table,{method:"POST",headers:{Prefer:"resolution=ignore-duplicates"},body:JSON.stringify([{...row,id:b.id,restaurant_id:rid}])});
  if(b.action==="payroll"&&validMonth(b.month)){
    const [people,entries]=await Promise.all([
      all("/employees"+scope+"&select=id,name,job,active&order=name,id"),
      all("/staff_entries"+scope+"&period=eq."+b.month+"-01&select=id,employee_id,kind,units,rate,amount,entry_date,method,note&order=entry_date.desc,created_at.desc,id")
    ]);
    return json(200,{people,entries});
  }
  if(!uuid(b.id))return bad();
  if(b.action==="addEmployee"&&clean(b.name)&&clean(b.job)){
    await post("employees",{name:clean(b.name),job:clean(b.job)});
  }else if(b.action==="employeeStatus"&&typeof b.active==="boolean"){
    await sb("/employees"+scope+"&id=eq."+b.id,{method:"PATCH",body:JSON.stringify({active:b.active})});
  }else if(b.action==="removeEntry"){
    await sb("/staff_entries"+scope+"&id=eq."+b.id,{method:"DELETE"});
  }else if(b.action==="addEntry"){
    const units=["daily","overtime"].includes(b.kind)?b.units:1;
    const method=wages.includes(b.kind)?"":b.method;
    if(!uuid(b.employee)||!validMonth(b.month)||!validDate(b.date)||!Object.hasOwn(payTypes,b.kind)||
       !validNumber(units,9999)||!validNumber(b.rate,99999999)||units*b.rate<0.01||
       (!wages.includes(b.kind)&&!["Nakit","Banka","Kart"].includes(method)))return bad();
    const [person]=await sb("/employees"+scope+"&id=eq."+b.employee+"&select=id");
    if(!person)return bad();
    try{
      await post("staff_entries",{employee_id:b.employee,period:b.month+"-01",entry_date:b.date,kind:b.kind,units,rate:b.rate,method,note:clean(b.note)});
    }catch(e){
      if(e.message.includes("staff_salary_once"))return json(409,{error:"Bu dönem için maaş zaten kayıtlı."});
      throw e;
    }
  }else return bad();
  return json(200,{ok:true});
}
module.exports={personnel,staffExpenses};
