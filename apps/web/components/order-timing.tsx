'use client'
import { CalendarClock, Clock } from 'lucide-react'
import { useState } from 'react'
import { read } from '../lib/api'
import { Status,useAction,useData } from './state'

const week=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
export type ServiceWindow={day:number;opens:string;closes:string}
export type RestaurantTiming={open:boolean;weekly:ServiceWindow[]|null;waitMinutes:number;queued:number;fifo:boolean}
export type OrderTiming={status:string;prepMinutes:number;estimateMinutes:number|null;ahead:number;readyEstimate?:string;dishes:{id:string;name:string;quantity:number;prepMinutes:number;estimateMinutes:number|null}[]}
const displayTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'})

export function RestaurantTimingPanel({timing}:{timing?:RestaurantTiming}) {
  if(!timing)return null
  return <section className="panel stack restaurant-timing" aria-label="Restaurant hours and order estimates">
    <div className="row-between"><b><Clock size={16}/> Kitchen timing</b><span className="stat">{timing.open?'Open for orders':'Closed for orders'}</span></div>
    {timing.open&&<p className="small">Current queue · {timing.queued} {timing.queued===1?'order':'orders'}{timing.waitMinutes>0?' · About '+timing.waitMinutes+' min ahead of a new order':''}</p>}
    {timing.weekly&&<details><summary>Restaurant hours (IST)</summary>
      <dl>{week.map((day,index)=>{
        const window=timing.weekly?.find(row=>row.day===index)
        return <div className="line-item" key={day}><dt>{day}</dt><dd>{window?window.opens+'–'+window.closes+(window.opens>window.closes?' next day':''):'Closed'}</dd></div>
      })}</dl>
    </details>}
  </section>
}
export function OrderProgress({id,branchId}:{id:string;branchId?:string}) {
  const timing=useData<OrderTiming>('orders/'+id+'/timing'+(branchId?'?branchId='+branchId:''),8000)
  if(timing.data?.estimateMinutes==null)return null
  return <div className="panel stack" aria-live="polite">
    <b>Estimated ready in {timing.data.estimateMinutes} min</b>
    <small>{timing.data.readyEstimate&&displayTime.format(new Date(timing.data.readyEstimate))+' IST · '}
      {timing.data.ahead} {timing.data.ahead===1?'order':'orders'} ahead · {timing.data.prepMinutes} min estimated preparation</small>
    <details><summary>Dish estimates</summary>
      <ul className="plain-list">{timing.data.dishes.map(dish=><li className="line-item" key={dish.id}>
        <span>{dish.quantity} × {dish.name}</span><span>{dish.estimateMinutes==null?'—':'~'+dish.estimateMinutes+' min'}</span>
      </li>)}</ul>
    </details>
  </div>
}
export function HoursDesk({branch}:{branch:string}) {
  const endpoint='ops/'+branch+'/service-hours'
  const data=useData<{weekly:ServiceWindow[]|null;enforceFifo:boolean}|null>(endpoint)
  return <section className="console-panel stack">
    <h2><CalendarClock size={20}/> Restaurant hours</h2>
    <Status error={data.error?.message}/>
    {data.isPending?<p>Loading hours…</p>:!data.error&&<HoursForm endpoint={endpoint} initial={data.data}/>}
  </section>
}
function HoursForm({endpoint,initial}:{endpoint:string;initial?:{weekly:ServiceWindow[]|null;enforceFifo:boolean}|null}) {
  const [weekly,setWeekly]=useState(week.map((_,day)=>{
    const row=initial?.weekly?.find(window=>window.day===day)
    return {day,active:initial?.weekly?!!row:true,opens:row?.opens??'11:00',closes:row?.closes??'23:00'}
  }))
  const action=useAction()
  return <form className="fields" onSubmit={event=>{
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    void action.run(()=>read(endpoint,{weekly:weekly.filter(row=>row.active).map(({day,opens,closes})=>({day,opens,closes})),
      enforceFifo:form.has('fifo')}),'Hours and queue rules saved.')
  }}>
    <p className="muted small">Set service windows in Indian Standard Time. A closing time earlier than opening continues past midnight.</p>
    {weekly.map((window,index)=><div className="fields hours-row" key={window.day}>
      <label className="check"><input type="checkbox" checked={window.active} onChange={e=>setWeekly(weekly.map(item=>item.day===index?{...item,active:e.target.checked}:item))}/> {week[index]}</label>
      <label className="field">Opens<input aria-label={week[index]+' opens'} type="time" required disabled={!window.active} value={window.opens}
        onChange={e=>setWeekly(weekly.map(item=>item.day===index?{...item,opens:e.target.value}:item))}/></label>
      <label className="field">Closes<input aria-label={week[index]+' closes'} type="time" required disabled={!window.active} value={window.closes}
        onChange={e=>setWeekly(weekly.map(item=>item.day===index?{...item,closes:e.target.value}:item))}/></label>
    </div>)}
    <label className="check"><input name="fifo" type="checkbox" defaultChecked={initial?.enforceFifo??true}/> Start orders oldest first (FIFO)</label>
    <div><button className="button" disabled={action.busy}>Save restaurant hours</button></div><Status {...action}/>
  </form>
}
