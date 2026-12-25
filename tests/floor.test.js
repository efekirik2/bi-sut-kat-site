const {test}=require("node:test"),assert=require("node:assert/strict");
const db=require("../netlify/functions/lib/supabase");
const rid=crypto.randomUUID(),table=crypto.randomUUID(),id=crypto.randomUUID();
test("Salon ve katalog değişiklikleri işletme sahibine aittir",async t=>{
  let role="staff";
  t.mock.method(db,"withRestaurant",fn=>event=>fn(event,rid,role));
  const mock=t.mock.method(db,"sb",async(path,opt)=>{
    if(path==="/rpc/save_floor"){assert.equal(JSON.parse(opt.body).p_rid,rid);return "ok";}
    if(path.includes("/tables?"))return [{id:table}];
    if(path.includes("/menu_items?"))return [{id:"x",name:"Çay",price:"₺25,50"}];
    if(path.includes("/featured_dishes?"))return [];
    if(path==="/rpc/handle_ticket"){
      assert.deepEqual(JSON.parse(opt.body).p_items,[{name:"Çay",quantity:2,price:25.5}]);
      return "approved";
    }
    throw Error(path);
  });
  const tables=require("../netlify/functions/tables").handler;
  const menu=require("../netlify/functions/menu").handler;
  const row={name:"A",slot:0,seats:4,id:table,active:true};
  const save=rows=>tables({httpMethod:"PUT",queryStringParameters:{plan:"1"},body:JSON.stringify({version:0,width:4,rows})});
  assert.equal((await save([row])).statusCode,403);
  assert.equal((await menu({httpMethod:"PUT"})).statusCode,403);
  role="owner";
  assert.equal((await save([row,{...row,id:null,name:"B"}])).statusCode,400);
  assert.equal(mock.mock.callCount(),0);
  assert.equal((await save([row])).statusCode,200);
  process.env.SUPABASE_URL="https://example.invalid";
  t.mock.method(db,"wrap",fn=>fn);
  const service=require("../netlify/functions/service").handler;
  const submit=cents=>service({httpMethod:"POST",body:JSON.stringify({action:"staff",table,id,items:[{id:"x",name:"Başka",price:1,quantity:2,cents}]})});
  assert.equal((await submit(100)).statusCode,409);
  assert.equal((await submit(2550)).statusCode,200);
});
