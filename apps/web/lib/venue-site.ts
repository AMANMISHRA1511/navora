import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { configuredHost, domainName } from '../../../packages/config/domains'
import { ApiError, serverRead, type Listing } from './api'

export type VenueSite={
  displayName:string|null;accent:string;playStoreUrl:string|null;indusStoreUrl:string|null;activeHost:string|null;
  branch:Pick<Listing,'id'|'slug'|'name'|'city'|'image'|'description'|'type'>&{published:boolean}
}
export const siteName=(site:VenueSite)=>site.displayName??site.branch.name
export const pathForStore=(slug:string)=>'/site/'+encodeURIComponent(slug)

export function requestSiteHost(authority:string|null) {
  if(process.env.NAVORA_CUSTOM_DOMAINS!=='true') return null
  if(!authority||/[\s/@?#\\]/.test(authority)) return ''
  const host=configuredHost('http://'+authority)
  const platform=configuredHost(process.env.SITE_URL)??'localhost'
  const locals=['localhost','127.0.0.1','[::1]']
  if(host===platform||host&&locals.includes(host)&&locals.includes(platform)) return null
  return host?domainName(host)??'':''
}

export async function siteByHost(host:string) {
  if(!host) return null
  try { return await serverRead<VenueSite>('venue-sites/domain/'+encodeURIComponent(host)) }
  catch(error) { if(error instanceof ApiError&&error.status===404) return null;throw error }
}
export const siteBySlug=cache(async (slug:string)=>{
  try { return await serverRead<VenueSite>('venue-sites/'+encodeURIComponent(slug)) }
  catch(error) { if(error instanceof ApiError&&error.status===404) return null;throw error }
})
export const siteForRequest=cache(async()=>{
  const host=requestSiteHost((await headers()).get('host'))
  if(host===null) return null
  const site=await siteByHost(host)
  if(!site) notFound()
  return site
})
