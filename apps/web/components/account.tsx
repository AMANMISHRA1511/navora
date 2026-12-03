'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { BedDouble,CalendarPlus,Heart,LifeBuoy,LogOut,Receipt,Utensils } from 'lucide-react'
import { label,money,paid,read,type Booking,type Listing,type Order,type Ticket,type WaitRequest } from '../lib/api'
import { WifiInfo,type GuestWifi } from './owner-tools'
import { OrderProgress } from './order-timing'
import { Plans } from './experiences'
import { GuestServicePanel } from './hospitality-operations'
import { ListingCard } from './discover'
import { Status,useAccount,useAction,useData,useLive } from './state'
import { Balance,openOnline } from './venue'

type AccountRoute={tab?:string;order?:string;booking?:string;dining?:string}
type Dining={id:string;name:string;dining:{table:{label:string;branchId:string}};orders:Order[];requests:WaitRequest[]}
export function Account({route}:{route:AccountRoute}) {
  const auth=useAccount(),user=auth.data,router=useRouter(),action=useAction()
  const tab=route.tab&&['orders','stays','plans','saved','support','rewards'].includes(route.tab)?route.tab:(route.booking?'stays':'orders')
  useLive(undefined,Boolean(user))
  if(auth.isPending)return <section className="shell simple"><p>Checking your account…</p></section>
  if(user?.mustChangePassword)return <section className="shell simple"><h1>Change your temporary password</h1><Link className="button" href="/change-password">Change password</Link></section>
  if(!user)return <section className="shell simple"><h1>Your account</h1><p>Sign in to manage your orders, stays, and plans.</p><Link className="button" href={'/sign-in?next='+encodeURIComponent(tab==='orders'?'/account':'/account?tab='+tab)}>Sign in</Link><Status error={auth.error?.message}/></section>
  return <section className="shell page">
    <div className="dashboard-title"><p className="eyebrow">YOUR ACCOUNT</p><div className="row-between"><h1>Hello, {user.name.split(' ')[0]}</h1>
      <div className="form-actions">{user.memberships.length>0&&<Link className="button outline" href="/dashboard">Business workspace</Link>}
        {user.platformRole==='ADMIN'&&<Link className="button outline" href="/admin">Platform admin</Link>}
        {user.platformRole&&<Link className="button outline" href="/developer">Developer</Link>}
        <button className="button outline" onClick={()=>void action.run(async()=>{await read('auth/logout',{});router.replace('/')})}><LogOut size={16}/> Sign out</button></div>
    </div></div>
    <nav className="pill-group" aria-label="Account sections">{[['orders','Orders',Utensils],['stays','Stays',BedDouble],['plans','Plans',CalendarPlus],['saved','Saved places',Heart],['support','Support',LifeBuoy],['rewards','Rewards',Receipt]].map(([key,name,Icon])=>{
      const icon=Icon as typeof Heart
      const Item=icon
      return <Link key={String(key)} className={'pill '+(tab===key?'current':'')} href={'/account?tab='+key}><Item size={15}/>{String(name)}</Link>
    })}</nav>
    <div className="account-pane stack-loose">
      {route.dining&&<DiningPanel id={route.dining}/>}
      {tab==='orders'&&<Orders focused={route.order}/>}
      {tab==='stays'&&<Stays focused={route.booking}/>}
      {tab==='plans'&&<Plans/>}
      {tab==='saved'&&<Saved/>}
      {tab==='support'&&<Support/>}
      {tab==='rewards'&&<Rewards/>}
    </div><Status {...action}/>
  </section>
}
function QueryStatus({pending,error,empty}:{pending:boolean;error?:string;empty?:string}) {
  if(pending)return <p className="muted">Loading…</p>
  if(error)return <p className="form-error" role="alert">{error}</p>
  if(empty)return <p className="empty">{empty}</p>
  return null
}
function Orders({focused}:{focused?:string}) {
  const data=useData<Order>(focused?'orders/'+focused:undefined,4000)
  const all=useData<Order[]>(focused?undefined:'orders',5000)
  const rows=focused?(data.data?[data.data]:[]):all.data??[]
  const q=focused?data:all
  return <><div className="row-between"><h2 className="section-heading">{focused?'Order details':'Your orders'}</h2>{focused&&<Link className="inline-link" href="/account?tab=orders">All orders</Link>}</div>
    <QueryStatus pending={q.isPending} error={q.error?.message} empty={!rows.length?'No orders yet.':undefined}/>
    <div className="record-list">{rows.map(item=><OrderCard item={item} focused={Boolean(focused)} key={item.id}/>)}</div></>
}
function OrderCard({item,focused}:{item:Order;focused:boolean}) {
  const action=useAction(),[consented,setConsented]=useState(false)
  const canAdd=['PLACED','ACCEPTED','PREPARING','READY','SERVED'].includes(item.status)&&item.tableGuestId
  const venue='/restaurants/'+item.branch.slug
  return <article className="panel record-card"><div className="row-between"><span className="eyebrow">{item.reference}</span><span className="stat">{label(item.status)}</span></div>
    <h3>{item.branch.name}</h3><p className="small muted">{label(item.mode)}{item.tableGuest?' · '+item.tableGuest.dining.table.label:''}</p>
    {item.parentId&&<p className="small">Additional order</p>}
    <div className="list">{item.items.map(line=><div className="line-item" key={line.id}><span>{line.quantity} × {line.name}{line.notes&&<span className="muted small"> · {line.notes}</span>}</span><b>{money(line.total)}</b></div>)}</div>
    {['PLACED','ACCEPTED','PREPARING'].includes(item.status)&&(focused?<OrderProgress id={item.id}/>:<Link className="inline-link" href={'/account?order='+item.id}>Track preparation</Link>)}
    <Balance item={item}/>
    {item.status==='HELD'&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>openOnline('order',item.id))}>Continue payment</button>}
    {canAdd&&<div className="form-actions"><Link className="button outline compact" href={venue+'?guest='+item.tableGuestId+'&parent='+item.id}>Add to this order</Link><Link className="button outline compact" href={venue+'?guest='+item.tableGuestId}>New order</Link><Link className="button outline compact" href={'/account?dining='+item.tableGuestId}>Table service</Link></div>}
    {canAdd&&paid(item.payments)<item.total&&<div className="form-actions"><button className="button outline compact" disabled={action.busy} type="button" onClick={()=>void action.run(async()=>{await read('orders/'+item.id+'/bill-consent',{authorized:true});setConsented(true)},'Combined payment authorized.')}>Authorize combined bill</button>
      <button className="button outline compact" disabled={action.busy} type="button" onClick={()=>void action.run(async()=>{await read('orders/'+item.id+'/bill-consent',{authorized:false});setConsented(false)},'Combined payment authorization revoked.')}>Revoke authorization</button>{consented&&<span className="stat">Authorized</span>}</div>}
    {item.status==='COMPLETED'&&<ReviewForm id={item.id} type="order"/>}
    <Status {...action}/>
  </article>
}
function Stays({focused}:{focused?:string}) {
  const one=useData<Booking>(focused?'bookings/'+focused:undefined,4000)
  const all=useData<Booking[]>(focused?undefined:'bookings',5000)
  const rows=focused?(one.data?[one.data]:[]):all.data??[]
  const q=focused?one:all
  return <><div className="row-between"><h2 className="section-heading">{focused?'Booking details':'Your stays'}</h2>{focused&&<Link className="inline-link" href="/account?tab=stays">All stays</Link>}</div>
    <QueryStatus pending={q.isPending} error={q.error?.message} empty={!rows.length?'No stays booked yet.':undefined}/>
    <div className="record-list">{rows.map(item=><StayCard item={item} key={item.id}/>)}</div></>
}
function StayCard({item}:{item:Booking}) {
  const action=useAction()
  return <article className="panel record-card"><div className="row-between"><span className="eyebrow">{item.reference}</span><span className="stat">{label(item.status)}</span></div>
    <h3>{item.branch.name}</h3><p>{item.room.type.name} · {item.guests} {item.guests===1?'guest':'guests'}</p>
    <p className="muted small">{item.arrival.slice(0,10)} to {item.departure.slice(0,10)}</p><Balance item={item}/>
    {['CONFIRMED','CHECKED_IN'].includes(item.status)&&<div className="form-actions">
      <a className="button outline" href={stayCalendar(item)} download={item.reference+'.ics'}><CalendarPlus size={16}/> Add to calendar</a>
      {item.guestCode&&item.status==='CHECKED_IN'&&<Link className="button outline" href={'/guest/'+item.guestCode}>Open guest folio</Link>}
    </div>}
    {item.status==='HELD'&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>openOnline('booking',item.id))}>Continue payment</button>}
    {item.status==='CHECKED_OUT'&&<ReviewForm id={item.id} type="booking"/>}<Status {...action}/>
  </article>
}
function stayCalendar(item:Booking) {
  const date=(value:string)=>value.slice(0,10).replaceAll('-','')
  const stamp=new Date(item.createdAt).toISOString().replace(/[-:]|\.\d{3}/g,'')
  const venue=item.branch.name.replaceAll('\\','\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[,;]/g,'\\$&')
  const encoder=new TextEncoder()
  let summary='',bytes=0
  for(const character of 'SUMMARY:Stay at '+venue) {
    const size=encoder.encode(character).length
    if(bytes+size>75) {
      summary+='\r\n '
      bytes=1
    }
    summary+=character
    bytes+=size
  }
  const lines=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Navora//Stay Booking//EN',
    'BEGIN:VEVENT','UID:'+item.id+'@navora','DTSTAMP:'+stamp,
    'DTSTART;VALUE=DATE:'+date(item.arrival),'DTEND;VALUE=DATE:'+date(item.departure),
    summary,'END:VEVENT','END:VCALENDAR','',
  ]
  return 'data:text/calendar;charset=utf-8,'+encodeURIComponent(lines.join('\r\n'))
}
function ReviewForm({id,type}:{id:string;type:'order'|'booking'}) {
  const action=useAction(),[done,setDone]=useState(false)
  if(done)return <p className="form-notice">Review submitted.</p>
  return <details><summary>Leave a review</summary><form className="fields" onSubmit={e=>{
    e.preventDefault();const data=new FormData(e.currentTarget)
    void action.run(async()=>{await read('reviews',{type,sourceId:id,rating:Number(data.get('rating')),body:data.get('body')});setDone(true)})
  }}><label className="field">Rating<select name="rating">{[5,4,3,2,1].map(r=><option key={r} value={r}>{r} / 5</option>)}</select></label>
    <label className="field">Review<textarea name="body" required minLength={5} maxLength={1800}/></label>
    <button className="button outline" disabled={action.busy}>Post review</button><Status {...action}/>
  </form></details>
}
function Saved() {
  const q=useData<Listing[]>('me/favorites')
  return <><h2 className="section-heading">Saved places</h2><QueryStatus pending={q.isPending} error={q.error?.message} empty={!q.data?.length?'Save a place with the heart button to find it here.':undefined}/><div className="cards">{q.data?.map(listing=><ListingCard key={listing.id} listing={listing}/>)}</div></>
}
function Rewards() {
  const q=useData<{id:string;points:number;createdAt:string}[]>('me/rewards')
  return <><h2 className="section-heading">Rewards</h2><QueryStatus pending={q.isPending} error={q.error?.message} empty={!q.data?.length?'Points from completed orders will appear here.':undefined}/>
    {q.data&&q.data.length>0&&<div className="panel"><b>{q.data.reduce((sum,r)=>sum+r.points,0)} points earned</b>
      {q.data.map(r=><div className="line-item divider" key={r.id}><span>{r.createdAt.slice(0,10)}</span><b>+{r.points}</b></div>)}</div>}</>
}
function Support() {
  const tickets=useData<Ticket[]>('me/tickets',6000),venues=useData<Listing[]>('listings'),action=useAction()
  return <><h2 className="section-heading">Help and support</h2>
    <form className="panel fields" onSubmit={e=>{
      e.preventDefault();const form=e.currentTarget, values=Object.fromEntries(new FormData(form))
      void action.run(async()=>{await read('me/tickets',values);form.reset()},'Support ticket created.')
    }}>
      <div className="fields two"><label className="field">Venue<select name="branchId" required defaultValue=""><option value="" disabled>Choose a place</option>{venues.data?.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label className="field">Subject<input name="subject" required minLength={2} maxLength={100}/></label></div>
      <label className="field">What happened?<textarea name="body" required minLength={5} maxLength={1800}/></label>
      <div><button className="button" disabled={action.busy}>Open ticket</button></div><Status {...action}/>
    </form><QueryStatus pending={tickets.isPending} error={tickets.error?.message} empty={!tickets.data?.length?'You have no support tickets.':undefined}/>
    <div className="record-list">{tickets.data?.map(ticket=><TicketCard key={ticket.id} ticket={ticket}/>)}</div>
  </>
}
export function TicketCard({ticket,branch}:{ticket:Ticket;branch?:string}) {
  const action=useAction()
  return <article className="panel record-card"><div className="row-between"><span className="eyebrow">{ticket.reference}</span><span className="stat">{label(ticket.status)}</span></div>
    <h3>{ticket.subject}</h3><p className="muted small">{ticket.branch?.name??ticket.user?.name}</p><p>{ticket.body}</p>
    {ticket.messages.map(m=><p className="ticket-message" key={m.id}>{m.body}</p>)}
    {ticket.status!=='RESOLVED'&&<form className="fields" onSubmit={e=>{
      e.preventDefault();const form=e.currentTarget,text=new FormData(form).get('reply')
      void action.run(async()=>{await read(branch?'ops/'+branch+'/tickets/'+ticket.id:'me/tickets/'+ticket.id+'/messages',branch?{reply:text}:{body:text});form.reset()},'Reply sent.')
    }}><label className="field">Reply<textarea name="reply" required minLength={5} maxLength={1800}/></label><button className="button outline" disabled={action.busy}>Send reply</button></form>}
    {branch&&ticket.status!=='RESOLVED'&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>read('ops/'+branch+'/tickets/'+ticket.id,{resolve:true}),'Ticket resolved.')}>Resolve ticket</button>}
    <Status {...action}/>
  </article>
}
function DiningPanel({id}:{id:string}) {
  const data=useData<Dining>('me/dining/'+id,3500),action=useAction()
  if(!data.data)return <QueryStatus pending={data.isPending} error={data.error?.message}/>
  const guest=data.data
  return <section className="panel stack"><h2 className="section-heading">Table {guest.dining.table.label}</h2>
    <p className="muted">Ordering session for {guest.name}</p>
    <div className="form-actions">{[['WATER','Request water'],['ASSISTANCE','Call waiter'],['BILL','Request bill']].map(([kind,title])=><button className="button outline" key={kind} disabled={action.busy} onClick={()=>void action.run(()=>read('me/dining/'+id+'/requests',{kind}),'Request sent.')}>{title}</button>)}</div>
    <h3>Your table bills</h3>
    {guest.orders.length===0&&<p className="muted">Your table orders will appear here.</p>}
    {guest.orders.map(order=><div className="line-item" key={order.id}><span>{order.reference} · {money(order.total)}</span>
      {order.invoice?<a className="inline-link" href={'/backend/invoices/'+order.invoice.id+'/pdf'} download>Download bill PDF · {order.invoice.reference}</a>
        :<Link className="inline-link" href={'/account?order='+order.id}>View order</Link>}
    </div>)}
    {guest.requests.map(request=><div className="line-item" key={request.id}><span>{label(request.kind)}</span><span className="stat">{label(request.status)}</span></div>)}<Status {...action}/>
  </section>
}
export function TableAccess({code}:{code:string}) {
  const table=useData<{label:string;branch:{name:string;slug:string;guestAccess?:GuestWifi|null};open:boolean}>('tables/'+code,4500)
  const account=useAccount(),action=useAction(),router=useRouter(),[name,setName]=useState('')
  return <div className="dine-entry-page"><section className="shell simple"><p className="eyebrow">TABLE ORDERING</p><h1>{table.data?'Table '+table.data.label:'Join your table'}</h1>
    <QueryStatus pending={table.isPending} error={table.error?.message}/>
    {table.data&&<div className="panel dine-entry-card"><h2 className="section-heading">{table.data.branch.name}</h2>
      {table.data.open?<form className="fields" onSubmit={e=>{
        e.preventDefault();void action.run(async()=>{
          if(!account.data)await read('auth/guest',{name})
          const guest=await read<{id:string;slug:string}>('tables/'+code+'/join',{displayName:name.trim()||undefined})
          router.push('/restaurants/'+guest.slug+'?guest='+guest.id)
        })
      }}><label className="field">Display name<input value={name} onChange={e=>setName(e.target.value)} placeholder={account.data?.name} required={!account.data} minLength={2} maxLength={100}/></label>
        <button className="button" disabled={action.busy}>Join table and open menu</button></form>:<p className="muted">Ask a waiter to open a dining session.</p>}
      <Status {...action}/>
      <WifiInfo info={table.data.branch.guestAccess}/>
    </div>}
  </section></div>
}
export function GuestFolio({code}:{code:string}) {
  const booking=useData<Booking>('guest/'+code,4000)
  useLive(booking.data?.branchId,Boolean(booking.data))
  return <section className="shell simple"><p className="eyebrow">GUEST FOLIO</p><h1>{booking.data?.branch.name??'Your stay'}</h1><QueryStatus pending={booking.isPending} error={booking.error?.message}/>
    {booking.data&&!booking.error&&<div className="guest-folio-layout">
      <div className="panel stack"><p>{booking.data.reference} · Room {booking.data.room.number}</p><Balance item={booking.data}/></div>
      <GuestServicePanel code={code}/>
    </div>}
  </section>
}
