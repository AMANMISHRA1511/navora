'use client'

import Link from 'next/link'
import { useState } from 'react'
import { CalendarDays, ListChecks } from 'lucide-react'
import { eventLabels, hotelServices } from '../../../packages/types/hospitality'
import { label, read, today, type DiningReservation, type EventInquiry, type HotelServiceRequest } from '../lib/api'
import { diningDate, diningTime, eventDate } from './experiences'
import { Status, useAction, useData } from './state'

type RosterRow = DiningReservation & { user: { name: string }; table: { label: string } }
type Inquiry = EventInquiry & { email: string; details: string; user: { name: string } }
type HotelRequest = HotelServiceRequest & { booking: { reference: string; room: { number: string } } }

export function ReservationsDesk({ branch }: { branch: string }) {
  const [date, setDate] = useState(today())
  const endpoint = 'ops/' + branch + '/reservations'
  const roster = useData<{ enabled: boolean; rows: RosterRow[] }>(endpoint + '?date=' + (date || today()), 9000)
  const action = useAction()
  const data = roster.data
  return <>
    <section className="console-panel stack">
      <h2><CalendarDays size={20} />Reservation settings</h2>
      {data && <div className="row-between">
        <p>Online booking <span className="stat">{data.enabled ? 'Enabled' : 'Paused'}</span></p>
        <button className="button outline compact" disabled={action.busy}
          onClick={() => void action.run(() => read(endpoint + '/settings', { enabled: !data.enabled }))}>
          {data.enabled ? 'Pause online booking' : 'Enable online booking'}
        </button>
      </div>}
      <p className="small muted">90-minute slots from 12:00 PM to 10:30 PM IST. Pausing closes new slots and keeps existing reservations.</p>
      <Status {...action} />
    </section>
    <section className="console-panel stack">
      <div className="row-between">
        <h2><ListChecks size={20} />Reservation roster</h2>
        <label className="field">Roster date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      </div>
      <Status error={roster.error?.message} />
      {roster.isPending && <p className="muted">Loading reservations…</p>}
      {data?.rows.length === 0 && <p className="empty">No reservations for this day.</p>}
      <div className="record-list">{data?.rows.map(row => <RosterCard key={row.id} row={row} branch={branch} endpoint={endpoint} />)}</div>
    </section>
  </>
}

function RosterCard({ row, branch, endpoint }: { row: RosterRow; branch: string; endpoint: string }) {
  const action = useAction()
  const start = new Date(row.startsAt).getTime()
  const now = Date.now()
  function update(status: string) {
    void action.run(() => read(endpoint + '/' + row.id, { status }))
  }
  return <article className="panel record-card">
    <div className="row-between"><span className="eyebrow">{row.reference}</span><span className="stat">{label(row.status)}</span></div>
    <h3>{row.user.name}</h3>
    <p>Table {row.table.label} · {diningTime(row.startsAt)} to {diningTime(row.endsAt)} IST · Party of {row.partySize}</p>
    {row.status === 'CONFIRMED' && <div className="form-actions">
      {now >= start - 900000 && now < new Date(row.endsAt).getTime() &&
        <button className="button compact" disabled={action.busy} onClick={() => update('SEATED')}>Seat party</button>}
      {now >= start + 900000 &&
        <button className="button outline compact" disabled={action.busy} onClick={() => update('NO_SHOW')}>Mark no-show</button>}
      <button className="button outline compact" disabled={action.busy} onClick={() => update('CANCELLED')}>Cancel reservation</button>
    </div>}
    {row.status === 'SEATED' && <div><Link className="button outline compact" href={'/dashboard/' + branch + '/tables'}>Open table service</Link></div>}
    <Status {...action} />
  </article>
}

export function EventInquiriesDesk({ branch }: { branch: string }) {
  const endpoint = 'ops/' + branch + '/event-inquiries'
  const result = useData<Inquiry[]>(endpoint, 9000)
  return <section className="console-panel stack">
    <h2><ListChecks size={20} />Inquiry inbox</h2>
    <Status error={result.error?.message} />
    {result.isPending && <p className="muted">Loading inquiries…</p>}
    {result.data?.length === 0 && <p className="empty">No event inquiries yet.</p>}
    <div className="record-list">{result.data?.map(row => <InquiryCard key={row.id} row={row} endpoint={endpoint} />)}</div>
  </section>
}

