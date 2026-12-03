'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarDays, ChevronRight, MapPin, PartyPopper, Utensils } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { eventKinds, eventLabels } from '../../../packages/types/hospitality'
import { label, read, today, type DiningReservation, type EventInquiry, type Listing } from '../lib/api'
import { Status, useAccount, useAction, useData, useLive } from './state'

const timeFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
export const diningDate = (value: string) => dayFormat.format(new Date(value))
export const diningTime = (value: string) => timeFormat.format(new Date(value))
export const eventDate = (value: string) => dayFormat.format(new Date(value.slice(0, 10) + 'T00:00:00+05:30'))

function ExperiencePage({ event = false, children }: { event?: boolean; children: ReactNode }) {
  const Icon = event ? PartyPopper : Utensils
  return <div className="experience-page">
    <section className={'navora-campaign venue-campaign ' + (event ? 'stay-campaign' : 'restaurant-campaign')}>
      <div className="shell">
        <nav className="breadcrumbs" aria-label="Breadcrumb"><Link href="/">Home</Link><ChevronRight size={13} /><span>{event ? 'Events' : 'Reservations'}</span></nav>
        <div className="campaign-copy">
          <p className="campaign-label"><Icon size={18} />{event ? 'Navora Events' : 'Navora Dining'}</p>
          <h1>{event ? <>Plan an <em>event</em></> : <>Book a <em>table</em></>}</h1>
          <p>{event ? 'Contact a venue about a celebration, meeting, or catering plans.' : 'Choose a restaurant and find an available time for your party.'}</p>
        </div>
      </div>
    </section>
    <div className="shell experience-layout">{children}</div>
  </div>
}

function VenuePicker({ venues, branchId, change }: { venues: Listing[]; branchId: string; change: (id: string) => void }) {
  return <label className="field">Venue
    <select value={branchId} onChange={event => change(event.target.value)} required>
      {venues.map(venue => <option key={venue.id} value={venue.id}>{venue.name} · {venue.city}</option>)}
    </select>
  </label>
}

function VenueSummary({ venue }: { venue?: Listing }) {
  if (!venue) return null
  return <aside className="panel experience-venue">
    <img src={venue.image} alt="" />
    <div><h2>{venue.name}</h2><p className="experience-location"><MapPin size={16} />{venue.locality}, {venue.city}</p>
      <p className="muted">{venue.description}</p>
      <Link className="inline-link" href={'/' + (venue.type === 'HOTEL' ? 'hotels' : 'restaurants') + '/' + venue.slug}>View venue</Link>
    </div>
  </aside>
}

function useSubmission() {
  const action = useAction()
  const router = useRouter()
  const retry = useRef<{ body: string; key: string } | null>(null)
  function submit(path: string, values: object) {
    const body = JSON.stringify(values)
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() }
    const { key } = retry.current
    void action.run(async () => {
      await read(path, values, key)
      router.push('/account?tab=plans')
    })
  }
  return { action, submit }
}

function SignInToPlan({ route, slug }: { route: string; slug?: string }) {
  const destination = route + (slug ? '?venue=' + encodeURIComponent(slug) : '')
  return <Link className="button" href={'/sign-in?next=' + encodeURIComponent(destination)}>Sign in or register</Link>
}

export function ReserveTable({ venues, selected }: { venues: Listing[]; selected?: string }) {
  const [branchId, setBranch] = useState(venues.find(venue => venue.slug === selected)?.id ?? venues[0]?.id ?? '')
  const [date, setDate] = useState(today(1))
  const [size, setSize] = useState('2')
  const [time, setTime] = useState('')
  const account = useAccount()
  const { action, submit } = useSubmission()
  const venue = venues.find(row => row.id === branchId)
  const party = Number(size)
  const inputValid = date >= today() && date <= today(30) && Number.isInteger(party) && party >= 1 && party <= 40
  const options = useData<string[]>(venue && inputValid ? 'reservations/' + branchId + '/slots?date=' + date + '&partySize=' + size : undefined, 9000)
  useLive(venue?.id, Boolean(venue))
  return <ExperiencePage>
    <section className="panel stack-loose">
      <h2><CalendarDays size={22} /> Find a time</h2>
      {venues.length ? <form className="fields" onSubmit={event => {
        event.preventDefault()
        if (options.data?.includes(time)) submit('reservations', { branchId, date, time, partySize: party })
      }}>
        <VenuePicker venues={venues} branchId={branchId} change={id => { setBranch(id); setTime('') }} />
        <div className="fields two">
          <label className="field">Dining date<input type="date" required min={today()} max={today(30)} value={date} onChange={event => { setDate(event.target.value); setTime('') }} /></label>
          <label className="field">Party size<input type="number" required min={1} max={40} value={size} onChange={event => { setSize(event.target.value); setTime('') }} /></label>
        </div>
        {inputValid && <fieldset className="reservation-slots">
          <legend>Available times (IST)</legend>
          {options.isPending && <p className="muted">Checking availability…</p>}
          <Status error={options.error?.message} />
          {options.data?.length === 0 && <p className="muted">No times fit this party size on the selected date.</p>}
          <div className="slot-options">
            {options.data?.map(slot => <label className="slot-option" key={slot}>
              <input type="radio" name="slot" value={slot} checked={time === slot} onChange={() => setTime(slot)} />
              <span>{diningTime(date + 'T' + slot + ':00+05:30')}</span>
            </label>)}
          </div>
        </fieldset>}
        <p className="muted small">Each reservation lasts 90 minutes. You can cancel online up to two hours before the start.</p>
        <div className="form-actions">
          {account.isPending ? <p className="muted">Checking your account…</p> : account.data?.email
            ? <button className="button" disabled={!options.data?.includes(time) || action.busy}>Confirm reservation</button>
            : <SignInToPlan route="/reserve" slug={venue?.slug} />}
        </div>
        <Status error={action.error ?? account.error?.message} />
      </form> : <p className="muted">Online reservations are currently unavailable. <Link href="/explore?type=RESTAURANT">Explore restaurants</Link>.</p>}
    </section>
    <VenueSummary venue={venue} />
  </ExperiencePage>
}

