import { notFound } from 'next/navigation'
import { ApiError,serverRead,type Venue } from '../lib/api'
import { siteName,type VenueSite } from '../lib/venue-site'
import { stayFrom,type SearchInput } from '../lib/stays'
import { id } from '../../../packages/validation'
import { SignIn } from './auth'
import { StoreRecords,StoreInstall,StoreReservation } from './storefront'
import { VenuePage } from './venue'

async function publishedListing(site:VenueSite) {
  if(!site.branch.published) notFound()
  try { return await serverRead<Venue>('listings/'+encodeURIComponent(site.branch.slug)) }
  catch (error) { if(error instanceof ApiError&&error.status===404) notFound();throw error }
}

export async function VenueSiteHome({site,base,query}:{site:VenueSite;base:string;query:SearchInput}) {
  const title=siteName(site)
  if(!site.branch.published) return <section className="shell page venue-site-coming">
    <h1>{title}</h1><p>Opening soon. Customer {site.branch.type==='HOTEL'?'bookings':'orders'} will open after the listing is approved.</p>
  </section>
  const venue=await publishedListing(site)
  return <VenuePage initial={venue} stay={venue.type==='HOTEL'?stayFrom(query):undefined} storefront={{base,name:title}}/>
}

export function VenueSiteAccount({site,base,query}:{site:VenueSite;base:string;query:Record<string,unknown>}) {
  if(!site.branch.published) notFound()
  const hotel=site.branch.type==='HOTEL'
  return <StoreRecords base={base} branch={site.branch.id} hotel={hotel} focus={id.safeParse(query[hotel?'booking':'order']).data}/>
}

export function VenueSiteLogin({site,base,reserve=false}:{site:VenueSite;base:string;reserve?:boolean}) {
  if(!site.branch.published) notFound()
  return <SignIn next={base+(reserve&&site.branch.type==='RESTAURANT'?'/reserve':'/account')} demo={false} customerOnly/>
}

export async function VenueSiteReserve({site,base}:{site:VenueSite;base:string}) {
  if(site.branch.type!=='RESTAURANT') notFound()
  const venue=await publishedListing(site)
  if(!venue.reservationsEnabled) notFound()
  return <StoreReservation branch={venue.id} base={base}/>
}

export function VenueSiteInstall({site,base}:{site:VenueSite;base:string}) {
  return <StoreInstall base={base} name={siteName(site)} hotel={site.branch.type==='HOTEL'} play={site.playStoreUrl} indus={site.indusStoreUrl}/>
}
