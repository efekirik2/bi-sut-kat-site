const { sb, withRestaurant, json } = require("./lib/supabase");

// GET (girişli): belirli tarih aralığında kapatılan hesapların özeti + listesi
// ?from=<ISO>&to=<ISO>  (verilmezse tüm kapatılan hesaplar)
exports.handler = withRestaurant(async (event, rid) => {
  if (event.httpMethod !== "GET") return json(405, { error: "Yöntem desteklenmiyor." });

  const q = event.queryStringParameters || {};
  const filter =
    "&restaurant_id=eq." + rid + "&tables.restaurant_id=eq." + rid + "&status=eq.closed&order=closed_at.desc" +
    (q.from ? "&closed_at=gte." + encodeURIComponent(q.from) : "") +
    (q.to ? "&closed_at=lt." + encodeURIComponent(q.to) : "");

  const detail = q.detail === "1";
  const items = detail ? ",order_items(name,quantity,price)&order_items.restaurant_id=eq." + rid : "";
  const path = "/orders?select=id,total,closed_at,payment_method,discount,customer,tables(name)" + items + filter.replace("closed_at.desc", "closed_at.desc,id.desc");
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const page = await sb(path + "&limit=500&offset=" + offset);
    rows.push(...page);
    if (page.length < 500) break;
  }
  const sales = new Map();
  for (const row of rows) {
    for (const item of row.order_items || []) {
      const p = sales.get(item.name) || { name: item.name, quantity: 0, amount: 0 };
      p.quantity += Number(item.quantity);
      p.amount += Number(item.quantity) * Number(item.price);
      sales.set(item.name, p);
    }
  }
  const products = [...sales.values()].sort((a,b) => b.quantity-a.quantity || b.amount-a.amount);

  const bills = (rows || []).map((o) => ({
    table: o.tables ? o.tables.name : "—",
    closed_at: o.closed_at,
    total: Number(o.total || 0),
    payment: o.payment_method || "",
    customer: o.customer || "",
    discount: Number(o.discount || 0),
  }));
  const total = bills.reduce((s, b) => s + b.total, 0);
  const discountTotal = bills.reduce((s, b) => s + b.discount, 0);
  const byMethod = { nakit: 0, kart: 0, cari: 0, diger: 0, belirsiz: 0 };
  bills.forEach((b) => {
    const m = (b.payment || "").toLowerCase();
    if (m === "nakit") byMethod.nakit += b.total;
    else if (m === "kart") byMethod.kart += b.total;
    else if (m === "cari") byMethod.cari += b.total;
    else if (m) byMethod.diger += b.total;
    else byMethod.belirsiz += b.total;
  });
  return json(200, { count: bills.length, total: total, discountTotal: discountTotal, byMethod, bills, products });
});
