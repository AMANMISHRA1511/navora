'use client'
import { useRef,useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Armchair, ArrowRight, BedDouble, BellRing, CakeSlice, CalendarDays, Check, ChefHat, ChevronRight, Coffee, CookingPot, Flag, GlassWater, MapPin, Minus, Plus, QrCode, Receipt, Search, ShoppingBag, Soup, UserRound, Utensils } from 'lucide-react'
import { paid,read,money,today,type Booking,type Order,type RoomType,type Venue } from '../lib/api'
import { stayPrice, taxLine } from '../../../packages/validation'
import { defaultBrand } from '../../../packages/config/brand'
import { stayFrom, type StaySearch } from '../lib/stays'
import { RestaurantTimingPanel,type RestaurantTiming } from './order-timing'
import { Status,useAccount,useAction,useCart,useData,useLive } from './state'

type PaymentConfig={onlinePayments:boolean}
let razorpayLoad:Promise<void>|undefined
export async function openOnline(kind:'order'|'booking',id:string) {
  const details=await read<{key:string;orderId:string;currency:string;amount:number}>('payment/'+kind+'/'+id,{})
  type Widget=new (options:Record<string,unknown>)=>{open:()=>void}
  const gateway=window as Window & {Razorpay?:Widget}
  if(!gateway.Razorpay) {
    razorpayLoad??=new Promise<void>((resolve,reject)=>{
      const script=document.createElement('script')
      script.src='https://checkout.razorpay.com/v1/checkout.js'
      script.onload=()=>resolve()
      script.onerror=()=>{razorpayLoad=undefined;script.remove();reject(new Error('The payment window could not be loaded.'))}
      document.head.append(script)
    })
    await razorpayLoad
  }
  if(!gateway.Razorpay) throw new Error('The payment window is unavailable.')
  new gateway.Razorpay({key:details.key,order_id:details.orderId,currency:details.currency,amount:details.amount,name:defaultBrand.name+' Hospitality'}).open()
}

export function VenuePage({ initial, guest, parent, stay, storefront }: {
  initial: Venue; guest?: string; parent?: string; stay?: StaySearch; storefront?: {base:string;name:string}
}) {
  const live = useData<Venue>('listings/' + initial.slug, 10000)
  const venue = live.data ?? initial
  const hotel = venue.type === 'HOTEL'
  const account = useAccount()
  const dining = useData<DiningSummary>(guest && account.data ? 'me/dining/' + guest : undefined)
  useLive(venue.id,!storefront)
  if (live.error && 'status' in live.error && live.error.status === 404) {
    return <section className="shell simple"><h1>Listing unavailable</h1><Link className="button" href={storefront?.base!==undefined?storefront.base||'/':'/explore'}>Return to website</Link></section>
  }
  return <div className={hotel ? 'navora-venue stay-venue' : 'navora-venue dine-venue'}>
    <section className={'venue-campaign navora-campaign ' + (hotel ? 'stay-campaign' : 'restaurant-campaign')}>
      <div className="shell">
        {!storefront&&<nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link href="/">Home</Link><ChevronRight size={13} /><Link href={'/explore?type=' + venue.type}>{hotel ? 'Hotels & stays' : 'Restaurants'}</Link>
          <ChevronRight size={13} /><span>{venue.name}</span>
        </nav>}
        <div className="campaign-copy">
          <p className="campaign-label">{hotel ? <BedDouble size={18} /> : <Utensils size={18} />} {guest ? 'QR ordering' : venue.category}</p>
          <h1>{storefront?.name??venue.name}</h1>
          <p className="venue-place"><MapPin size={18} />{venue.address}</p>
          <p>{venue.description}</p>
          {!guest && <div className="campaign-actions">
            {venue.reservationsEnabled && !hotel && <Link className="button" href={storefront?storefront.base+'/reserve':'/reserve?venue='+venue.slug}><CalendarDays size={17} /> Book a table</Link>}
            {!storefront&&<Link className="button campaign-outline" href={'/events?venue=' + venue.slug}>Plan an event</Link>}
          </div>}
        </div>
        {dining.data && <span className="table-pill"><Armchair size={23} /> Table <b>{dining.data.dining.table.label}</b></span>}
      </div>
    </section>
    <div className="shell venue-body">
      {hotel ? <Rooms key={[venue.id, stay?.arrival, stay?.departure, stay?.guests].join(':')} venue={venue} initialStay={stay} accountBase={storefront?.base} />
        : <Menu venue={venue} guest={guest} parent={parent} table={dining.data?.dining.table.label} accountBase={storefront?.base}/>}
      {hotel&&venue.property&&<section className="panel stack"><h2 className="section-heading">Property details</h2>
        <p>Check-in {venue.property.checkIn} · Check-out {venue.property.checkOut} IST</p>
        {venue.property.roomCount&&<p>{venue.property.roomCount} rooms</p>}
        {!!venue.property.amenities.length&&<p>{venue.property.amenities.join(' · ')}</p>}
        {venue.property.website&&<a className="inline-link" href={venue.property.website} rel="noreferrer">Property website</a>}
      </section>}
      <section className="reviews">
        <h2 className="section-heading">Guest reviews</h2>
        {venue.reviews.length ? venue.reviews.map(review => <article className="review" key={review.id}>
          <p className="stars" aria-label={review.rating + ' out of 5 stars'}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</p>
          <h3>{review.user.name}</h3><p>{review.body}</p>
        </article>) : <p className="muted">No guest reviews yet.</p>}
      </section>
    </div>
  </div>
}