export function EventInquiryForm({ venues, selected }: { venues: Listing[]; selected?: string }) {
  const [branchId, setBranch] = useState(venues.find(venue => venue.slug === selected)?.id ?? venues[0]?.id ?? '')
  const account = useAccount()
  const venue = venues.find(row => row.id === branchId)
  const { action, submit } = useSubmission()
  return <ExperiencePage event>
    <section className="panel stack-loose">
      <h2><PartyPopper size={22} /> Send an inquiry</h2>
      {venues.length === 0 ? <p className="muted">There are no published venues to contact right now.</p> : account.isPending
        ? <p className="muted">Checking your account…</p> : <form className="fields" onSubmit={event => {
          event.preventDefault()
          if (!account.data?.email) return
          const values = Object.fromEntries(new FormData(event.currentTarget))
          submit('me/event-inquiries', { ...values, branchId, partySize: Number(values.partySize) })
        }}>
          <VenuePicker venues={venues} branchId={branchId} change={setBranch} />
          {account.data?.email ? <>
            <div className="fields two">
              <label className="field">Event type<select name="kind" required defaultValue="PRIVATE_PARTY">
                {eventKinds.map(kind => <option value={kind} key={kind}>{eventLabels[kind]}</option>)}
              </select></label>
              <label className="field">Preferred event date<input type="date" name="eventDate" required min={today()} max={today(730)} /></label>
            </div>
            <div className="fields two">
              <label className="field">Expected guests<input type="number" name="partySize" required min={1} max={5000} /></label>
              <label className="field">Contact email<input type="email" autoComplete="email" name="email" required maxLength={254} defaultValue={account.data.email} /></label>
            </div>
            <label className="field">Tell us about your event<textarea name="details" required minLength={10} maxLength={1500} rows={4} /></label>
            <p className="small muted">The venue will review your inquiry before availability or pricing is confirmed.</p>
            <div><button className="button" disabled={action.busy}>Send event inquiry</button></div>
          </> : <div><SignInToPlan route="/events" slug={venue?.slug} /></div>}
          <Status error={action.error ?? account.error?.message} />
        </form>}
    </section>
    <VenueSummary venue={venue} />
  </ExperiencePage>
}

export function Plans() {
  const dining = useData<DiningReservation[]>('me/reservations', 9000)
  const events = useData<EventInquiry[]>('me/event-inquiries', 9000)
  return <div className="stack-loose">
    <section className="stack">
      <div className="row-between"><h2 className="section-heading">Table reservations</h2><Link className="button outline compact" href="/reserve">Book a table</Link></div>
      <Status error={dining.error?.message} />
      {dining.isPending && <p className="muted">Loading reservations…</p>}
      {dining.data?.length === 0 && <p className="empty">You have no table reservations.</p>}
      {dining.data?.map(row => <ReservationCard key={row.id} row={row} />)}
    </section>
    <section className="stack">
      <div className="row-between"><h2 className="section-heading">Event inquiries</h2><Link className="button outline compact" href="/events">Plan an event</Link></div>
      <Status error={events.error?.message} />
      {events.isPending && <p className="muted">Loading inquiries…</p>}
      {events.data?.length === 0 && <p className="empty">You have no event inquiries.</p>}
      {events.data?.map(row => <article className="panel record-card" key={row.id}>
        <div className="row-between"><span className="eyebrow">{row.reference}</span><span className="stat">{label(row.lead.status)}</span></div>
        <h3>{row.lead.branch.name} · {eventLabels[row.kind]}</h3>
        <p>{eventDate(row.eventDate)} · {row.partySize} guests</p>
      </article>)}
    </section>
  </div>
}

function ReservationCard({ row }: { row: DiningReservation }) {
  const action = useAction()
  return <article className="panel record-card">
    <div className="row-between"><span className="eyebrow">{row.reference}</span><span className="stat">{label(row.status)}</span></div>
    <h3>{row.branch.name}</h3>
    <p>{diningDate(row.startsAt)} · {diningTime(row.startsAt)} IST · {row.partySize} {row.partySize === 1 ? 'guest' : 'guests'}</p>
    {row.status === 'CONFIRMED' && new Date(row.startsAt).getTime() >= Date.now() + 7200000 &&
      <div><button type="button" className="button outline compact" disabled={action.busy}
        onClick={() => void action.run(() => read('me/reservations/' + row.id + '/cancel', {}), 'Reservation cancelled.')}>Cancel reservation</button></div>}
    <Status {...action} />
  </article>
}
