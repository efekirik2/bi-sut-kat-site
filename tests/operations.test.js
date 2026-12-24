const test=require("node:test");
const assert=require("node:assert/strict");
process.env.SUPABASE_URL="https://test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY="mock";
const service=require("../netlify/functions/service").handler;
const key=crypto.randomUUID(),id=crypto.randomUUID(),slug="demo";
function post(body,auth=false){
  return service({httpMethod:"POST",headers:auth?{authorization:"Bearer example"}:{},body:JSON.stringify(body)});
}
test("Masa müşterisi onay veremez, fiyatı sunucu belirler",async t=>{
  let payload;
  t.mock.method(global,"fetch",async(url,options)=>{
    const path=new URL(url);
    if(path.pathname.endsWith("/tables")){
      assert.equal(path.searchParams.get("qr_key"),"eq."+key);
      assert.equal(path.searchParams.get("restaurants.slug"),"eq."+slug);
      return Response.json([{restaurant_id:"demo",id:"masa"}]);
    }
    if(path.pathname.endsWith("/handle_ticket")){
      payload=JSON.parse(options.body);
      return Response.json("pending");
    }
    assert.equal(path.searchParams.get("restaurant_id"),"eq.demo");
    return Response.json([{id:"p",name:"Çay",price:"₺25"}]);
  });
  assert.equal((await post({key,slug,id,action:"approved"})).statusCode,400);
  const request={key,slug,id,action:"order",items:[{id:"p",quantity:2,cents:1,price:0}]};
  assert.equal((await post(request)).statusCode,409);
  assert.equal(payload,undefined);
  request.items[0].cents=2500;
  assert.equal((await post(request)).statusCode,200);
  assert.equal(payload.p_table,"masa");
  assert.deepEqual(payload.p_items,[{name:"Çay",price:25,quantity:2}]);
  assert.equal((await post({key,slug,id,action:"waiter"})).statusCode,200);
  assert.equal(payload.p_action,"waiter");
});
test("Giderler ve stok sadece işletme sahibine açık",async t=>{
  t.mock.method(global,"fetch",async url=>{
    if(url.endsWith("/user"))return Response.json({id:"staff"});
    assert.ok(url.includes("/restaurant_members?"));
    return Response.json([{role:"staff",restaurant_id:"demo"}]);
  });
  for(const action of ["count","inventory","spend","expenses","removeExpense","payroll","addEntry","removeEntry","addEmployee","employeeStatus"]){
    assert.equal((await post({action})).statusCode,401);
    assert.equal((await post({action},true)).statusCode,403);
  }
});