type DiningSummary = { dining: { table: { label: string } } }

function Menu({ venue, guest, parent, table, accountBase }: { venue: Venue; guest?: string; parent?: string; table?: string; accountBase?:string }) {
  const { data: user } = useAccount()
  const router = useRouter()
  const action = useAction()
  const service = useAction()
  const { data: health } = useData<PaymentConfig>('health')
  const timing=useData<RestaurantTiming>('listings/'+venue.id+'/order-timing',8000).data
  const cart = useCart()
  const lines = cart.branchId === venue.id ? cart.lines : []
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState(guest ? 'DINE_IN' : 'TAKEAWAY')
  const [payment, setPayment] = useState('AT_VENUE')
  const [address, setAddress] = useState('')
  const [voucher, setVoucher] = useState('')
  const [guestName, setGuestName] = useState('')
  const key = useRef<{ body: string; value: string } | undefined>(undefined)
  const groups = [...new Set(venue.menuItems.map(item => item.category))]
  const query = search.trim().toLowerCase()
  const menu = venue.menuItems.filter(item => (!category || item.category === category) &&
    (!query || [item.name, item.category, item.description].some(value => value.toLowerCase().includes(query))))
  const summary = lines.reduce((sum, line) => {
    const item = venue.menuItems.find(dish => dish.id === line.itemId)
    if (!item) return sum
    const price = taxLine(item.price, line.quantity, item.taxBps, item.inclusive)
    return { net: sum.net + price.net, tax: sum.tax + price.tax, total: sum.total + price.total }
  }, { net: 0, tax: 0, total: 0 })
  const dishMinutes=Math.max(0,...lines.map(line=>venue.menuItems.find(item=>item.id===line.itemId)?.prepMinutes??15))
  const count = lines.reduce((total, line) => total + line.quantity, 0)
  const request = (kind: 'ASSISTANCE' | 'WATER') => service.run(
    () => read('me/dining/' + guest + '/requests', { kind }), 'Request sent.',
  )

  return <div className={'dine-work ' + (guest ? 'with-rail' : '')}>
    {guest && <aside className="dine-rail">
      <p className="dine-rail-title"><QrCode size={25} /> QR ordering</p>
      <nav aria-label="Table services">
        <a href="#dine-menu"><Utensils size={19} /> Our menu</a>
        <a href="#dine-order"><ShoppingBag size={19} /> My order</a>
        <button type="button" disabled={service.busy} onClick={() => void request('ASSISTANCE')}><BellRing size={19} /> Call waiter</button>
        <button type="button" disabled={service.busy} onClick={() => void request('WATER')}><GlassWater size={19} /> Request water</button>
      </nav>
      <Link className="table-pill" href={'/account?dining=' + guest}><Armchair size={21} /> {table ? 'Table ' + table : 'Table details'}</Link>
      <Status {...service} />
    </aside>}
    <section id="dine-menu" className="dine-menu" aria-label="Menu">
      <RestaurantTimingPanel timing={timing}/>
      <label className="dish-search"><Search size={22} /><span className="sr-only">Search menu</span>
        <input type="search" placeholder="Search for dishes or ingredients" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      {!!groups.length && <div className="dine-categories" aria-label="Menu categories">
        {['', ...groups].map((group, index) => {
          const Icon = [CookingPot, Soup, ChefHat, CakeSlice, Coffee][index % 5]
          return <button key={group} type="button" aria-pressed={category === group} onClick={() => setCategory(group)}><Icon size={25} />{group || 'All dishes'}</button>
        })}
      </div>}
      <div className="row-between menu-title">
        <h2 className="section-heading">{category || 'Our menu'}</h2>
        {guest && <Link className="inline-link" href={'/account?dining=' + guest}>Your table session</Link>}
      </div>
      {parent && <p className="form-notice">These dishes will be sent to the kitchen on a separate ticket linked to your order.</p>}
      {!venue.openForOrders && <p className="empty">This kitchen is currently closed for ordering.</p>}
      {menu.length ? <div className="dish-grid">{menu.map(item => {
        const quantity = lines.find(line => line.itemId === item.id)?.quantity ?? 0
        return <article className="dish-card" key={item.id}>
          <div className="dish-card-banner"><CookingPot size={34} strokeWidth={1.4} /><span>{item.category}</span></div>
          <div className="dish-card-body">
            <h3>{item.name}</h3><p>{item.description}</p><p className="muted small">{item.prepMinutes??15} min preparation</p>
            <div className="row-between dish-card-actions">
              <span className="dish-price">{money(item.price)} {!item.inclusive && <small>+ GST</small>}</span>
              {item.available ? <button className="button dish-add" type="button" aria-label={'Add ' + item.name} disabled={quantity >= 25}
                onClick={() => cart.set(venue.id, item.id, quantity + 1)}><Plus size={17} /> {quantity ? 'Add another' : 'Add to cart'}</button>
                : <span className="stat">Unavailable</span>}
            </div>
          </div>
        </article>
      })}</div> : <p className="empty">{groups.length ? 'No dishes match your search.' : 'The venue has yet to publish a menu.'}</p>}
    </section>
    {count > 0 && <a className="button mobile-order-link" href="#dine-order">
      <ShoppingBag size={17} /> Review order ({count}) <b>{money(summary.total)}</b>
    </a>}
    <aside id="dine-order" className="dine-order">
      <div className="row-between order-panel-title">
        <h2><ShoppingBag size={25} /> Your order {count > 0 && <span>{count}</span>}</h2>
        {lines.length > 0 && <button className="clear-cart" type="button" onClick={cart.clear}>Clear all</button>}
      </div>
      {!lines.length ? <p className="cart-empty">Add a dish from the menu to start your order.</p> : <form className="fields" onSubmit={event => {
        event.preventDefault()
        void action.run(async () => {
          if (!user) await read('auth/guest', { name: guestName })
          const payload = {
            branchId: venue.id, mode, items: lines, tableGuestId: guest, parentId: parent,
            address: mode === 'DELIVERY' ? address : undefined, voucher: voucher.trim() || undefined, payment,
          }
          const body = JSON.stringify(payload)
          if (key.current?.body !== body) key.current = { body, value: crypto.randomUUID() }
          const order = await read<Order>('orders', payload, key.current.value)
          cart.clear()
          router.push((accountBase??'')+'/account?order=' + order.id)
        })
      }}>
        <div className="cart-lines">{lines.map(line => {
          const item = venue.menuItems.find(row => row.id === line.itemId)
          return <div key={line.itemId} className="cart-line">
            <div className="line-item"><b>{item?.name ?? 'Unavailable dish'}</b><b>{money((item?.price ?? 0) * line.quantity)}</b></div>
            <div className="stepper">
              <button type="button" aria-label={'Remove one ' + (item?.name ?? 'item')} onClick={() => cart.set(venue.id, line.itemId, line.quantity - 1)}><Minus size={15} /></button>
              <span>{line.quantity}</span>
              <button type="button" aria-label={'Add one ' + (item?.name ?? 'item')} disabled={!item?.available || line.quantity >= 25}
                onClick={() => cart.set(venue.id, line.itemId, line.quantity + 1)}><Plus size={15} /></button>
            </div>
            <label className="sr-only" htmlFor={'note-' + line.itemId}>Instructions for {item?.name}</label>
            <input className="native-input" id={'note-' + line.itemId} placeholder="Cooking instructions (optional)" maxLength={240}
              value={line.notes ?? ''} onChange={e => cart.note(line.itemId, e.target.value)} />
          </div>
        })}</div>
        {!guest && <label className="field">Fulfillment<select value={mode} onChange={e => setMode(e.target.value)}><option value="TAKEAWAY">Takeaway</option><option value="DELIVERY">Delivery</option></select></label>}
        {mode === 'DELIVERY' && <label className="field">Delivery address<input required minLength={8} maxLength={300} value={address} onChange={e => setAddress(e.target.value)} /></label>}
        {!user && <label className="field">Your name<input autoComplete="name" required minLength={2} maxLength={100} value={guestName} onChange={e => setGuestName(e.target.value)} /></label>}
        <label className="field">Voucher code<input maxLength={40} value={voucher} onChange={e => setVoucher(e.target.value)} placeholder="Optional" /></label>
        <label className="field">Payment<select value={payment} onChange={e => setPayment(e.target.value)}>
          <option value="AT_VENUE">{mode === 'DELIVERY' ? 'Cash on delivery' : 'Pay at venue'}</option>
          {health?.onlinePayments && <option value="ONLINE">Pay online</option>}
        </select></label>
        <div className="cart-totals">
          <div className="line-item"><span>Items ({count})</span><b>{money(summary.net)}</b></div>
          <div className="line-item"><span>GST</span><b>{money(summary.tax)}</b></div>
          <div className="line-item cart-total"><span>Estimated total</span><b>{money(summary.total)}</b></div>
          {voucher && <p className="small">Voucher savings are applied when the order is placed.</p>}
        </div>
        {count>0&&timing?.open&&<p className="small muted">Estimated ready in {timing.waitMinutes+dishMinutes} min · {dishMinutes} min dish preparation</p>}
        <button className="button order-submit" disabled={action.busy||timing?.open===false}>{action.busy ? 'Placing order…' : 'Place order'} <ArrowRight size={17} /></button>
      </form>}
      <Status {...action} />
    </aside>
  </div>
}

