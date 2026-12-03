import Link from 'next/link'
import { ArrowRight, BedDouble, CalendarDays, MapPin, QrCode, Utensils } from 'lucide-react'
import { HotelSearch, ListingCard, MarketplaceShortcuts, SearchBar } from './discover'
import { defaultBrand } from '../../../packages/config/brand'
import type { Listing } from '../lib/api'
import type { StaySearch } from '../lib/stays'

export function FoodHero({ city, query, directory = false, home = false, name = defaultBrand.name }: { city?: string; query?: string; directory?: boolean; home?: boolean; name?: string }) {
  return <section className="navora-campaign restaurant-campaign">
    <div className="shell campaign-inner">
      <div className="campaign-copy">
        <p className="campaign-label"><Utensils size={18} /> {directory ? 'Discover restaurants' : 'Restaurants · Hotels · Experiences'}</p>
        <h1><span className="desktop-slogan">Taste India,<br /><em>The {name} Way</em></span>{home && <span className="mobile-slogan">Discover food &amp; stays<br /><em>with {name}</em></span>}</h1>
        <p>{directory ? 'Discover restaurants, browse menus, and order from your favorite kitchens.' : 'Discover exceptional dining and memorable stays across India.'}</p>
        <div className="campaign-actions">
          <Link href={directory ? '#restaurants' : '/explore?type=RESTAURANT'} className="button"><Utensils size={17} /> {directory ? 'See restaurants' : 'Explore restaurants'} <ArrowRight size={17} /></Link>
          <Link href={directory ? '/reserve' : '/explore?type=HOTEL'} className="button campaign-outline">{directory ? <CalendarDays size={17} /> : <BedDouble size={17} />}{directory ? 'Book a table' : 'Find a stay'}</Link>
        </div>
      </div>
      <SearchBar key={[city, query, directory].join(':')} initialCity={city} initialQuery={query} type={directory ? 'RESTAURANT' : undefined} />
      <MarketplaceShortcuts />
    </div>
  </section>
}

export function StayHero({ city, stay, name = defaultBrand.name }: { city: string; stay?: StaySearch; name?: string }) {
  return <section className="navora-campaign stay-campaign">
    <div className="shell campaign-inner">
      <div className="campaign-copy">
        <p className="campaign-label"><BedDouble size={19} /> {name} Stays</p>
        <h1>Find Your <em>Perfect Stay</em></h1>
        <p>Discover boutique retreats, city stays, and weekends by the coast.</p>
      </div>
      <HotelSearch key={[city, stay?.arrival, stay?.departure, stay?.guests].join(':')} city={city} stay={stay} />
    </div>
  </section>
}

export function RestaurantShowcase({ listings, city, withDine = false }: { listings: Listing[]; city?: string; withDine?: boolean }) {
  return <section id="restaurants" className="shell market-section restaurant-showcase">
    <div className="market-section-heading">
      <h2><Utensils size={24} /> {city ? 'Restaurants in ' + city : 'Explore restaurants'}</h2>
      {withDine && <Link className="market-text-link" href="/explore?type=RESTAURANT">View all <ArrowRight size={17} /></Link>}
    </div>
    <div className={withDine ? 'market-showcase-layout' : undefined}>
      {listings.length ? <div className="cards market-cards">{listings.map(item => <ListingCard listing={item} key={item.id} />)}</div>
        : <p className="empty">No restaurants match this search.</p>}
      {withDine && <aside className="market-dine-card">
        <QrCode size={35} /><h3>At your table?</h3>
        <p>Open the menu, order from your seat, or call for table service.</p>
        <Link href="/dine" className="button">Open QR Dine <ArrowRight size={17} /></Link>
      </aside>}
    </div>
  </section>
}

export function StayShowcase({ listings }: { listings: Listing[] }) {
  return <section className="market-stays"><div className="shell market-section">
    <div className="market-section-heading">
      <h2><BedDouble size={26} /> Featured hotels & stays</h2>
      <Link className="market-text-link" href="/explore?type=HOTEL">View all <ArrowRight size={17} /></Link>
    </div>
    {listings.length ? <div className="cards market-cards">{listings.map(item => <ListingCard listing={item} key={item.id} />)}</div>
      : <p className="empty">No stays are available right now.</p>}
  </div></section>
}

export function Destinations() {
  return <section className="shell market-section market-destinations">
    <div className="market-section-heading"><h2><MapPin size={24} /> Explore by destination</h2></div>
    <div className="city-grid">{[['Mumbai', 'Restaurants', 'ember'], ['Lonavala', 'Hill stays', 'wildfern'], ['Goa', 'Coastal retreats', 'shore']].map(([city, description, image]) =>
      <Link key={city} href={'/explore?city=' + city} className="city-card">
        <img src={'/images/' + image + '.jpg'} alt="" loading="lazy" />
        <div><span><MapPin size={15} />{description}</span><h3>{city}</h3></div>
        <ArrowRight size={21} />
      </Link>)}</div>
  </section>
}
