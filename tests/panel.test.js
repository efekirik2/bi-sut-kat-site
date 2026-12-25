const test = require("node:test");
const assert = require("node:assert/strict");
process.env.SUPABASE_URL = "https://test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";

function run(fn, account, method = "GET", body = {}, expected = account) {
  return require("../netlify/functions/" + fn).handler({
    httpMethod: method,
    headers: { authorization: "Bearer " + account, "x-restaurant-id": expected },
    queryStringParameters: { panel: "1", r: "other", id: "foreign" },
    body: JSON.stringify(body)
  });
}

for (const account of ["alpha", "beta"]) {
  test(account + " panel üyeliği ve restoran sınırları", async t => {
    const queries = [];
    t.mock.method(global, "fetch", async (url, options) => {
      const { pathname, searchParams: q } = new URL(url);
      const table = pathname.split("/").pop();
      if (table === "user") return Response.json({ id: options.headers.Authorization.split(" ")[1] });
      if (table === "restaurant_members") {
        const id = q.get("user_id").slice(3);
        return Response.json(id === "none" ? [] : [{restaurant_id:id, role:"owner"}]);
      }
      const body = options.body && JSON.parse(options.body);
      queries.push({ table, q, body, method:options.method });
      if (table === "restaurants") return Response.json([{id:q.get("id").slice(3),name:account,slug:account}]);
      if (table === "tables") return Response.json(q.get("id") === "eq.foreign" ? [] : [{id:account,name:account}]);
      if (table === "orders" && q.has("table_id")) return Response.json(q.get("table_id")==="eq.foreign" ? [] : [{id:"open"}]);
      if (table === "order_items") return Response.json([{price:5,quantity:2}]);
      return Response.json([]);
    });
    for (const fn of ["tables","menu","settings","report","order-items","order-close"]) {
      assert.equal((await run(fn, account, "GET", {}, "wrong")).statusCode,403);
      assert.equal((await run(fn, "none")).statusCode,403);
    }
    assert.equal(queries.length,0);
    assert.equal((await run("tables",account,"PATCH",{order:["foreign"]})).statusCode,405);
    assert.equal((await run("order-items",account,"POST",{table_id:"foreign",name:"Çay",quantity:1,price:5})).statusCode,405);
    assert.equal((await run("order-close",account,"POST",{table_id:"foreign"})).statusCode,404);
    assert.ok(queries.every(row => !row.method));
    for (const fn of ["tables","menu","settings","report"]) {
      const result = await run(fn,account);
      assert.equal(result.statusCode,200,result.body);
      if (fn === "menu") assert.equal(JSON.parse(result.body).restaurant.slug, account);
    }
    assert.equal((await run("tables",account,"POST",{name:"A"})).statusCode,405);
    assert.equal((await run("order-items",account,"POST",{table_id:account,name:"Çay",quantity:1,price:5})).statusCode,405);
    assert.equal((await run("settings",account,"PUT",{logo:"sample"})).statusCode,200);
    assert.equal((await run("menu",account,"PUT")).statusCode,200);
    assert.equal(JSON.parse((await run("order-close",account,"POST",{table_id:account})).body).total,10);
    assert.equal((await run("order-items",account,"DELETE")).statusCode,200);
    assert.equal((await run("order-items",account,"PATCH",{price:1})).statusCode,405);
    assert.equal((await run("tables",account,"DELETE")).statusCode,405);
    for (const {table,q,body,method} of queries) {
      if (table === "replace_menu") assert.equal(body.p_restaurant_id,account);
      else if (method === "POST") assert.equal(body[0].restaurant_id,account);
      else assert.equal(q.get(table === "restaurants" ? "id" : "restaurant_id"),"eq."+account,table);
    }
  });
}
