const offlinePage='/offline.html'
const offlineCache='navora-offline-v2'

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(offlineCache).then(cache=>cache.add(offlinePage)))
})
self.addEventListener('activate',event=>{
  event.waitUntil(self.clients.claim())
})
self.addEventListener('fetch',event=>{
  if(event.request.mode!=='navigate')return
  event.respondWith(fetch(event.request).catch(async()=>{
    return await caches.match(offlinePage) || new Response('Navora is offline.',{status:503})
  }))
})
