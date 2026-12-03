'use client'

import Link from 'next/link'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, BarChart3, BedDouble, CheckCircle2, CircleDollarSign, ClipboardList, CookingPot, Receipt, Star, UsersRound, Utensils } from 'lucide-react'
import { label, money, type Branch } from '../lib/api'
import { useData } from './state'

export type TrendRow = { day: string; orders: number; bookings: number; invoiced: number }

export function Metric({ title, value, icon, note }: { title: string; value: string | number; icon: ReactNode; note?: string }) {
  return <article className="console-metric">
    <span className="metric-icon">{icon}</span>
    <div><span>{title}</span><strong>{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</strong>{note && <small>{note}</small>}</div>
  </article>
}

export const formatConsoleDate = (value: string) => new Intl.DateTimeFormat('en-IN', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
}).format(new Date(value))

export function TrendChart({ rows, owner = false }: { rows: TrendRow[]; owner?: boolean }) {
  const [metric, setMetric] = useState<'invoiced' | 'orders' | 'bookings'>(owner ? 'invoiced' : 'orders')
  const peak = Math.max(1, ...rows.map(row => row[metric]))
  const total = rows.reduce((sum, row) => sum + row[metric], 0)
  const amount = (value: number) => metric === 'invoiced' ? money(value) : value.toLocaleString('en-IN')
  const caption = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return <section className="console-panel trend-panel">
    <div className="row-between"><h2><BarChart3 size={23} /> {owner ? 'Revenue overview' : 'Platform activity'}</h2>
      <label className="field trend-choice"><span className="sr-only">Activity metric</span>
        <select value={metric} onChange={event => setMetric(event.target.value as typeof metric)}>
          <option value="invoiced">Invoiced revenue</option><option value="orders">Orders</option><option value="bookings">Bookings</option>
        </select>
      </label>
    </div>
    <p className="trend-total">{amount(total)} <span>over the past 7 days</span></p>
    <ol className="trend-chart" aria-label="Daily activity for the past seven days">
      {rows.map(row => {
        const day = caption.format(new Date(row.day))
        return <li key={row.day} aria-label={day + ', ' + amount(row[metric])}>
          <span className="trend-column"><i style={{ '--fill': (row[metric] / peak) * 100 + '%' } as CSSProperties} /></span>
          <span>{day}</span>
        </li>
      })}
    </ol>
    <details className="chart-data">
      <summary>View daily values</summary>
      <dl>{rows.map(row => <div key={row.day}><dt>{caption.format(new Date(row.day))}</dt><dd>{amount(row[metric])}</dd></div>)}</dl>
    </details>
  </section>
}

type OwnerData = {
  orders: number; bookings: number; invoiced: number; contacts: number; rating: number | null; reviews: number; rooms: number; occupied: number
  channels: { mode: string; count: number }[]
  recentOrders: { id: string; reference: string; status: string; mode: string; total: number; createdAt: string }[]
  recentBookings: { id: string; reference: string; status: string; arrival: string; total: number; room: { type: { name: string } } }[]
  topItems: { name: string; quantity: number }[]
  trend: TrendRow[]
}

const OrderIcon = ClipboardList

