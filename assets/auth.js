/* ============================================================
   RMAuth — platform için ortak Supabase Auth istemcisi.
   Kullanım: önce supabase-js UMD'yi, sonra bu dosyayı yükle.
   window.RMAuth.* ile erişilir.
   ============================================================ */
(function () {
  let _client = null;
  let _ready = null;

  async function getClient() {
    if (_client) return _client;
    if (!_ready) {
      _ready = (async function () {
        const res = await fetch("/.netlify/functions/config", { cache: "no-store" });
        const cfg = await res.json();
        if (!cfg.supabaseUrl || !cfg.anonKey) {
          throw new Error("Supabase yapılandırması eksik (SUPABASE_ANON_KEY ayarlı mı?).");
        }
        if (!window.supabase || !window.supabase.createClient) {
          throw new Error("supabase-js yüklenmedi (CDN script'i eksik).");
        }
        _client = window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, storageKey: "rm-auth" },
        });
        return _client;
      })();
    }
    return _ready;
  }

  async function getSession() {
    const c = await getClient();
    const { data } = await c.auth.getSession();
    return (data && data.session) || null;
  }

  async function getToken() {
    const s = await getSession();
    return s ? s.access_token : null;
  }

  async function signUp(email, password) {
    const c = await getClient();
    return await c.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + "/login.html" } });
  }

  async function signIn(email, password) {
    const c = await getClient();
    return await c.auth.signInWithPassword({ email: email, password: password });
  }

  async function signOut() {
    const c = await getClient();
    try { await c.auth.signOut(); } catch (e) {}
  }

  // Giriş gereken sayfalarda: oturum yoksa /login'e yönlendirir.
  async function requireSession(loginPath) {
    const s = await getSession();
    if (!s) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.href = (loginPath || "/login.html") + "?next=" + next;
      return null;
    }
    return s;
  }

  // Bearer token ekleyerek fetch yapar.
  async function authedFetch(url, options) {
    options = options || {};
    const token = await getToken();
    const headers = Object.assign({}, options.headers || {});
    if (token) headers["Authorization"] = "Bearer " + token;
    return fetch(url, Object.assign({}, options, { headers: headers }));
  }

  window.RMAuth = {
    getClient: getClient,
    getSession: getSession,
    getToken: getToken,
    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    requireSession: requireSession,
    authedFetch: authedFetch,
  };
})();
