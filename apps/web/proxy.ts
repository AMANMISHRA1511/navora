import { NextResponse, type NextRequest } from 'next/server'
import { requestSiteHost, siteByHost } from './lib/venue-site'

const storefrontPages=new Set(['/', '/account','/app','/reserve','/sign-in','/app.webmanifest','/app-worker','/app-icon/192','/app-icon/512'])
export async function proxy(req:NextRequest) {
  const path=req.nextUrl.pathname
  const host=requestSiteHost(req.headers.get('host'))
  if(host===null) return NextResponse.next()
  if(!storefrontPages.has(path)) return new NextResponse('Page not found',{status:404})
  try {
    const site=await siteByHost(host)
    if(!site) return new NextResponse('Venue domain not connected',{status:404})
    return NextResponse.next()
  } catch {
    return new NextResponse('The venue website is temporarily unavailable.',{status:503})
  }
}

export const config={matcher:['/((?!_next/|backend/|images/|fonts/|icon[.-]|brand-lotus\\.png).*)']}
