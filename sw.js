// 离线缓存：程序文件预先缓存；地图瓦片看过的会缓存（离线时可显示看过的区域）。
// index.html の script / css は「?v=版」付きで読む。版を上げるときは index.html の ?v= と下の V を同時に変える
const V = '1.2.2';
const APP_CACHE = 'nest-app-v' + V;
const TILE_CACHE = 'nest-tiles-v1';
const APP_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'icon.svg',
  ...['style.css', 'i18n.js', 'kmz.js', 'drive.js', 'store.js', 'photos.js', 'offline.js', 'seasons.js', 'status.js', 'app.js'].map((f) => `${f}?v=${V}`),
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js',
];
const TILE_HOSTS = ['cyberjapandata.gsi.go.jp', 'tile.openstreetmap.org'];

self.addEventListener('install', (e) => {
  // ブラウザの HTTP キャッシュ（古い版が残っていることがある）を使わずに取る
  e.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k !== APP_CACHE && k !== TILE_CACHE).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (TILE_HOSTS.includes(url.hostname)) {
    // 瓦片：先用缓存，没有再联网并存起来
    e.respondWith(caches.open(TILE_CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  // 只缓存本站和 unpkg 的程序文件；Google 登录、网盘数据等一律不经过缓存
  if (url.origin !== self.location.origin && url.hostname !== 'unpkg.com') return;
  // 程序文件：联网优先（方便更新），断网时用缓存
  // 本站の文件はブラウザの HTTP キャッシュを通さない（新旧の版が混ざって保存できなくなるのを防ぐ。v1.2.1）
  const got = url.origin === self.location.origin ? fetch(url.href, { cache: 'no-cache' }) : fetch(e.request);
  e.respondWith(got.then((res) => {
    if (res.ok) caches.open(APP_CACHE).then((c) => c.put(e.request, res.clone()));
    return res;
  }).catch(() => caches.match(e.request)));
});
