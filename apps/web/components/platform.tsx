'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, BedDouble, CircleDollarSign, ClipboardList, CodeXml, Database, LayoutDashboard, ListChecks, Settings, ShieldCheck, Store, UsersRound } from 'lucide-react'
import { money, read, type Brand } from '../lib/api'
import { AdminApplications,ManagedAccounts } from './owner-tools'
import { Status, useAccount, useAction, useData } from './state'
import { Mark } from './chrome'
import { Metric, TrendChart, formatConsoleDate, type TrendRow } from './console-panels'

type ActivityRow = { id: string; action: string; createdAt: string }
type Admin = {
  branches: { id: string; name: string; city: string; type: string; published: boolean; commissionBps?:number }[]
  users: number; activeOrders: number; bookings: number; reviewPayments: number; publishedVenues: number; invoiced: number; platformFees?:number
  trend: TrendRow[]; activity: ActivityRow[]
}
type Developer = {
  databaseMs: number; worker: { seenAt: string } | null; outbox: number; ledger: number; onlinePayments: boolean
  auditEvents: ActivityRow[]; incidents: { id: string; title: string; status: string }[]
}

export function Platform({ developer = false }: { developer?: boolean }) {
  const user = useAccount()
  const brand = useData<Brand>('brand').data
  const admin = user.data?.platformRole === 'ADMIN'
  const authorized = admin || (developer && user.data?.platformRole === 'DEVELOPER')
  const heading = developer ? 'Developer console' : 'Platform administration'
  if (!authorized) return <section className="shell page">
    <h1>{heading}</h1>
    {user.isPending ? <p>Checking access…</p> : user.error ? <Status error={user.error.message} /> : !user.data ? <Link className="button" href={'/sign-in?next=/' + (developer ? 'developer' : 'admin')}>Sign in</Link>
      : <p className="form-error" role="alert">This area requires platform access.</p>}
  </section>
  return <section className="navora-console platform-console">
    <aside className="console-rail">
      <Link href="/" aria-label="Marketplace"><Mark name={brand?.name} /></Link>
      <p className="console-rail-title">{developer ? 'Developer tools' : 'Super admin'}</p>
      <nav aria-label="Platform console">
        {admin && <Link href="/admin" aria-current={!developer ? 'page' : undefined}><LayoutDashboard size={19} />Platform control</Link>}
        <Link href="/developer" aria-current={developer ? 'page' : undefined}><CodeXml size={19} />Developer tools</Link>
        {developer ? <><a href="#platform-health"><Activity size={18} />System status</a><a href="#platform-integrations"><Settings size={18} />Integrations</a><a href="#platform-activity"><ListChecks size={18} />Audit activity</a><a href="#platform-incidents"><ShieldCheck size={18} />Incidents</a></>
          : <><a href="#listing-moderation"><Store size={18} />Venue management</a><a href="#platform-activity"><ListChecks size={18} />Recent activity</a><a href="#owner-accounts"><UsersRound size={18} />Owner IDs</a><a href="#venue-applications"><Store size={18} />Applications</a><a href="#brand-settings"><Settings size={18} />Brand settings</a></>}
      </nav>
      <div className="console-rail-photo" aria-hidden="true" />
    </aside>
    <div className="console-primary">
      <header className="console-toolbar"><b><ShieldCheck size={22} /> {heading}</b><Link className="console-account" href="/account"><UsersRound size={19} />{user.data?.name}</Link></header>
      <div className="console-banner"><h1>{heading}</h1><p>{developer ? 'Service health, audit events, and incident records.' : 'Monitor bookings, payments, and published venues.'}</p></div>
      <div className="console-content">{developer ? <DeveloperView /> : <AdminView />}</div>
    </div>
  </section>
}

