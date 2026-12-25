const { sb, withRestaurant, json } = require("./lib/supabase");

exports.handler = withRestaurant(async (event, rid) => {

  if (event.httpMethod === "DELETE") {
    const id = event.queryStringParameters && event.queryStringParameters.id;
    if (!id) return json(400, { error: "id gerekli." });
    await sb("/order_items?restaurant_id=eq." + rid + "&id=eq." + encodeURIComponent(id), { method: "DELETE" });
    return json(200, { ok: true });
  }

  return json(405, { error: "Yöntem desteklenmiyor." });
});
