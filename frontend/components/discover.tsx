'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { ArrowRight, BedDouble, CalendarDays, Compass, Heart, LayoutGrid, List, MapPin, Search, SlidersHorizontal, UserRound, Utensils } from 'lucide-react'
import { useAccount, useAction, useData } from './state'
import { money, read, today, type Listing } from '../lib/api'
import { stayFrom, stayQuery, type StaySearch } from '../lib/stays'

export function listingPath(listing: Listing, stay?: StaySearch) {
  const path = '/' + (listing.type === 'HOTEL' ? 'hotels' : 'restaurants') + '/' + listing.slug
  return stay && listing.type === 'HOTEL' ? path + '?' + stayQuery(stay) : path
}

export function SearchBar({ initialCity = '', initialQuery = '', type }: { initialCity?: string; initialQuery?: string; type?: 'RESTAURANT' }) {
  const router = useRouter()
  const [city, setCity] = useState(initialCity)
  const [query, setQuery] = useState(initialQuery)
  function submit(event: FormEvent) {
    event.preventDefault()
    const params = new URLSearchParams()
    if (type) params.set('type', type)
    if (city.trim()) params.set('city', city.trim())
    if (query.trim()) params.set('q', query.trim())
    router.push('/explore' + (params.size ? '?' + params.toString() : ''))
  }
  return <form onSubmit={submit} className="market-search">
    <label className="search-field">
      <MapPin size={20} /><span><b>Location</b>
        <input value={city} onChange={e => setCity(e.target.value)} maxLength={70} placeholder="City or destination" />
      </span>
    </label>
    <label className="search-field">
      <Search size={20} /><span><b>Find a place</b>
        <input value={query} onChange={e => setQuery(e.target.value)} maxLength={100} placeholder="Name or cuisine" />
      </span>
    </label>
    <button className="button market-search-button"><Search size={18} /> Search</button>
  </form>
}

export function HotelSearch({ city: initialCity = '', stay }: { city?: string; stay?: StaySearch }) {
  const router = useRouter()
  const [city, setCity] = useState(initialCity)
  const [arrival, setArrival] = useState(stay?.arrival ?? today())
  const [departure, setDeparture] = useState(stay?.departure ?? today(1))
  const [guests, setGuests] = useState(stay?.guests ?? 1)
  const [error, setError] = useState('')
  function search(event: FormEvent) {
    event.preventDefault()
    const dates = stayFrom({ arrival, departure, guests: String(guests) })
    if (!dates) {
      setError('Choose future dates for a stay of 1 to 30 nights and up to 12 guests.')
      return
    }
    setError('')
    const params = stayQuery(dates)
    params.set('type', 'HOTEL')
    if (city.trim()) params.set('city', city.trim())
    router.push('/explore?' + params.toString())
  }
  return <div className="stay-search-wrap">
    <form className="market-search stay-search" onSubmit={search}>
      <label className="search-field destination-field"><MapPin size={23} /><span><b>Destination</b>
        <input value={city} onChange={e => setCity(e.target.value)} maxLength={70} placeholder="Any city" />
      </span></label>
      <label className="search-field"><CalendarDays size={22} /><span><b>Check-in</b>
        <input type="date" required min={today()} value={arrival} onChange={e => setArrival(e.target.value)} />
      </span></label>
      <label className="search-field"><CalendarDays size={22} /><span><b>Check-out</b>
        <input type="date" required min={arrival} value={departure} onChange={e => setDeparture(e.target.value)} />
      </span></label>
      <label className="search-field"><UserRound size={22} /><span><b>Guests</b>
        <select aria-label="Guests" value={guests} onChange={e => setGuests(Number(e.target.value))}>
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? 'guests' : 'guest'} · 1 room</option>)}
        </select>
      </span></label>
      <button className="button violet-button market-search-button"><Search size={19} /> Search hotels</button>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>
}

