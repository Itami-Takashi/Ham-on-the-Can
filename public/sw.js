// Increment for releases that change app code or previously published lessons.
// Added readings are picked up in the background, even between releases.
const prefix = 'ham100-'
const cacheName = prefix + '1'
const shell = ['/', '/app.js', '/style.css', '/ham.svg', '/icon.svg',
  '/manifest.webmanifest', '/study.js', '/data/questions.json', '/data/lessons.json',
  ...[1,2,3].map(n => '/figures/T-'+n+'.svg'), ...[180,192,512].map(n => '/icons/'+n+'.png')]
const readings = Array.from({length:100}, (_,i) => '/data/readings/'+String(i+1).padStart(3,'0')+'.json')
let downloading
async function fill() {
  const cache = await caches.open(cacheName)
  const missing = []
  for (const url of readings) if (!await cache.match(url)) missing.push(url)
  for (let i=0; i<missing.length; i+=6) {
    await Promise.allSettled(missing.slice(i,i+6).map(async url => {
      const res = await fetch(url, {cache:'reload',signal:AbortSignal.timeout(12000)})
      if (res.ok && (await res.clone().json()).reading) await cache.put(url, res)
    }))
  }
  const count = (await cache.keys()).filter(req=>readings.includes(new URL(req.url).pathname)).length
  for (const client of await self.clients.matchAll()) client.postMessage({readings:count})
}
function download() {
  downloading ??= fill().finally(() => { downloading = null })
  return downloading
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(path => new Request(path, {cache:'reload'})))))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name)
    await self.clients.claim()
  })())
})
self.addEventListener('message', event => {
  if (event.data === 'download') event.waitUntil(download())
  // On reconnect, retry files missed earlier in an unfinished download.
  if (event.data === 'retry') event.waitUntil(Promise.resolve(downloading).then(download,download))
})
self.addEventListener('fetch', event => {
  const {request} = event
  const url = new URL(request.url)
  const path = url.pathname === '/index.html' ? '/' : url.pathname
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      (!shell.includes(path) && !readings.includes(path))) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const hit = await cache.match(path)
    if (hit) return hit
    const response = await fetch(request)
    if (response.ok && readings.includes(path) && response.headers.get('content-type')?.includes('json')) {
      await cache.put(path, response.clone())
    }
    return response
  })())
})