export function OwnerOverview({ branch }: { branch: Branch }) {
  const data = useData<OwnerData>('ops/' + branch.id + '/overview', 8000)
  const row = data.data
  if (!row) return <p className={data.error ? 'form-error' : 'empty'} role={data.error ? 'alert' : undefined}>
    {data.error?.message ?? 'Loading business performance…'}
  </p>
  const hotel = branch.type === 'HOTEL'
  const occupancy = row.rooms ? Math.round(row.occupied / row.rooms * 100) : 0
  const base = '/dashboard/' + branch.id
  const actionLinks = hotel
    ? [{ title: 'Manage bookings', href: '/bookings', icon: BedDouble }, { title: 'Manage rooms', href: '/rooms', icon: BedDouble }, { title: 'View finance', href: '/reports', icon: Receipt }]
    : [{ title: 'View kitchen', href: '/kitchen', icon: CookingPot }, { title: 'Manage menu', href: '/menu', icon: Utensils }, { title: 'Open cashier', href: '/cashier', icon: Receipt }, { title: 'Manage vouchers', href: '/vouchers', icon: CircleDollarSign }]
  return <div className="console-overview stack">
    <div className="console-metrics owner-metrics">
      <Metric title={hotel ? 'Total bookings' : 'Total orders'} value={hotel ? row.bookings : row.orders} icon={hotel ? <BedDouble /> : <OrderIcon />} />
      <Metric title="Invoiced revenue" value={money(row.invoiced)} icon={<CircleDollarSign />} />
      <Metric title="Customer records" value={row.contacts} icon={<UsersRound />} />
      <Metric title="Guest rating" value={row.rating?.toFixed(1) ?? 'No reviews'} note={row.reviews ? row.reviews + ' published reviews' : undefined} icon={<Star />} />
    </div>
    <div className="console-two-column">
      <TrendChart rows={row.trend} owner />
      {hotel ? <section className="console-panel occupancy-panel">
        <h2><BedDouble size={23} /> Room occupancy</h2>
        <div className="occupancy-content"><div className="occupancy-donut" style={{ '--occupied': occupancy + '%' } as CSSProperties}>
          <div><strong>{occupancy}%</strong><span>Occupied</span></div>
        </div><dl><div><dt>Checked in</dt><dd>{row.occupied}</dd></div><div><dt>In service</dt><dd>{row.rooms}</dd></div></dl></div>
      </section> : <section className="console-panel">
        <h2><CheckCircle2 size={23} /> Today’s orders</h2>
        <dl className="console-stats">
          {['DINE_IN', 'TAKEAWAY', 'DELIVERY'].map(mode => <div key={mode}><dt>{label(mode)}</dt><dd>{row.channels.find(entry => entry.mode === mode)?.count ?? 0}</dd></div>)}
        </dl>
      </section>}
    </div>
    <div className={'console-two-column ' + (hotel ? 'single-column' : '')}>
      <section className="console-panel">
        <div className="row-between"><h2>{hotel ? <BedDouble size={21} /> : <OrderIcon size={21} />} Recent {hotel ? 'bookings' : 'orders'}</h2>
          <Link className="console-link" href={base + (hotel ? '/bookings' : '/orders')}>View all <ArrowRight size={15} /></Link>
        </div>
        {hotel
          ? row.recentBookings.length ? <ul className="console-records">{row.recentBookings.map(item => <li key={item.id}>
            <div><strong>{item.reference}</strong><small>{item.room.type.name} · {item.arrival.slice(0, 10)}</small></div>
            <div><b>{money(item.total)}</b><span className="stat">{label(item.status)}</span></div>
          </li>)}</ul> : <p className="muted">Confirmed bookings will appear here.</p>
          : row.recentOrders.length ? <ul className="console-records">{row.recentOrders.map(item => <li key={item.id}>
            <div><strong>{item.reference}</strong><small>{label(item.mode)} · {formatConsoleDate(item.createdAt)}</small></div>
            <div><b>{money(item.total)}</b><span className="stat">{label(item.status)}</span></div>
          </li>)}</ul> : <p className="muted">Orders will appear here as guests place them.</p>}
      </section>
      {!hotel && <section className="console-panel">
        <div className="row-between"><h2><Utensils size={22} /> Top menu items</h2><Link className="console-link" href={base + '/menu'}>View menu <ArrowRight size={15} /></Link></div>
        {row.topItems.length ? <dl className="console-stats">{row.topItems.map(item => <div key={item.name}><dt>{item.name}</dt><dd>{item.quantity} sold</dd></div>)}</dl>
          : <p className="muted">This panel ranks dishes from completed orders.</p>}
      </section>}
    </div>
    <section className="console-panel console-actions-panel">
      <h2>Quick actions</h2>
      <div className="console-actions">{actionLinks.map(({ title, href, icon: Icon }) =>
        <Link key={href} href={base + href}><Icon size={24} />{title}</Link>)}</div>
    </section>
  </div>
}
