'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect,useRef,useState,type ReactNode } from 'react'
import { BedDouble,BellRing,BookOpen,CalendarDays,ClipboardList,CookingPot,Globe,LayoutDashboard,LifeBuoy,PartyPopper,Receipt,Settings,Store,Users } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import QRCode from 'qrcode'
import { label,money,paid,read,today,type Brand,type Booking,type Branch,type Dish,type Invoice,type Order,type RoomType,type Ticket,type WaitRequest } from '../lib/api'
import { kindLabels,orderTransitions,recordKinds } from '../../../packages/types'
import { Mark } from './chrome'
import { OwnerOverview } from './console-panels'
import { TicketCard } from './account'
import { EventInquiriesDesk,HotelServicesDesk,ReservationsDesk } from './hospitality-operations'
import { ApplicationDesk,Attendance,DeliveryDesk,GuestAccessDesk,ManagedAccounts,OrderRevenue } from './owner-tools'
import { WebsiteDesk } from './website-desk'
import { HoursDesk } from './order-timing'
import { Status,useAccount,useAction,useData,useLive } from './state'

const sections=[
  ['orders','Orders','order',ClipboardList],['kitchen','Kitchen','kitchen',CookingPot],['cashier','Cashier','cashier',Receipt],
  ['tables','Tables & service','waiter',LayoutDashboard],['reservations','Reservations','manage',CalendarDays],['menu','Menu & inventory','manage',BookOpen],
  ['bookings','Reception','hotel',BedDouble],['guest-services','Guest services','hotel',BellRing],['rooms','Rooms','manage',BedDouble],['vouchers','Vouchers','manage',Receipt],
  ['event-inquiries','Event inquiries','manage',PartyPopper],
  ['delivery','Delivery dispatch','manage',Store],['hours','Restaurant hours','manage',CalendarDays],
  ['website','Website & customer app','manage',Globe],['guest-access','Venue QR and Wi-Fi','manage',Globe],['application','Listing verification','manage',Receipt],
  ['attendance','Attendance','attendance',CalendarDays],
  ['reports','Finance','reports',Receipt],['crm','Customers','manage',Users],['records','Business records','manage',ClipboardList],
  ['staff','Staff','manage',Users],['support','Support','support',LifeBuoy],['settings','Listing settings','manage',Settings],
] as const
const hotelOnly=['bookings','guest-services','rooms'], restaurantOnly=['orders','kitchen','cashier','tables','reservations','menu','vouchers','delivery','hours']