function Rooms({ venue, initialStay, accountBase }: { venue: Venue; initialStay?: StaySearch; accountBase?:string }) {
  const [arrival, setArrival] = useState(initialStay?.arrival ?? today())
  const [departure, setDeparture] = useState(initialStay?.departure ?? today(1))
  const [range, setRange] = useState({ arrival, departure })
  const [selected, setSelected] = useState('')
  const [dateError, setDateError] = useState('')
  const invalidRange = arrival !== range.arrival || departure !== range.departure
  const data = useData<RoomType[]>('listings/' + venue.id + '/availability?' + new URLSearchParams(range), 10000)
  const room = data.data?.find(item => item.id === selected && (item._count?.rooms ?? 0) > 0)
  if (room && !invalidRange) {
    return <StayCheckout venue={venue} room={room} range={range} guests={initialStay?.guests ?? 1} accountBase={accountBase} change={() => setSelected('')} />
  }

  return <section className="room-selection">
    <h2 className="section-heading">Rooms & availability</h2>
    <form className="panel booking-tools fields" onSubmit={event => {
      event.preventDefault()
      const next = stayFrom({ arrival, departure })
      if (!next) { setDateError('Select valid dates for a stay of 1 to 30 nights.'); return }
      setDateError('')
      setRange({ arrival: next.arrival, departure: next.departure })
      setSelected('')
      if (!invalidRange) void data.refetch()
    }}>
      <div className="fields two">
        <label className="field">Check-in<input type="date" required min={today()} value={arrival} onChange={e => setArrival(e.target.value)} /></label>
        <label className="field">Check-out<input type="date" required min={arrival} value={departure} onChange={e => setDeparture(e.target.value)} /></label>
      </div>
      <div><button className="button violet-button">Check availability</button></div>
      {(dateError || data.error) && <p className="form-error" role="alert">{dateError || data.error?.message}</p>}
    </form>
    {selected && !room && <p className="form-error" role="alert">That room is no longer available for these dates.</p>}
    <div className="room-list">
      {(data.data ?? venue.roomTypes).map(type => {
        const fits = type.maxGuests >= (initialStay?.guests ?? 1)
        const available = (type._count?.rooms ?? 0) > 0
        return <article className="panel room-row" key={type.id}>
          <div><span className="stat"><BedDouble size={15} /> {type.airConditioned ? 'Air-conditioned' : 'Non-AC'}</span>
            <h3>{type.name}</h3><p>{type.description}</p><span className="small">{type.maxGuests} guests maximum · {money(type.rate)} / night + GST</span>
          </div>
          <button className="button violet-button" type="button" disabled={invalidRange || !available || !fits} onClick={() => setSelected(type.id)}>
            {invalidRange ? 'Check dates' : !fits ? 'Too small for your party' : !data.data && data.isPending ? 'Checking…' : available ? 'Select room' : 'Unavailable'}
          </button>
        </article>
      })}
    </div>
    {!venue.roomTypes.length && <p className="empty">No rooms are listed yet.</p>}
  </section>
}

