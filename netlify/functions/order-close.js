const { sb, withRestaurant, json } = require("./lib/supabase");

// Sipariş kapatma yaması. Opsiyonel kolonlar (customer, discount) veritabanında
// henüz yoksa onları kademeli çıkararak tekrar dener; status/closed_at/total
// (indirim düşülmüş toplam) her zaman yazılır — böylece migration yapılmadan da
// bozulmadan çalışır, migration sonrası tam kayıt tutulur.
async function patchOrder(orderId, patch, rid) {
  const drops = [[], ["discount"], ["discount", "customer"], ["discount", "customer", "payment_method"]];
  let lastErr;
  for (const dropKeys of drops) {
    const p = { ...patch };
    dropKeys.forEach((k) => delete p[k]);
    try {
      await sb("/orders?restaurant_id=eq." + rid + "&id=eq." + orderId, { method: "PATCH", body: JSON.stringify(p) });
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

exports.handler = withRestaurant(async (event, rid) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Yöntem desteklenmiyor." });

  const body = JSON.parse(event.body || "{}");
  const tableId = body.table_id;
  if (!tableId) return json(400, { error: "table_id gerekli." });

  const openOrders = await sb("/orders?restaurant_id=eq." + rid + "&table_id=eq." + encodeURIComponent(tableId) + "&status=eq.open&select=id");
  if (!openOrders || !openOrders.length) {
    return json(404, { error: "Bu masada açık sipariş yok." });
  }
  const orderId = openOrders[0].id;

  const items = await sb("/order_items?restaurant_id=eq." + rid + "&order_id=eq." + orderId + "&select=price,quantity");
  const gross = (items || []).reduce((sum, i) => sum + Number(i.price) * i.quantity, 0);

  let discount = Number(body.discount) || 0;
  if (discount < 0) discount = 0;
  if (discount > gross) discount = gross;
  const total = gross - discount;

  const patch = {
    status: "closed",
    closed_at: new Date().toISOString(),
    total,
  };
  const paymentMethod = (body.payment_method || "").trim();
  if (paymentMethod) patch.payment_method = paymentMethod;
  const customer = (body.customer || "").trim();
  if (customer) patch.customer = customer;
  if (discount > 0) patch.discount = discount;

  await patchOrder(orderId, patch, rid);

  return json(200, { ok: true, total, discount, gross });
});
