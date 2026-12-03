import type { MetadataRoute } from 'next'
import { serverRead,type Listing } from '../lib/api'
export const dynamic='force-dynamic'
export default async function sitemap():Promise<MetadataRoute.Sitemap> {
  const origin=process.env.SITE_URL??'http://localhost:3000'
  const listings=await serverRead<Listing[]>('listings?limit=80').catch(()=>[])
  return ['','/reserve','/events'].map(path=>({url:origin+path})).concat(listings.map(x=>({url:origin+'/'+(x.type==='HOTEL'?'hotels':'restaurants')+'/'+x.slug})))
}
