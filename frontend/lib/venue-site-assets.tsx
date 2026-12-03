import { ImageResponse } from 'next/og'
import { siteName,type VenueSite } from './venue-site'

export function siteManifest(site:VenueSite,base:string) {
  return Response.json({
    id:base||'/',start_url:base||'/',scope:base||'/',display:'standalone',
    name:siteName(site),short_name:Array.from(siteName(site)).slice(0,20).join(''),
    background_color:'#fffaf3',theme_color:site.accent,
    icons:[192,512].map(size=>({src:base+'/app-icon/'+size,sizes:size+'x'+size,type:'image/png',purpose:'any maskable'})),
  },{headers:{'Content-Type':'application/manifest+json','Cache-Control':'no-cache'}})
}

export function siteIcon(site:VenueSite,raw:string) {
  if(raw!=='192'&&raw!=='512') return new Response(null,{status:404})
  const size=Number(raw)
  const initials=siteName(site).split(/\s+/).filter(Boolean).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase()
  return new ImageResponse(
    <div style={{width:'100%',height:'100%',display:'flex',alignItems:'center',justifyContent:'center',background:site.accent,color:'#fff',fontSize:size*0.33,fontWeight:'bold',textShadow:'0 2px 6px #150617'}}>{initials}</div>,
    {width:size,height:size,headers:{'Cache-Control':'no-cache'}},
  )
}

export function siteWorker(base:string) {
  const worker=`
const base=${JSON.stringify(base)};
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.mode!=='navigate'||url.origin!==self.location.origin) return;
  if(base&&url.pathname!==base&&!url.pathname.startsWith(base+'/')) return;
  event.respondWith(fetch(event.request).catch(()=>new Response('You are offline. Reconnect to continue using this venue app.',{
    status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
  })));
});
`
  return new Response(worker,{headers:{'Content-Type':'application/javascript','Service-Worker-Allowed':base||'/','Cache-Control':'no-cache'}})
}
