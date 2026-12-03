'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Download, CalendarDays, Receipt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { label,money,read,today,type Booking,type DiningReservation,type Order } from '../lib/api'
import { OrderProgress } from './order-timing'
import { Status,useAccount,useAction,useData } from './state'
import { Balance,openOnline } from './venue'

export function StoreWorker({base}:{base:string}) {
  useEffect(()=>{
    if('serviceWorker' in navigator&&window.isSecureContext) {
      void navigator.serviceWorker.register(base+'/app-worker',{scope:base||'/'}).catch(()=>{})
    }
  },[base])
  return null
}

type InstallPrompt=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>}
export function StoreInstall({base,name,hotel,play,indus}:{base:string;name:string;hotel:boolean;play:string|null;indus:string|null}) {
  const [prompt,setPrompt]=useState<InstallPrompt|null>(null)
  const [installed,setInstalled]=useState(false)
  const action=useAction()
  useEffect(()=>{
    const ready=(event:Event)=>{event.preventDefault();setPrompt(event as InstallPrompt)}
    const isInstalled=()=>{setInstalled(true);setPrompt(null)}
    if(window.matchMedia('(display-mode: standalone)').matches) isInstalled()
    window.addEventListener('beforeinstallprompt',ready)
    window.addEventListener('appinstalled',isInstalled)
    return ()=>{window.removeEventListener('beforeinstallprompt',ready);window.removeEventListener('appinstalled',isInstalled)}
  },[])
  return <section className="shell page store-install">
    <div className="panel stack">
      <img className="store-app-icon" src={base+'/app-icon/192'} alt="" width={78} height={78}/>
      <div><h1>Get the {name} app</h1><p>{hotel?'Book rooms and view your stays.':'Order food and follow your order.'}</p></div>
      <div className="form-actions">
        {prompt&&<button className="button" type="button" disabled={action.busy} onClick={()=>void action.run(async()=>{
          await prompt.prompt()
          if((await prompt.userChoice).outcome==='accepted') setInstalled(true)
          setPrompt(null)
        })}><Download size={18}/> Install web app</button>}
        {play&&<a className="button outline" href={play} target="_blank" rel="noreferrer">Google Play</a>}
        {indus&&<a className="button outline" href={indus} target="_blank" rel="noreferrer">Indus Appstore</a>}
      </div>
      {installed?<p className="stat">Web app installed</p>:!prompt&&<p>To install the web app, open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>. On iPhone, open Safari’s Share menu and choose <strong>Add to Home Screen</strong>.</p>}
      <Link href={base||'/'} className="inline-link">Continue to the venue website</Link>
      <Status {...action}/>
    </div>
  </section>
}