function AdminView() {
  const data = useData<Admin>('platform/admin', 7000)
  const brand = useData<Brand>('brand')
  const action = useAction()
  const router = useRouter()
  const rows = data.data
  return <div className="stack console-admin-data">
    <Status error={data.error?.message ?? brand.error?.message} />
    {data.isPending && <p>Loading marketplace activity…</p>}
    <ManagedAccounts/>
    {rows && <>
      <div className="console-metrics">
        <Metric title="Registered users" value={rows.users} icon={<UsersRound />} />
        <Metric title="Published venues" value={rows.publishedVenues} icon={<Store />} />
        <Metric title="Orders" value={rows.activeOrders} icon={<ClipboardList />} />
        <Metric title="Confirmed stays" value={rows.bookings} icon={<BedDouble />} />
        <Metric title="Invoiced revenue" value={money(rows.invoiced)} icon={<CircleDollarSign />} />
      </div>
      <div className="console-two-column">
        <TrendChart rows={rows.trend} />
        <section className="console-panel">
          <h2><CircleDollarSign size={22} /> Payments</h2>
          <dl className="console-stats"><div><dt>Require review</dt><dd>{rows.reviewPayments}</dd></div><div><dt>Recorded order commission</dt><dd>{money(rows.platformFees??0)}</dd></div></dl>
          <Link className="console-link" href="/developer">View service status</Link>
        </section>
      </div>
      <div id="listing-moderation" className="console-panel scroll-table">
        <h2><Store size={21} /> Listing moderation</h2>
        <table className="data-table"><thead><tr><th>Venue</th><th>City</th><th>Publication</th><th>Action</th></tr></thead><tbody>
          {rows.branches.map(branch => <tr key={branch.id}><td>{branch.name}</td><td>{branch.city}</td><td><span className="stat">{branch.published ? 'Published' : 'Draft'}</span></td>
            <td><button className="button outline compact" disabled={action.busy} onClick={() => void action.run(() => read('platform/admin/listings/' + branch.id, { published: !branch.published }), 'Publication updated.')}>
              {branch.published ? 'Unpublish' : 'Publish'}<span className="sr-only"> {branch.name}</span>
            </button></td></tr>)}
        </tbody></table>
      </div>
      <AuditActivity data={rows.activity} title="Recent platform activity" />
    </>}
    {rows&&<AdminApplications branches={rows.branches}/>}
    {brand.data && <form id="brand-settings" className="console-panel fields" onSubmit={event => {
      event.preventDefault()
      const values = Object.fromEntries(new FormData(event.currentTarget))
      void action.run(async () => { await read('platform/admin/branding', values); router.refresh() }, 'Branding saved.')
    }}>
      <h2><Settings size={22} /> Brand settings</h2>
      <div className="fields two"><label className="field">Platform name<input name="name" minLength={2} maxLength={100} defaultValue={brand.data.name} required /></label>
        <label className="field">Accent color<input type="color" name="accent" defaultValue={brand.data.accent} required /></label></div>
      <div><button className="button" disabled={action.busy}>Save branding</button></div>
    </form>}
    <Status {...action} />
  </div>
}

function AuditActivity({ data, title }: { data: ActivityRow[]; title: string }) {
  return <div id="platform-activity" className="console-panel scroll-table">
    <h2><ListChecks size={22} /> {title}</h2>
    {data.length ? <table className="data-table"><thead><tr><th>Event</th><th>Time (IST)</th></tr></thead>
      <tbody>{data.map(event => <tr key={event.id}><td>{event.action}</td><td>{formatConsoleDate(event.createdAt)}</td></tr>)}</tbody>
    </table> : <p className="muted">No audit events have been recorded.</p>}
  </div>
}

function DeveloperView() {
  const data = useData<Developer>('platform/developer', 5000)
  const row = data.data
  if (!row) return data.isPending ? <p>Checking services…</p> : <Status error={data.error?.message} />
  const worker = row.worker && Date.now() - new Date(row.worker.seenAt).getTime() < 30000
  return <div className="stack">
    <div id="platform-health" className="console-metrics developer-metrics">
      <Metric title="Database round trip" value={row.databaseMs + ' ms'} icon={<Database />} />
      <Metric title="Maintenance worker" value={worker ? 'Active' : 'Offline'} icon={<Activity />} />
      <Metric title="Committed events" value={row.outbox} icon={<ListChecks />} />
      <Metric title="Unreconciled payments" value={row.ledger} icon={<CircleDollarSign />} />
    </div>
    <section id="platform-integrations" className="console-panel">
      <h2><Settings size={21} /> Integrations</h2>
      <dl className="console-stats">
        <div><dt>Razorpay checkout</dt><dd>{row.onlinePayments ? 'Configured' : 'Disabled'}</dd></div>
        <div><dt>Stay calendar export</dt><dd>Available</dd></div>
      </dl>
    </section>
    <AuditActivity data={row.auditEvents} title="Recent audit activity" />
    <div id="platform-incidents" className="console-panel"><h2><ShieldCheck size={21} /> Incidents</h2>
      {row.incidents.length ? row.incidents.map(item => <div className="line-item divider" key={item.id}><span>{item.title}</span><b>{item.status}</b></div>)
        : <p className="muted">No incidents recorded.</p>}
    </div>
  </div>
}
