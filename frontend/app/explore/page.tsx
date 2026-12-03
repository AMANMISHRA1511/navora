import type { Metadata } from 'next'
import Link from 'next/link'
import { HotelResults, ListingCard } from '../../components/discover'
import { FoodHero, RestaurantShowcase, StayHero } from '../../components/marketplace'
import { readBrand } from '../../lib/brand'
import { serverRead, type Listing, type RoomType } from '../../lib/api'
import { stayFrom, type SearchInput, type StaySearch } from '../../lib/stays'

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchInput> }): Promise<Metadata> {
  const { type } = await searchParams
  return { title: type === 'HOTEL' ? 'Hotels & stays' : type === 'RESTAURANT' ? 'Discover restaurants' : 'Explore food and stays' }
}

async function availableStays(listings: Listing[], stay: StaySearch) {
  const dates = new URLSearchParams({ arrival: stay.arrival, departure: stay.departure })
  const results = await Promise.allSettled(listings.map(async listing => {
    const rooms = await serverRead<RoomType[]>('listings/' + listing.id + '/availability?' + dates)
    const room = rooms.filter(room => room.maxGuests >= stay.guests && (room._count?.rooms ?? 0) > 0)
      .sort((a, b) => a.rate - b.rate)[0]
    return room ? { ...listing, roomTypes: [{ rate: room.rate }] } : null
  }))
  return {
    listings: results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []),
    incomplete: results.some(result => result.status === 'rejected'),
  }
}

export default async function Explore({ searchParams }: { searchParams: Promise<SearchInput> }) {
  const input = await searchParams
  const extract = (key: string, max: number) => typeof input[key] === 'string' ? input[key].slice(0, max).trim() : ''
  const type = extract('type', 20)
  const hotel = type === 'HOTEL'
  const city = extract('city', 70)
  const query = extract('q', 100)
  const rawPage = extract('page', 5)
  const page = /^\d{1,5}$/.test(rawPage) ? Math.max(1, Math.min(10000, Number(rawPage))) : 1
  const limit = 12
  const params = new URLSearchParams({ limit: String(limit), page: String(page) })
  if (hotel || type === 'RESTAURANT') params.set('type', type)
  if (city) params.set('city', city)
  if (query) params.set('q', query)
  const [rows, brand] = await Promise.all([serverRead<Listing[]>('listings?' + params).catch(() => null), readBrand()])
  const stay = hotel ? stayFrom(input) : undefined
  const invalidDates = hotel && !stay && ('arrival' in input || 'departure' in input)
  const availability = stay && rows ? await availableStays(rows, stay) : undefined

  function pageLink(next: number) {
    const copy = new URLSearchParams(params)
    copy.delete('limit')
    copy.set('page', String(next))
    if (stay) {
      copy.set('arrival', stay.arrival)
      copy.set('departure', stay.departure)
      copy.set('guests', String(stay.guests))
    }
    return '/explore?' + copy
  }

  return <div className={hotel ? 'navora-market hotel-market' : 'navora-market'}>
    {hotel ? <StayHero city={city} stay={stay} name={brand.name} /> : <FoodHero city={city} query={query} name={brand.name} directory={type === 'RESTAURANT'} />}
    {invalidDates && <div className="shell"><p className="form-error" role="alert">Choose valid dates and a guest count to check availability.</p></div>}
    {availability?.incomplete && <div className="shell"><p className="form-error" role="alert">Availability could not be checked for some properties. Refresh the search to try again.</p></div>}
    {rows === null ? <div className="shell market-section"><p className="form-error" role="alert">The marketplace is temporarily unavailable.</p></div>
      : hotel ? <section className="shell market-section stay-results-section">
        <HotelResults listings={availability?.listings ?? rows} city={city} stay={stay} query={query} filtered={Boolean(city || query || page > 1)} />
      </section>
      : type === 'RESTAURANT' ? <RestaurantShowcase listings={rows} city={city} />
      : <section className="shell market-section restaurant-showcase">
        <div className="market-section-heading"><h2>{city ? 'Explore ' + city : 'Explore food & stays'}</h2>
          {(city || query) && <Link href="/explore" className="market-text-link">Clear search</Link>}
        </div>
        {query && <p className="muted search-matches">Matching “{query}”</p>}
        {rows.length ? <div className="cards market-cards">{rows.map(listing => <ListingCard key={listing.id} listing={listing} />)}</div>
          : <p className="empty">No places match your search.</p>}
      </section>}
    {(page > 1 || rows?.length === limit) && <div className="shell page-links market-pagination">
      {page > 1 && <Link className="button outline" href={pageLink(page - 1)}>Previous page</Link>}
      {rows?.length === limit && page < 10000 && <Link className="button outline" href={pageLink(page + 1)}>Next page</Link>}
    </div>}
  </div>
}
