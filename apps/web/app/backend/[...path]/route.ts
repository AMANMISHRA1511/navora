import { NextRequest } from 'next/server'
import { scopeStorefront } from '../../../lib/venue-site-gateway'

const resources=new Set(['brand','health','listings','auth','me','orders','bookings','reservations','tables','guest','payment','reviews','businesses','events','ops','platform','venue-access','invoices'])
async function proxy(req:NextRequest,{params}:{params:Promise<{path:string[]}>}) {
  const {path}=await params
  if(!resources.has(path[0])||path.some(part=>!part||part==='.'||part==='..')) return Response.json({message:'Route not found.'},{status:404})
  const endpoint=new URL((process.env.API_INTERNAL_URL??'http://127.0.0.1:4000')+'/'+path.map(encodeURIComponent).join('/')+req.nextUrl.search)
  try {
    const headers=new Headers()
    for(const key of ['cookie','origin','content-type','x-aurevia-client','idempotency-key']) {
      const value=req.headers.get(key)
      if(value) headers.set(key,value)
    }
    const upload=path.length===3&&path[0]==='ops'&&path[2]==='verification-files'
    const sizeLimit=(upload?720:96)*1024
    if(Number(req.headers.get('content-length'))>sizeLimit) return Response.json({message:'Request is too large.'},{status:413})
    const body=req.method==='GET'||req.method==='HEAD'?undefined:await req.text()
    if(body&&Buffer.byteLength(body)>sizeLimit) return Response.json({message:'Request is too large.'},{status:413})
    const status=await scopeStorefront(req,path,endpoint,headers,body)
    if(status) return Response.json({message:status===403?'The request origin could not be verified.':'Route not found.'},{status})
    const result=await fetch(endpoint,{method:req.method,headers,body,cache:'no-store',signal:AbortSignal.timeout(18000),redirect:'manual'})
    const out=new Headers({'Cache-Control':'no-store','Content-Type':result.headers.get('content-type')??'application/json'})
    const disposition=result.headers.get('content-disposition')
    if(disposition) out.set('Content-Disposition',disposition)
    out.set('X-Content-Type-Options','nosniff')
    for(const cookie of result.headers.getSetCookie()) out.append('Set-Cookie',cookie)
    return new Response(result.body,{status:result.status,headers:out})
  } catch {
    return Response.json({message:'The service is temporarily unavailable.'},{status:503})
  }
}
export const GET=proxy
export const POST=proxy
