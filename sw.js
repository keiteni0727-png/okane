/* オフラインでも開けるようにする
   ・入口（index.html）は毎回サーバーに確認する（新しい版があればすぐ使う）。だめなら前回の控え
   ・版の番号（?v=）が付いた自分のファイルは、控えがあればそれをすぐ使う（中身が変わると版の番号も変わるので古くならない）
   ・Firebase の部品・フォントは別の控えに入れ、公開しても消さない（毎回取り直さない） */
const CACHE = "okane-ui1209b";
const LIB = "okanelib-1";
const SHELL = ["./", "manifest.json", "icon-180.png", "icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => (k.startsWith("okane-") && k !== CACHE) || (k.startsWith("okanelib-") && k !== LIB)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET") return;
  const own = u.origin === location.origin;
  const lib = u.hostname === "www.gstatic.com" || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (!own && !lib) return; /* Firebase との通信などは触らない */
  const put = name => res => { if (res && (res.ok || res.type === "opaque")) { const c = res.clone(); caches.open(name).then(x => x.put(r, c)); } return res; };
  if (lib) e.respondWith(caches.match(r, { cacheName: LIB }).then(hit => hit || fetch(r).then(put(LIB))));
  else if (u.searchParams.has("v")) e.respondWith(caches.match(r, { cacheName: CACHE }).then(hit => hit || fetch(r).then(put(CACHE))));
  else e.respondWith(fetch(r.url, { cache: "no-cache", credentials: "same-origin" }).then(put(CACHE)).catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit || caches.match("./"))));
});