export function ListingCard({ listing, stay }: { listing: Listing; stay?: StaySearch }) {
  const account = useAccount()
  const user = account.data
  const favorites = useData<Listing[]>(user ? 'me/favorites' : undefined)
  const saved = favorites.data?.some(x => x.id === listing.id) ?? false
  const router = useRouter()
  const action = useAction()
  const path = listingPath(listing, stay)
  const hotel = listing.type === 'HOTEL'
  const rate = listing.roomTypes?.[0]?.rate
  const Icon = hotel ? BedDouble : Utensils
  return <article className="listing-card">
    <div className="listing-image">
      <Link href={path} tabIndex={-1} aria-hidden="true"><img src={listing.image} alt="" /></Link>
      <span className="listing-type"><Icon size={14} /> {listing.category}</span>
      <button aria-label={saved ? 'Remove ' + listing.name + ' from saved places' : 'Save ' + listing.name} aria-pressed={saved}
        className={'favorite ' + (saved ? 'is-saved' : '')} disabled={action.busy || account.isPending || Boolean(user && favorites.isPending)}
        onClick={() => user ? void action.run(() => read('me/favorites/' + listing.id, { saved: !saved })) : router.push('/sign-in?next=' + encodeURIComponent(path))}>
        <Heart size={20} />
      </button>
    </div>
    <div className="listing-content">
      <Link className="listing-heading" href={path}><h3>{listing.name}</h3></Link>
      <p><MapPin size={15} />{listing.locality}, {listing.city}</p>
      <p className="listing-description">{listing.description}</p>
      <div className="listing-actions">
        {rate != null && <span className="listing-rate"><b>{money(rate)}</b> / night</span>}
        <Link href={path} className="button compact listing-cta">
          {hotel ? 'View rooms' : listing.openForOrders ? 'Explore menu' : 'View restaurant'} <ArrowRight size={15} />
        </Link>
      </div>
      {action.error && <p className="form-error" role="alert">{action.error}</p>}
    </div>
  </article>
}

export function HotelResults({ listings, city, stay, query, filtered }: {
  listings: Listing[]; city: string; stay?: StaySearch; query: string; filtered: boolean
}) {
  const [layout, setLayout] = useState<'grid' | 'list'>(stay || filtered ? 'list' : 'grid')
  const [sort, setSort] = useState('recommended')
  const [max, setMax] = useState('')
  const [category, setCategory] = useState('')
  const rows = listings.filter(row => (!max || (row.roomTypes?.[0]?.rate ?? Infinity) <= Number(max) * 100)
    && (!category || row.category === category))
  const categories = [...new Set(listings.map(row => row.category))].sort()
  if (sort !== 'recommended') rows.sort((a, b) => {
    const rateA = a.roomTypes?.[0]?.rate
    const rateB = b.roomTypes?.[0]?.rate
    if (rateA == null || rateB == null) return rateA == null ? (rateB == null ? 0 : 1) : -1
    return sort === 'lowest' ? rateA - rateB : rateB - rateA
  })
  return <div className="hotel-results-layout">
    <aside className="hotel-filters">
      <div className="row-between"><h2><SlidersHorizontal size={18} /> Filter stays</h2>
        <button type="button" className="filter-reset" disabled={!max && !category} onClick={() => { setMax(''); setCategory('') }}>Clear</button></div>
      <label className="field">Nightly budget (₹)
        <input type="number" min="1" placeholder="Any budget" value={max} onChange={e => setMax(e.target.value)} />
      </label>
      <label className="field">Property type
        <select value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All types</option>{categories.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      {stay && <p className="small muted">Prices show the lowest available room for your dates and party size.</p>}
    </aside>
    <div className="hotel-results-main">
      <div className="results-toolbar">
        <div><h2>{stay || filtered ? rows.length + (rows.length === 1 ? ' stay found' : ' stays found') : 'Featured hotels & stays'}{city ? ' in ' + city : ''}</h2>
          {query && <p className="small muted">Matching “{query}”</p>}
        </div>
        <div className="result-controls">
          <label className="sr-only" htmlFor="stay-sort">Sort stays</label>
          <select className="native-input" id="stay-sort" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="recommended">Recommended</option><option value="lowest">Price low to high</option><option value="highest">Price high to low</option>
          </select>
          <button className="icon-button" type="button" aria-label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={18} /></button>
          <button className="icon-button" type="button" aria-label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={19} /></button>
        </div>
      </div>
      {rows.length ? <div className={'cards hotel-results ' + (layout === 'list' ? 'hotel-list' : '')}>
        {rows.map(listing => <ListingCard key={listing.id} listing={listing} stay={stay} />)}
      </div> : <p className="empty">No stays match these filters. Try another destination, date, or budget.</p>}
    </div>
  </div>
}

export function MarketplaceShortcuts() {
  const shortcuts = [
    { title: 'Restaurants', href: '/explore?type=RESTAURANT', icon: Utensils, tone: 'wine' },
    { title: 'Hotels & stays', href: '/explore?type=HOTEL', icon: BedDouble, tone: 'plum' },
    { title: 'QR Dine', href: '/dine', icon: Compass, tone: 'amber' },
    { title: 'Saved places', href: '/account?tab=saved', icon: Heart, tone: 'teal' },
  ]
  return <nav className="market-shortcuts" aria-label="Explore by category">
    {shortcuts.map(({ title, href, icon: Icon, tone }) => <Link key={href} href={href} className={'market-shortcut ' + tone}><Icon size={25} />{title}</Link>)}
  </nav>
}
