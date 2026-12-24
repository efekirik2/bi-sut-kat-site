const test = require("node:test");
const assert = require("node:assert/strict");
const slugify = require("../assets/slug");
const db = require("../netlify/functions/lib/supabase");

test("Türkçe menü adresi", () => {
  assert.equal(slugify(" İstanbul ŞİŞ Köfte & Çığ "), "istanbul-sis-kofte-cig");
  assert.equal(slugify("a".repeat(39) + " b"), "a".repeat(39));
});

test("Restoran kayıt adresleri", async t => {
  t.mock.method(db, "requireAuth", async () => ({ id: "user" }));
  t.mock.method(db, "getUserRestaurant", async () => null);
  const writes = [];
  t.mock.method(db, "sb", async (path, options) => {
    if (!options) return path.includes("-2&") ? [] : [{ id: "taken" }];
    writes.push(path);
    return [{ id: "new", ...JSON.parse(options.body)[0] }];
  });
  const { handler } = require("../netlify/functions/restaurants");
  const post = slug => handler({ httpMethod: "POST", body: JSON.stringify({ name: "a".repeat(40), slug }) });
  assert.equal((await post("!!!")).statusCode, 400);
  assert.equal((await post("İstanbul")).statusCode, 409);
  assert.deepEqual(writes, []);
  const result = await post(" ");
  assert.equal(result.statusCode, 201);
  assert.equal(JSON.parse(result.body).restaurant.slug, "a".repeat(38) + "-2");
  assert.deepEqual(writes, ["/restaurants", "/restaurant_members"]);
});