function InquiryCard({ row, endpoint }: { row: Inquiry; endpoint: string }) {
  const action = useAction()
  return <article className="panel record-card">
    <div className="row-between"><span className="eyebrow">{row.reference}</span><span className="stat">{label(row.lead.status)}</span></div>
    <h3>{eventLabels[row.kind]}</h3>
    <p>{eventDate(row.eventDate)} · {row.partySize} guests</p>
    <p>{row.user.name} · <a href={'mailto:' + encodeURIComponent(row.email)}>{row.email}</a></p>
    <p>{row.details}</p>
    <div className="form-actions">
      {row.lead.status !== 'IN_PROGRESS' && <button className="button compact" disabled={action.busy}
        onClick={() => void action.run(() => read(endpoint + '/' + row.id, { status: 'IN_PROGRESS' }))}>
        {row.lead.status === 'CLOSED' ? 'Reopen inquiry' : 'Start review'}
      </button>}
      {row.lead.status !== 'CLOSED' && <button className="button outline compact" disabled={action.busy}
        onClick={() => void action.run(() => read(endpoint + '/' + row.id, { status: 'CLOSED' }))}>Close inquiry</button>}
    </div>
    <Status {...action} />
  </article>
}

export function HotelServicesDesk({ branch }: { branch: string }) {
  const [department, setDepartment] = useState('')
  const endpoint = 'ops/' + branch + '/guest-services'
  const result = useData<HotelRequest[]>(endpoint, 6000)
  const requests = result.data?.filter(row => !department || hotelServices[row.kind].department === department)
  return <section className="console-panel stack">
    <div className="row-between">
      <h2><ListChecks size={20} />Service queue</h2>
      <label className="field">Department<select value={department} onChange={event => setDepartment(event.target.value)}>
        <option value="">All departments</option>
        {[...new Set(Object.values(hotelServices).map(service => service.department))].map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>
    <Status error={result.error?.message} />
    {result.isPending && <p className="muted">Loading guest requests…</p>}
    {requests?.length === 0 && <p className="empty">No guest requests here.</p>}
    <div className="record-list">{requests?.map(row => <HotelRequestCard key={row.id} row={row} endpoint={endpoint} />)}</div>
  </section>
}

function HotelRequestCard({ row, endpoint }: { row: HotelRequest; endpoint: string }) {
  const action = useAction()
  const service = hotelServices[row.kind]
  const next = row.status === 'NEW' ? 'ACKNOWLEDGED' : row.status === 'ACKNOWLEDGED' ? 'RESOLVED' : undefined
  return <article className="panel record-card">
    <div className="row-between"><span className="eyebrow">{service.department}</span><span className="stat">{label(row.status)}</span></div>
    <h3>{service.label}</h3>
    <p>Room {row.booking.room.number} · {row.booking.reference}</p>
    <p className="small muted">{diningDate(row.createdAt)} · {diningTime(row.createdAt)} IST</p>
    {next && <div><button className="button compact" disabled={action.busy}
      onClick={() => void action.run(() => read(endpoint + '/' + row.id, { status: next }))}>
      {next === 'ACKNOWLEDGED' ? 'Acknowledge request' : 'Resolve request'}
    </button></div>}
    <Status {...action} />
  </article>
}

export function GuestServicePanel({ code }: { code: string }) {
  const endpoint = 'guest/' + code + '/services'
  const result = useData<HotelServiceRequest[]>(endpoint, 6000)
  const action = useAction()
  const active = new Set(result.data?.filter(row => row.status === 'NEW' || row.status === 'ACKNOWLEDGED').map(row => row.kind))
  return <section className="panel stack guest-services">
    <h2 className="section-heading">Request hotel service</h2>
    <div className="form-actions">
      {Object.entries(hotelServices).map(([kind, service]) => <button key={kind} type="button" className="button outline compact"
        disabled={action.busy || !result.data || active.has(kind as HotelServiceRequest['kind'])}
        onClick={() => void action.run(() => read(endpoint, { kind }), 'Request sent.')}>{service.label}</button>)}
    </div>
    {result.isPending && <p className="muted">Loading guest services…</p>}
    {result.data?.map(row => <div className="line-item divider" key={row.id}>
      <span>{hotelServices[row.kind].label}</span><span className="stat">{label(row.status)}</span>
    </div>)}
    <Status error={action.error ?? result.error?.message} notice={action.notice} />
  </section>
}
