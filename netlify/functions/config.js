// Herkese açık istemci yapılandırması: Supabase URL + ANON anahtarı.
// ANON anahtarı tarayıcıda kullanılmak üzere tasarlanmıştır (public, güvenli).
// service_role anahtarı ASLA burada döndürülmez.
exports.handler = async () => {
  const url = (process.env.SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/, "");
  const anon = (process.env.SUPABASE_ANON_KEY || "").trim();
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({ supabaseUrl: url, anonKey: anon }),
  };
};