export function Workspace({ branchId, view }: { branchId?: string; view?: string }) {
  const account = useAccount()
  const router = useRouter()
  const data = useData<Branch[]>(account.data&&!account.data.mustChangePassword ? 'ops/branches' : undefined)
  const brand = useData<Brand>('brand').data
  const branch = data.data?.find(item => item.id === branchId) ?? (!branchId ? data.data?.[0] : undefined)
  useLive(branch?.id, Boolean(branch))
  const canManage = branch?.permissions.includes('manage')
  const pages = sections.filter(([key, _, permission]) => branch?.permissions.includes(permission) && (key!=='website'||branch.isOwner) &&
    !(branch.type === 'HOTEL' && restaurantOnly.includes(key)) && !(branch.type === 'RESTAURANT' && hotelOnly.includes(key)))
  const active = view ?? (canManage ? 'overview' : pages[0]?.[0])
  const selected = pages.find(([key]) => key === active)
  const isOverview = active === 'overview' && canManage
  if(account.data?.mustChangePassword) return <section className="shell simple"><h1>Change your temporary password</h1><Link className="button" href="/change-password?next=/dashboard">Change password</Link></section>
  if (!branch) return <section className="shell page workspace-entry">
    <h1>Your workspace</h1>
    {account.isPending || data.isFetching && !data.data ? <p>Loading workspace…</p> : null}
    <Status error={account.error?.message ?? data.error?.message} />
    {!account.isPending && !account.data && !account.error && <Link className="button" href="/sign-in?next=/dashboard">Sign in to workspace</Link>}
    {account.data && data.data && <div className="panel stack">
      <p>{branchId ? 'This branch is unavailable for your account.' : 'You don’t have a branch workspace yet.'}</p>
      <div><Link href={branchId ? '/dashboard' : '/onboarding'} className="button">{branchId ? 'View my branches' : 'List your venue'}</Link></div>
    </div>}
  </section>

  return <section className="navora-console owner-console">
    <aside className="console-rail">
      <Link href="/" aria-label="Marketplace"><Mark name={brand?.name} /></Link>
      <p className="console-rail-title">{canManage ? 'Owner dashboard' : 'Business workspace'}</p>
      <nav aria-label="Operations">
        {canManage && <Link href={'/dashboard/' + branch.id + '/overview'} aria-current={isOverview ? 'page' : undefined}><LayoutDashboard size={19} />Overview</Link>}
        {pages.map(([key, name, _, Icon]) => <Link key={key} href={'/dashboard/' + branch.id + '/' + key}
          aria-current={active === key ? 'page' : undefined}><Icon size={18} />{name}</Link>)}
        {branch.published && <Link href={'/' + (branch.type === 'HOTEL' ? 'hotels' : 'restaurants') + '/' + branch.slug}><Globe size={17} />Public listing</Link>}
        {canManage && <Link href="/onboarding"><Store size={18} />Add venue</Link>}
      </nav>
      <div className="console-rail-photo" aria-hidden="true" />
    </aside>
    <div className="console-primary">
      <header className="console-toolbar">
        <label className="field console-branch"><span>Branch</span>
          <select aria-label="Branch" value={branch.id} onChange={event => router.push('/dashboard/' + event.target.value)}>
            {data.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <Link className="console-account" href="/account"><Users size={19} />{account.data?.name ?? 'My account'}</Link>
      </header>
      <div className={'console-banner ' + (branch.type === 'HOTEL' ? 'hotel-banner' : '')}>
        <h1>{isOverview ? 'Welcome back, ' + (account.data?.name.split(' ')[0] ?? 'owner') : selected?.[1] ?? branch.name}</h1>
        <p>{branch.name} · {branch.city} · {branch.published ? 'Published listing' : 'Awaiting review'}</p>
      </div>
      <div className="console-content stack" key={branch.id + ':' + active}>
        {isOverview ? <OwnerOverview branch={branch} /> : selected ? <Desk branch={branch} view={selected[0]} />
          : <p className="empty">Your role has no access to this section.</p>}
      </div>
    </div>
  </section>
}
function Desk({branch,view}:{branch:Branch;view:string}) {
  switch(view){
    case 'orders':case 'kitchen':case 'cashier':return <OrderDesk branch={branch.id} view={view}/>
    case 'menu':return <MenuDesk branch={branch.id}/>
    case 'tables':return <TableDesk branch={branch}/>
    case 'reservations':return <ReservationsDesk branch={branch.id}/>
    case 'hours':return <HoursDesk branch={branch.id}/>
    case 'website':return <WebsiteDesk branch={branch}/>
    case 'guest-access':return <GuestAccessDesk branch={branch}/>
    case 'application':return <ApplicationDesk branch={branch}/>
    case 'attendance':return <Attendance branch={branch.id} manage={branch.permissions.includes('manage')}/>
    case 'delivery':return <DeliveryDesk branch={branch}/>
    case 'event-inquiries':return <EventInquiriesDesk branch={branch.id}/>
    case 'bookings':return <Reception branch={branch.id}/>
    case 'guest-services':return <HotelServicesDesk branch={branch.id}/>
    case 'rooms':return <RoomDesk branch={branch.id}/>
    case 'vouchers':return <Vouchers branch={branch.id}/>
    case 'reports':return <><Reports branch={branch.id} canRefund={branch.permissions.includes('manage')}/>{branch.type==='RESTAURANT'&&<OrderRevenue branch={branch.id}/>}</>
    case 'crm':return <Contacts branch={branch.id}/>
    case 'records':return <Records branch={branch.id}/>
    case 'staff':return <>{branch.isOwner&&<ManagedAccounts branch={branch.id}/>}<Staff branch={branch.id}/></>
    case 'support':return <SupportDesk branch={branch.id}/>
    case 'settings':return <SettingsDesk branch={branch.id}/>
  }
}
function DataState({pending,error,empty}:{pending:boolean;error?:Error|null;empty?:string}) {
  if(pending)return <p className="muted">Loading…</p>
  if(error)return <Status error={error.message}/>
  return empty?<p className="empty">{empty}</p>:null
}
function OrderDesk({branch,view}:{branch:string;view:string}) {
  const items=useData<Order[]>('ops/'+branch+'/orders?view='+view,4000)
  const [checked,setChecked]=useState<string[]>([])
  const action=useAction()
  return <>
    {view==='cashier'&&<><RequestQueue branch={branch} view="cashier"/><div className="panel row-between"><span>{checked.length} orders selected</span>
      <button className="button" disabled={checked.length<2||action.busy} onClick={()=>void action.run(async()=>{await read('ops/'+branch+'/cash',{orders:checked},crypto.randomUUID());setChecked([])},'Combined cash payment recorded.')}>Record combined cash payment</button><Status {...action}/></div></>}
    <DataState pending={items.isPending} error={items.error} empty={!items.data?.length?'No orders in this queue.':undefined}/>
    <div className="record-list">{items.data?.map(item=><KitchenCard key={item.id} {...{item,branch,view}} selected={checked.includes(item.id)} toggle={()=>{
      setChecked(old=>old.includes(item.id)?old.filter(v=>v!==item.id):[...old,item.id])
    }}/>)}</div>
  </>
}
function KitchenCard({item,branch,view,selected,toggle}:{item:Order;branch:string;view:string;selected:boolean;toggle:()=>void}) {
  const action=useAction()
  const balance=item.total-paid(item.payments)
  const next=(orderTransitions[item.status]??[]).filter(s=>{
    if(view==='kitchen')return ['ACCEPTED','PREPARING','READY'].includes(s)
    if(s==='COMPLETED'&&balance>0)return false
    if(s==='OUT_FOR_DELIVERY')return item.mode==='DELIVERY'
    if(s==='SERVED')return item.mode==='DINE_IN'
    if(s==='COMPLETED'&&item.mode==='DELIVERY')return item.status==='OUT_FOR_DELIVERY'
    return true
  })
  return <article className="panel record-card"><div className="row-between"><span className="eyebrow">{item.reference}</span><span className="stat">{label(item.status)}</span></div>
    <h3>{item.parentId?'Additional ticket':label(item.mode)}</h3>
    {item.tableGuest&&<p className="small">{item.tableGuest.dining.table.label} · {item.tableGuest.name}</p>}
    {item.address&&view!=='kitchen'&&<p className="muted small">{item.address}</p>}
    <div className="list">{item.items.map(line=><div className="line-item" key={line.id}><span>{line.quantity} × {line.name}{line.prepMinutes&&<small className="muted"> · {line.prepMinutes} min</small>}{line.notes&&<span className="muted small"> · {line.notes}</span>}</span>{view!=='kitchen'&&<b>{money(line.total)}</b>}</div>)}</div>
    {view!=='kitchen'&&<div className="line-item divider"><span>Balance due</span><b>{money(balance)}</b></div>}
    <div className="form-actions">{next.map(status=><button className={'button compact '+(status==='CANCELLED'?'outline':'')} key={status} disabled={action.busy} onClick={()=>void action.run(()=>read('ops/'+branch+'/orders/'+item.id+'/status',{status}))}>
      {({ACCEPTED:'Accept',PREPARING:'Start preparation',READY:'Mark ready',SERVED:'Mark served',OUT_FOR_DELIVERY:'Dispatch',COMPLETED:'Complete',CANCELLED:'Cancel'} as Record<string,string>)[status]}</button>)}</div>
    {view==='cashier'&&balance>0&&!['CANCELLED','COMPLETED'].includes(item.status)&&<div className="form-actions">
      <button className="button compact outline" disabled={action.busy} onClick={()=>void action.run(()=>read('ops/'+branch+'/cash',{orders:[item.id]},crypto.randomUUID()),'Cash payment recorded.')}>Record cash received</button>
      {item.tableGuest&&<label className="check"><input type="checkbox" checked={selected} onChange={toggle}/> Combine bill</label>}
    </div>}<Status {...action}/>
  </article>
}
type Table={id:string;label:string;seats:number;qrCode:string;sessions:{id:string;_count:{guests:number}}[]}
function TableDesk({branch}:{branch:Branch}) {
  const data=useData<Table[]>('ops/'+branch.id+'/tables',4500)
  return <><RequestQueue branch={branch.id} view="waiter"/>
    <h3 className="section-heading">Dining tables</h3>
    {branch.permissions.includes('manage')&&<CreateForm title="Add a table" path={'ops/'+branch.id+'/tables'}
      fields={[['label','Table label'],['seats','Seats','number'],['waiterEmail','Assigned waiter email','email',true]]}
      payload={v=>({label:v.label,seats:Number(v.seats),waiterEmail:v.waiterEmail||undefined})}/>}
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No tables are assigned to this account.':undefined}/>
    <div className="record-list">{data.data?.map(table=><TableCard key={table.id} table={table} branch={branch.id}/>)}</div>
  </>
}
function TableCard({table,branch}:{table:Table;branch:string}) {
  const action=useAction()
  const active=table.sessions[0]
  const [qrOpen,setQrOpen]=useState(false),[qrImage,setQrImage]=useState('')
  useEffect(()=>{
    let cancelled=false
    if(qrOpen)void QRCode.toDataURL(window.location.origin+'/table/'+table.qrCode,{width:280,margin:2})
      .then(value=>{if(!cancelled)setQrImage(value)})
      .catch(()=>{if(!cancelled)setQrImage('')})
    return ()=>{cancelled=true}
  },[qrOpen,table.qrCode])
  return <article className="panel record-card"><div className="row-between"><h3>{table.label}</h3><span className="stat">{active?'Dining open':'Closed'}</span></div>
    <p>{table.seats} seats{active?' · '+active._count.guests+' joined':''}</p><div className="form-actions">
      <button className="button compact" disabled={action.busy} onClick={()=>void action.run(()=>read('ops/'+branch+'/tables/'+table.id+'/session',{open:!active}))}>{active?'Close session':'Open dining session'}</button>
      <button className="button compact outline" onClick={()=>setQrOpen(true)}>Show QR code</button>
      <button className="button compact outline" disabled={action.busy} onClick={()=>void action.run(async()=>{await navigator.clipboard.writeText(window.location.origin+'/table/'+table.qrCode)},'Table link copied.')}>Copy link</button>
    </div><Status {...action}/>
    <Modal open={qrOpen} close={()=>setQrOpen(false)} title={'Table '+table.label} description="Scan to join this table’s active dining session.">
      {qrImage?<><img src={qrImage} alt={'Ordering QR code for '+table.label} style={{width:260,margin:'0 auto 12px'}}/><a className="button outline compact" href={qrImage} download={table.label+'-qr.png'}>Download table QR PNG</a></>:<p>Preparing QR code…</p>}
      <Link className="button outline" href={'/table/'+table.qrCode} target="_blank">Open guest link</Link>
    </Modal>
  </article>
}
function RequestQueue({branch,view}:{branch:string;view:'cashier'|'waiter'}) {
  const data=useData<WaitRequest[]>('ops/'+branch+'/requests?view='+view,3500)
  return <section className="stack"><h3 className="section-heading">{view==='cashier'?'Bill requests':'Service requests'}</h3>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No requests in this queue.':undefined}/>
    <div className="record-list">{data.data?.map(request=><RequestCard key={request.id} {...{request,branch,view}}/>)}</div>
  </section>
}
function RequestCard({request,branch,view}:{request:WaitRequest;branch:string;view:'cashier'|'waiter'}) {
  const action=useAction()
  const orders=request.guest?.orders?.filter(order=>!['HELD','EXPIRED','CANCELLED'].includes(order.status))??[]
  return <article className="panel record-card"><div className="row-between"><h3>{label(request.kind)}</h3><span className="stat">{label(request.status)}</span></div>
    <p>{request.guest?.dining.table.label} · {request.guest?.name}</p>
    {view==='cashier'&&orders.map(order=><div className="line-item" key={order.id}><span>{order.reference}</span><b>{money(order.total-paid(order.payments))}</b></div>)}
    {request.status!=='RESOLVED'&&<button className="button compact" disabled={action.busy} onClick={()=>void action.run(()=>read('ops/'+branch+'/requests/'+request.id,{status:request.status==='NEW'?'ACKNOWLEDGED':'RESOLVED'}))}>{request.status==='NEW'?'Acknowledge':'Resolve request'}</button>}
    <Status {...action}/>
  </article>
}
function MenuDesk({branch}:{branch:string}) {
  const rows=useData<Dish[]>('ops/'+branch+'/menu',6000),[edited,setEdited]=useState<Dish|undefined>()
  return <><div className="form-actions"><button className="button" onClick={()=>setEdited({id:'',name:'',category:'',description:'',price:0,prepMinutes:15,taxBps:500,inclusive:false,available:true,stock:0,reserved:0,active:true})}>Add menu item</button></div>
    <DataState pending={rows.isPending} error={rows.error} empty={!rows.data?.length?'Add your first menu item.':undefined}/>
    {!!rows.data?.length&&<div className="panel scroll-table"><table className="data-table"><thead><tr><th>Dish</th><th>Prep time</th><th>Price</th><th>Available</th><th>Reserved</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.data.map(item=><tr key={item.id}><td><b>{item.name}</b><br/><span className="small muted">{item.category}</span></td><td>{item.prepMinutes??15} min</td><td>{money(item.price)}</td><td>{(item.stock??0)-(item.reserved??0)}</td><td>{item.reserved}</td><td>{item.active?'Visible':'Hidden'}</td>
        <td><button className="button outline compact" onClick={()=>setEdited(item)}>Edit<span className="sr-only"> {item.name}</span></button></td></tr>)}</tbody></table></div>}
    <Modal open={Boolean(edited)} close={()=>setEdited(undefined)} title={edited?.id?'Edit menu item':'Add menu item'} description="Set preparation time, price, tax treatment, and stock.">
      {edited&&<MenuEditor branch={branch} item={edited} close={()=>setEdited(undefined)}/>}
    </Modal>
  </>
}
function MenuEditor({branch,item,close}:{branch:string;item:Dish;close:()=>void}) {
  const action=useAction()
  return <form className="fields" onSubmit={e=>{
    e.preventDefault();const v=new FormData(e.currentTarget)
    void action.run(async()=>{await read('ops/'+branch+'/menu',{itemId:item.id||undefined,name:v.get('name'),category:v.get('category'),
      description:v.get('description'),price:Math.round(Number(v.get('price'))*100),prepMinutes:Number(v.get('prepMinutes')),taxBps:Math.round(Number(v.get('gst'))*100),
      stock:Number(v.get('stock')),inclusive:v.has('inclusive'),active:v.has('active')});close()})
  }}>
    <div className="fields two"><Field name="name" title="Dish name" value={item.name}/><Field name="category" title="Category" value={item.category}/></div>
    <label className="field">Description<textarea name="description" maxLength={600} defaultValue={item.description}/></label>
    <div className="fields two"><Field name="price" title="Price (₹)" type="number" value={item.price/100} step=".01"/><Field name="gst" title="GST (%)" type="number" value={item.taxBps/100} step=".01"/></div>
    <label className="field">Preparation time (minutes)<input name="prepMinutes" type="number" min={1} max={240} required defaultValue={item.prepMinutes??15}/></label>
    <Field name="stock" title="Physical stock" type="number" value={item.stock}/>
    <label className="check"><input name="inclusive" type="checkbox" defaultChecked={item.inclusive}/> Price includes GST</label><label className="check"><input name="active" type="checkbox" defaultChecked={item.active}/> Visible on menu</label>
    <button className="button" disabled={action.busy}>Save menu item</button><Status {...action}/>
  </form>
}
function Reception({branch}:{branch:string}) {
  const data=useData<Booking[]>('ops/'+branch+'/bookings',4500)
  const rows=data.data??[]
  return <><div className="tiles"><Tile title="Confirmed" value={rows.filter(r=>r.status==='CONFIRMED').length}/><Tile title="Checked in" value={rows.filter(r=>r.status==='CHECKED_IN').length}/><Tile title="Checked out" value={rows.filter(r=>r.status==='CHECKED_OUT').length}/></div>
    <DataState pending={data.isPending} error={data.error} empty={!rows.length?'No bookings for this property yet.':undefined}/>
    <div className="record-list">{rows.map(item=><ReceptionCard key={item.id} item={item} branch={branch}/>)}</div></>
}
function ReceptionCard({item,branch}:{item:Booking;branch:string}) {
  const action=useAction()
  const path='ops/'+branch+'/bookings/'+item.id,balance=item.total-paid(item.payments)
  return <article className="panel record-card"><div className="row-between"><span className="eyebrow">{item.reference}</span><span className="stat">{label(item.status)}</span></div>
    <h3>{item.user?.name}</h3><p>{item.room.type.name} · Room {item.room.number}</p><p className="muted small">{item.arrival.slice(0,10)} to {item.departure.slice(0,10)}</p><div className="line-item divider"><span>Balance due</span><b>{money(balance)}</b></div>
    <div className="form-actions">
      {item.status==='CONFIRMED'&&<><button className="button compact" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/status',{status:'CHECKED_IN'}))}>Check in</button>
        {!paid(item.payments)&&<button className="button outline compact" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/status',{status:'CANCELLED'}))}>Cancel booking</button>}</>}
      {['CONFIRMED','CHECKED_IN'].includes(item.status)&&balance>0&&<button className="button outline compact" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/cash',{}),'Payment recorded.')}>Record cash received</button>}
      {item.status==='CHECKED_IN'&&balance===0&&<button className="button compact" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/status',{status:'CHECKED_OUT'}))}>Check out</button>}
    </div><Status {...action}/>
  </article>
}
function RoomDesk({branch}:{branch:string}) {
  const path='ops/'+branch+'/rooms',data=useData<RoomType[]>(path)
  return <><CreateForm title="Add a physical room" path={path}
    fields={[['name','Room type name'],['number','Room number'],['description','Description'],['rate','Nightly rate (₹)','number'],['maxGuests','Guest capacity','number']]}
    extra={<label className="check"><input type="checkbox" name="ac"/> Air conditioning</label>}
    payload={v=>({name:v.name,number:v.number,description:v.description,rate:Math.round(Number(v.rate)*100),maxGuests:Number(v.maxGuests),airConditioned:v.ac==='on'})}/>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No room types yet.':undefined}/>
    <div className="record-list">{data.data?.map(room=><article className="panel record-card" key={room.id}><h3>{room.name}</h3><p>{room.airConditioned?'AC':'Non-AC'} · {room.maxGuests} guests · {money(room.rate)} per night</p>
      <p className="small muted">Rooms {room.rooms?.map(r=>r.number).join(', ')}</p></article>)}</div></>
}
function Vouchers({branch}:{branch:string}) {
  const path='ops/'+branch+'/vouchers'
  const data=useData<{id:string;code:string;amount:number;remaining:number}[]>(path)
  return <><CreateForm title="Create voucher" path={path} fields={[['code','Voucher code'],['amount','Discount (₹)','number'],['remaining','Maximum uses','number']]}
    payload={v=>({code:v.code,amount:Math.round(Number(v.amount)*100),remaining:Number(v.remaining)})}/>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No vouchers issued.':undefined}/>
    <div className="record-list">{data.data?.map(v=><article className="panel record-card" key={v.id}><h3>{v.code}</h3><p>{money(v.amount)} discount · {v.remaining} uses remaining</p></article>)}</div></>
}
type Report={invoices:{_sum:{net:number;tax:number;discount:number;total:number};_count:number};payments:{status:string;_sum:{amount:number}}[];refunds:{_sum:{amount:number}};expenses:{_sum:{amount:number}};recent:Invoice[]}
function Reports({branch,canRefund}:{branch:string;canRefund:boolean}) {
  const [month,setMonth]=useState(today().slice(0,7))
  const data=useData<Report>('ops/'+branch+'/report?month='+month,15000)
  const report=data.data
  return <><label className="field" style={{maxWidth:220}}>Reporting month<input type="month" required value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/></label>
    <DataState pending={data.isPending} error={data.error}/>
    {report&&<><div className="tiles"><Tile title="Invoiced" value={money(report.invoices._sum.total??0)}/><Tile title="GST invoiced" value={money(report.invoices._sum.tax??0)}/><Tile title="Discounts applied" value={money(report.invoices._sum.discount??0)}/><Tile title="Cash & verified captures" value={money(report.payments.find(p=>p.status==='CAPTURED')?._sum.amount??0)}/><Tile title="Refunds recorded" value={money(report.refunds._sum.amount??0)}/><Tile title="Recorded expenses" value={money(report.expenses._sum.amount??0)}/></div>
      <div className="panel scroll-table"><p className="muted">{report.invoices._count} invoices issued this month</p><table className="data-table"><thead><tr><th>Invoice</th><th>Net</th><th>GST</th><th>Total</th></tr></thead><tbody>{report.recent.map(row=><tr key={row.id}><td>{row.reference}</td><td>{money(row.net)}</td><td>{money(row.tax)}</td><td>{money(row.total)}</td></tr>)}</tbody></table></div></>}
    <Refunds branch={branch} canRefund={canRefund}/>
  </>
}
type ReceiptPayment={id:string;provider:string;amount:number;reference:string;refunded:number}
function Refunds({branch,canRefund}:{branch:string;canRefund:boolean}) {
  const data=useData<ReceiptPayment[]>('ops/'+branch+'/payments')
  return <section className="stack"><h3 className="section-heading">Completed receipts</h3>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No captured payments from completed orders or stays.':undefined}/>
    <div className="record-list">{data.data?.map(receipt=><article className="panel record-card" key={receipt.id}><h3>{receipt.reference}</h3>
      <p>{label(receipt.provider)} · {money(receipt.amount)} received · {money(receipt.refunded)} refunded</p>
      {canRefund&&receipt.provider==='CASH'&&receipt.amount>receipt.refunded&&<CreateForm title="Record cash returned" path={'ops/'+branch+'/payments/'+receipt.id+'/refund'}
        fields={[[ 'amount','Cash returned (₹)','number'],['reason','Reason']]}
        payload={v=>({amount:Math.round(Number(v.amount)*100),reason:v.reason})}/>}
    </article>)}</div>
  </section>
}
function Contacts({branch}:{branch:string}) {
  const data=useData<{id:string;name:string;completed:number;totalSpent:number}[]>('ops/'+branch+'/crm')
  return <><DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'Completed orders create customer activity here.':undefined}/>
    <div className="record-list">{data.data?.map(row=><article className="panel record-card" key={row.id}><h3>{row.name}</h3><p>{row.completed} completed orders · {money(row.totalSpent)} total spend</p></article>)}</div></>
}
type BusinessRecord={id:string;kind:typeof recordKinds[number];title:string;notes:string;status:string;amount?:number}
function Records({branch}:{branch:string}) {
  const [kind,setKind]=useState<BusinessRecord['kind']>('SUPPLIER')
  const path='ops/'+branch+'/records'
  const data=useData<BusinessRecord[]>(path+'?kind='+kind)
  return <><label className="field" style={{maxWidth:225}}>Record type<select value={kind} onChange={e=>setKind(e.target.value as BusinessRecord['kind'])}>{recordKinds.map(x=><option key={x} value={x}>{kindLabels[x]}</option>)}</select></label>
    <CreateForm title="Create record" path={path} fields={[['title','Title'],['notes','Notes','text',true],['amount','Amount (₹)','number',true]]}
      payload={v=>({kind,title:v.title,notes:v.notes||'',amount:v.amount?Math.round(Number(v.amount)*100):undefined,status:'OPEN'})}/>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No records in this category.':undefined}/>
    <div className="record-list">{data.data?.map(item=><RecordCard key={item.id} path={path} item={item}/>)}</div></>
}
function RecordCard({path,item}:{path:string;item:BusinessRecord}) {
  const a=useAction()
  return <article className="panel record-card"><div className="row-between"><h3>{item.title}</h3><span className="stat">{label(item.status)}</span></div><p>{item.notes}</p>
    {item.amount!=null&&<p>{money(item.amount)}</p>}<div className="form-actions">{item.status!=='CLOSED'&&<button className="button compact outline" disabled={a.busy}
      onClick={()=>void a.run(()=>read(path,{recordId:item.id,kind:item.kind,title:item.title,notes:item.notes,amount:item.amount??undefined,status:item.status==='OPEN'?'IN_PROGRESS':'CLOSED'}))}>{item.status==='OPEN'?'Start':'Close record'}</button>}</div><Status {...a}/>
  </article>
}
function Staff({branch}:{branch:string}) {
  const path='ops/'+branch+'/staff'
  const data=useData<{id:string;role:string;user:{name:string;email:string}}[]>(path)
  return <><CreateForm title="Assign staff role" path={path} fields={[['email','Registered staff email','email']]}
    extra={<label className="field">Role<select name="role">{['CHEF','WAITER','CASHIER','RECEPTION','SUPPORT','ACCOUNTANT'].map(role=><option key={role} value={role}>{label(role)}</option>)}</select></label>}
    payload={v=>({email:v.email,role:v.role})}/>
    <DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No staff assignments yet.':undefined}/>
    <div className="record-list">{data.data?.map(m=><article className="panel record-card" key={m.id}><div className="row-between"><h3>{m.user.name}</h3><span className="stat">{label(m.role)}</span></div><p className="muted">{m.user.email}</p></article>)}</div></>
}
function SupportDesk({branch}:{branch:string}) {
  const data=useData<Ticket[]>('ops/'+branch+'/tickets',4500)
  return <><DataState pending={data.isPending} error={data.error} empty={!data.data?.length?'No support tickets for this branch.':undefined}/>
    <div className="record-list">{data.data?.map(ticket=><TicketCard key={ticket.id} ticket={ticket} branch={branch}/>)}</div></>
}
function SettingsDesk({branch}:{branch:string}) {
  const path='ops/'+branch+'/settings'
  const data=useData<{id:string;name:string;category:string;description:string;openForOrders:boolean;autoFeedbackTicket:boolean}>(path)
  const action=useAction()
  const row=data.data
  return <><DataState pending={data.isPending} error={data.error}/>{row&&<form className="panel fields" onSubmit={e=>{
    e.preventDefault();const v=new FormData(e.currentTarget)
    void action.run(()=>read(path,{name:v.get('name'),category:v.get('category'),description:v.get('description'),openForOrders:v.has('open'),autoFeedbackTicket:v.has('tickets')}),'Listing saved.')
  }}><div className="fields two"><Field name="name" title="Listing name" value={row.name}/><Field name="category" title="Cuisine or property style" value={row.category}/></div>
    <label className="field">Description<textarea name="description" defaultValue={row.description} required minLength={15} maxLength={650}/></label>
    <label className="check"><input name="open" type="checkbox" defaultChecked={row.openForOrders}/> Open for orders</label>
    <label className="check"><input name="tickets" type="checkbox" defaultChecked={row.autoFeedbackTicket}/> Create tickets for low ratings</label>
    <div><button className="button" disabled={action.busy}>Save listing</button></div><Status {...action}/>
  </form>}</>
}
function Modal({open,close,title,description,children}:{open:boolean;close:()=>void;title:string;description:string;children:ReactNode}) {
  return <Dialog.Root open={open} onOpenChange={value=>{if(!value)close()}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
    <Dialog.Content className="dialog-content panel"><div className="row-between"><Dialog.Title>{title}</Dialog.Title><Dialog.Close className="button outline compact">Close</Dialog.Close></div>
      <Dialog.Description className="muted">{description}</Dialog.Description>{children}</Dialog.Content></Dialog.Portal></Dialog.Root>
}
type FieldSpec=[string,string,string?,boolean?]
function Field({name,title,type='text',value,optional=false,step}:{name:string;title:string;type?:string;value?:string|number;optional?:boolean;step?:string}) {
  return <label className="field">{title}<input name={name} type={type} defaultValue={value} required={!optional}
    min={type==='number'?0:undefined} step={step??(type==='number'?'any':undefined)} maxLength={type==='text'?180:undefined}/></label>
}
function CreateForm({title,path,fields,extra,payload}:{title:string;path:string;fields:FieldSpec[];extra?:ReactNode;payload:(values:Record<string,string>)=>unknown}) {
  const a=useAction()
  const retry=useRef<{body:string;key:string}|undefined>(undefined)
  return <details className="panel"><summary>{title}</summary><form className="fields" style={{marginTop:12}} onSubmit={e=>{
    e.preventDefault();const form=e.currentTarget,values=Object.fromEntries(new FormData(form)) as Record<string,string>
    const input=payload(values),body=JSON.stringify(input)
    if(retry.current?.body!==body)retry.current={body,key:crypto.randomUUID()}
    const key=retry.current.key
    void a.run(async()=>{await read(path,input,key);retry.current=undefined;form.reset()},'Saved.')
  }}><div className="fields two">{fields.map(([name,title,type,optional])=><Field key={name} {...{name,title,type,optional}}/>)}</div>{extra}
    <div><button className="button" disabled={a.busy}>Save</button></div><Status {...a}/></form></details>
}
export function Tile({title,value}:{title:string;value:string|number}) {return <div className="tile"><b>{value}</b><span>{title}</span></div>}