export function StoreRecords({base,branch,hotel,focus}:{base:string;branch:string;hotel:boolean;focus?:string}) {
  const account=useAccount()
  const action=useAction()
  const router=useRouter()
  const path=hotel?'bookings':'orders'
  const query='?branchId='+branch
  const rows=useData<(Order|Booking)[]>(account.data&&!focus?path+query:undefined,5000)
  const one=useData<Order|Booking>(account.data&&focus?path+'/'+focus+query:undefined,5000)
  const reservations=useData<DiningReservation[]>(account.data&&!hotel&&!focus?'me/reservations'+query:undefined,8000)
  const active=focus?one:rows
  const items=focus?(one.data?[one.data]:[]):rows.data??[]
  return <section className="shell page stack">
    <div className="row-between"><h1>{focus?(hotel?'Booking details':'Order details'):(hotel?'My stays':'My orders')}</h1>
      {account.data&&<div className="form-actions">{focus&&<Link className="button outline" href={base+'/account'}>View all</Link>}
        <button type="button" className="button outline" disabled={action.busy} onClick={()=>void action.run(async()=>{
          await read('auth/logout',{});router.replace(base||'/')
        })}>Sign out</button></div>}
    </div>
    {account.isPending?<p>Loading account…</p>:!account.data?
      <><Status error={account.error?.message}/><div><Link className="button" href={base+'/sign-in'}>Sign in</Link></div></>:
      <>
        {active.isPending?<p>Loading {hotel?'stays':'orders'}…</p>:<Status error={active.error?.message}/>}
        {!active.isPending&&!active.error&&!items.length&&<p className="empty">You have no {hotel?'stays':'orders'} here yet.</p>}
        <div className="record-list">{items.map(item=><article key={item.id} className="panel record-card">
          <div className="row-between"><span className="eyebrow">{item.reference}</span><span className="stat">{label(item.status)}</span></div>
          {'items' in item?<>
            <div className="list">{item.items.map(line=><div className="line-item" key={line.id}><span>{line.quantity} × {line.name}</span><b>{money(line.total)}</b></div>)}</div>
            {focus&&['PLACED','ACCEPTED','PREPARING'].includes(item.status)&&<OrderProgress id={item.id} branchId={branch}/>}
          </>:<><h3>{item.room.type.name}</h3><p>{item.arrival.slice(0,10)} to {item.departure.slice(0,10)} · {item.guests} guests</p></>}
          <Balance item={item} branchId={branch}/>
          {!focus&&<Link className="inline-link" href={base+'/account?'+(hotel?'booking':'order')+'='+item.id}>View details</Link>}
          {focus&&item.status==='HELD'&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>openOnline(hotel?'booking':'order',item.id))}>Continue payment</button>}
        </article>)}</div>
        {!!reservations.data?.length&&<section className="stack"><h2>My table bookings</h2>
          {reservations.data.map(row=><article className="panel record-card" key={row.id}>
            <div className="row-between"><b>{row.reference}</b><span className="stat">{label(row.status)}</span></div>
            <p>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(row.startsAt))} IST · {row.partySize} guests</p>
            {row.status==='CONFIRMED'&&Date.parse(row.startsAt)>Date.now()+7200000&&<button type="button" className="button outline compact" disabled={action.busy} onClick={()=>
              void action.run(()=>read('me/reservations/'+row.id+'/cancel'+query,{}),'Table booking cancelled.')}>Cancel table booking</button>}
          </article>)}
        </section>}
        <Status {...action}/>
      </>}
  </section>
}

export function StoreReservation({base,branch}:{base:string;branch:string}) {
  const account=useAccount()
  const [date,setDate]=useState(today())
  const [party,setParty]=useState(2)
  const [slot,setSlot]=useState('')
  const action=useAction()
  const router=useRouter()
  const attempt=useRef<{body:string;key:string}|null>(null)
  const slots=useData<string[]>(date&&party>=1&&party<=40?'reservations/'+branch+'/slots?date='+date+'&partySize='+party:undefined,7000)
  return <section className="shell page stack">
    <h1><CalendarDays size={26}/> Book a table</h1>
    {account.isPending?<p>Checking your account…</p>:!account.data?.email?<div className="panel stack storefront-reservation">
      <p>Sign in with an email account to reserve a table and manage your booking.</p>
      <div><Link className="button" href={base+'/sign-in?next=reserve'}>Sign in to book</Link></div>
    </div>:<form className="panel fields storefront-reservation" onSubmit={event=>{
      event.preventDefault()
      const body={branchId:branch,date,partySize:party,time:slot},json=JSON.stringify(body)
      if(attempt.current?.body!==json) attempt.current={body:json,key:crypto.randomUUID()}
      const key=attempt.current.key
      void action.run(async()=>{
        await read('reservations',body,key)
        router.push(base+'/account')
      })
    }}>
      <div className="fields two">
        <label className="field">Date <input type="date" required min={today()} max={today(30)} value={date} onChange={event=>{setDate(event.target.value);setSlot('')}}/></label>
        <label className="field">Guests <input type="number" min={1} max={40} required value={party||''} onChange={event=>{setParty(Number(event.target.value));setSlot('')}}/></label>
      </div>
      <label className="field">Time (IST)<select required value={slot} onChange={event=>setSlot(event.target.value)}>
        <option value="">{slots.isFetching?'Checking available times…':'Select a time'}</option>
        {slots.data?.map(time=><option key={time}>{time}</option>)}
      </select></label>
      {!slots.isPending&&!slots.error&&slots.data?.length===0&&<p>No available tables for these details.</p>}
      <div><button className="button" disabled={action.busy||!slots.data?.includes(slot)}><Receipt size={18}/> Confirm table booking</button></div>
      <Status error={slots.error?.message??action.error} notice={action.notice}/>
    </form>}
  </section>
}
