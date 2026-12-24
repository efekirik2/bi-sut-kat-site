const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
test("QR menü fiyatları kuruş olarak hesaplanır", () => {
  const context = {document:{getElementById:()=>({}),querySelector:()=>({})},location:{pathname:"/r/test"}};
  vm.runInNewContext(fs.readFileSync("assets/menu.js","utf8").replace(/load\(\);\s*$/,""),context);
  for (const [price,cents] of [["₺260",26000],["1200",120000],["1.200,50 TL",120050],["12.75",1275],["Günlük",null],["",null]]) {
    assert.equal(context.unitPrice(price),cents);
  }
});

test("Ürün satışları ve adisyon indirimleri ayrı hesaplanır",async t=>{
  const db=require("../netlify/functions/lib/supabase");
  t.mock.method(db,"withRestaurant",fn=>event=>fn(event,"demo"));
  t.mock.method(db,"sb",async path=>{
    assert.ok(path.includes("&order_items.restaurant_id=eq.demo"));
    assert.ok(path.includes("&restaurant_id=eq.demo"));
    return [
      {total:45,discount:5,order_items:[{name:"Çay",quantity:2,price:25}]},
      {total:30,order_items:[{name:"Çay",quantity:1,price:30}]}
    ];
  });
  const result=await require("../netlify/functions/report").handler({httpMethod:"GET",queryStringParameters:{detail:"1"}});
  const data=JSON.parse(result.body);
  assert.deepEqual(data.products,[{name:"Çay",quantity:3,amount:80}]);
  assert.equal(data.total,75);
  assert.equal(data.discountTotal,5);
});