function StayCheckout({ venue, room, range, guests: initialGuests, change, accountBase }: {
  venue: Venue; room: RoomType; range: { arrival: string; departure: string }; guests: number; change: () => void; accountBase?:string
}) {
  const [guests, setGuests] = useState(initialGuests)
  const [guestName, setGuestName] = useState('')
  const [email, setEmail] = useState('')
  const [payment, setPayment] = useState('AT_VENUE')
  const { data: user } = useAccount()
  const { data: health } = useData<PaymentConfig>('health')
  const router = useRouter()
  const action = useAction()
  const key = useRef<{ body: string; value: string } | undefined>(undefined)
  const nights = (Date.parse(range.departure) - Date.parse(range.arrival)) / 86400000
  const quote = stayPrice(room.rate, nights)
  const contact = email || user?.email || ''
  const date = (value: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value))

  return <section className="stay-checkout" aria-labelledby="checkout-title">
    <ol className="stay-steps" aria-label="Booking progress">
      <li className="complete"><Check size={17} />Select room</li><li aria-current="step"><UserRound size={17} />Guest details & payment</li><li><Flag size={17} />Confirmation</li>
    </ol>
    <div className="row-between checkout-title"><h2 id="checkout-title" className="section-heading">Complete your hotel booking</h2>
      <button type="button" className="button outline compact" onClick={change}>Change room</button>
    </div>
    <div className="stay-checkout-grid">
      <article className="panel stay-property">
        <img src={venue.image} alt={venue.name} />
        <div><h3>{venue.name}</h3><p className="muted"><MapPin size={15} /> {venue.address}</p></div>
        <div className="selected-room"><BedDouble size={23} /><div><b>{room.name}</b><p>{room.airConditioned ? 'Air-conditioned' : 'Non-AC'} · Up to {room.maxGuests} guests</p></div></div>
      </article>
      <form id="hotel-reservation" className="panel fields stay-guest" onSubmit={event => {
        event.preventDefault()
        void action.run(async () => {
          if (!user) await read('auth/guest', { name: guestName })
          const payload = { ...range, branchId: venue.id, typeId: room.id, guests, email: contact, payment }
          const body = JSON.stringify(payload)
          if (key.current?.body !== body) key.current = { body, value: crypto.randomUUID() }
          const booking = await read<Booking>('bookings', payload, key.current.value)
          router.push((accountBase??'')+'/account?booking=' + booking.id)
        })
      }}>
        <h3><UserRound size={21} /> Guest information</h3>
        <label className="field">Guest name<input required minLength={2} maxLength={100} autoComplete="name"
          readOnly={Boolean(user)} value={user?.name ?? guestName} onChange={event => setGuestName(event.target.value)} /></label>
        <label className="field">Contact email<input type="email" required maxLength={254} autoComplete="email" value={contact}
          onChange={event => setEmail(event.target.value)} /></label>
        <h3 className="divider"><CalendarDays size={21} /> Stay details</h3>
        <dl className="stay-dates"><div><dt>Check-in</dt><dd>{date(range.arrival)}</dd></div><div><dt>Check-out</dt><dd>{date(range.departure)}</dd></div></dl>
        <label className="field">Guests<input type="number" min={1} max={room.maxGuests} required value={guests} onChange={event => setGuests(Number(event.target.value))} /></label>
      </form>
      <aside className="panel fields stay-price">
        <h3><Receipt size={21} /> Price summary</h3>
        <div className="line-item"><span>{room.name} · {nights} {nights === 1 ? 'night' : 'nights'}</span><b>{money(quote.net)}</b></div>
        <div className="line-item"><span>GST</span><b>{money(quote.tax)}</b></div>
        <div className="line-item divider stay-total"><b>Total payable</b><b>{money(quote.total)}</b></div>
        <label className="field">Payment<select form="hotel-reservation" value={payment} onChange={event => setPayment(event.target.value)}>
          <option value="AT_VENUE">Pay at property</option>{health?.onlinePayments && <option value="ONLINE">Pay online</option>}
        </select></label>
        {payment === 'ONLINE' && <p className="small muted">Continue to payment after the room is held.</p>}
        <button type="submit" form="hotel-reservation" className="button violet-button" disabled={action.busy}>
          {action.busy ? 'Reserving…' : 'Reserve room'} <ArrowRight size={17} />
        </button>
        <Status {...action} />
      </aside>
    </div>
  </section>
}

export function Balance({item,branchId}:{item:Order|Booking;branchId?:string}) {
  return <div className="list divider">
    <div className="line-item"><span>Net amount</span><b>{money(item.net)}</b></div>
    <div className="line-item"><span>GST</span><b>{money(item.tax)}</b></div>
    {'discount'in item&&item.discount>0&&<div className="line-item"><span>Discount applied</span><b>{money(item.discount)}</b></div>}
    <div className="line-item"><span>Total</span><b>{money(item.total)}</b></div>
    {paid(item.payments)>0&&<div className="line-item"><span>Payment recorded</span><b>{money(paid(item.payments))}</b></div>}
    {item.invoice&&<div className="line-item"><span>Invoice PDF</span><a className="inline-link" href={'/backend/invoices/'+item.invoice.id+'/pdf'+(branchId?'?branchId='+branchId:'')} download>{item.invoice.reference}</a></div>}
  </div>
}
