import type { NextRequest } from 'next/server'
import { requestSiteHost, siteByHost, type VenueSite } from './venue-site'
import { storefrontHostHeader, storefrontSecret, storefrontSignature, storefrontSignatureHeader, storefrontTimeHeader } from '../../../packages/config/storefront-signature'

const authRoutes=new Set(['auth/me','auth/register','auth/login','auth/guest','auth/logout'])
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const safeBody=(body:string|undefined)=>{
  try {
    const decoded=JSON.parse(body??'null')
    return decoded&&typeof decoded==='object'&&!Array.isArray(decoded)?decoded:null
  } catch {return null}
}
function allowedRoute(site:VenueSite,method:string,path:string[],query:URLSearchParams,body:string|undefined) {
  const [part,a,b,c]=path
  const {id,slug,type}=site.branch
  const restaurant=type==='RESTAURANT'
  const shopRecords=restaurant?'orders':'bookings'
  const key=path.join('/')
  const get=method==='GET'
  if(authRoutes.has(key)) {
    if(get) return key==='auth/me'
    if(key==='auth/login'&&typeof safeBody(body)?.email!=='string') return false
    return key!=='auth/me'
  }
  if(get&&part==='health'&&path.length===1) return true
  if(get&&key==='listings/'+slug) return true
  if(get&&key==='listings/'+id+'/'+(restaurant?'order-timing':'availability')) return true
  if(restaurant&&get&&key==='reservations/'+id+'/slots') return true
  if(!get&&path.length===1&&(part===shopRecords||restaurant&&part==='reservations')) {
    return safeBody(body)?.branchId===id
  }
  const scope=get&&part===shopRecords&&(!a||uuid.test(a)&&(!b||restaurant&&b==='timing'&&!c))||
    get&&part==='invoices'&&Boolean(a&&uuid.test(a))&&b==='pdf'&&!c||
    !get&&part==='payment'&&a===(restaurant?'order':'booking')&&Boolean(b&&uuid.test(b))&&!c||
    restaurant&&(get&&key==='me/reservations'||!get&&part==='me'&&a==='reservations'&&Boolean(b&&uuid.test(b))&&c==='cancel'&&path.length===4)
  if(scope) query.set('branchId',id)
  return scope
}

export async function scopeStorefront(req:NextRequest,path:string[],endpoint:URL,headers:Headers,body:string|undefined) {
  const authority=req.headers.get('host')
  const host=requestSiteHost(authority)
  if(host===null) return null
  const secret=storefrontSecret()
  const site=secret?await siteByHost(host):null
  if(!secret||!site||!allowedRoute(site,req.method,path,endpoint.searchParams,body)) return 404
  const origin=req.headers.get('origin')
  if(req.method!=='GET'&&origin) {
    try {
      const url=new URL(origin)
      if(!['https:','http:'].includes(url.protocol)||url.host.toLowerCase()!==authority?.toLowerCase()) return 403
    } catch { return 403 }
  }
  const time=Math.floor(Date.now()/1000).toString()
  headers.delete('origin')
  headers.set(storefrontHostHeader,host)
  headers.set(storefrontTimeHeader,time)
  headers.set(storefrontSignatureHeader,storefrontSignature(secret,host,time,req.method,endpoint.pathname+endpoint.search))
  return null
}
