import { siteForRequest } from '../lib/venue-site'
import { VenueSiteHome } from '../components/venue-site-pages'
import type { SearchInput } from '../lib/stays'
import Link from 'next/link'
import { Destinations, FoodHero, RestaurantShowcase, StayShowcase } from '../components/marketplace'
import { readBrand } from '../lib/brand'
import { serverRead, type Listing } from '../lib/api'

export const dynamic = 'force-dynamic'

export default async function Home({searchParams}:{searchParams:Promise<SearchInput>}) {
  const site=await siteForRequest()
  if(site) return <VenueSiteHome site={site} base="" query={await searchParams}/>
  const [restaurants, hotels, brand] = await Promise.all([
    serverRead<Listing[]>('listings?type=RESTAURANT&limit=3').catch(() => null),
    serverRead<Listing[]>('listings?type=HOTEL&limit=3').catch(() => null),
    readBrand(),
  ])
  return <div className="navora-market home-market">
    <FoodHero name={brand.name} home />
    {restaurants && <RestaurantShowcase listings={restaurants} withDine />}
    {hotels && <StayShowcase listings={hotels} />}
    {(!restaurants || !hotels) && <div className="shell market-section"><p className="form-error">Some listings are temporarily unavailable. <Link className="inline-link" href="/explore">Try exploring again</Link>.</p></div>}
    <Destinations />
  </div>
}
