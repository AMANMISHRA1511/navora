'use client'
import Link from 'next/link'
import { useEffect,useState,type FormEvent } from 'react'
import QRCode from 'qrcode'
import { captainDocumentLabels,managedStaffRoles,requiredVenueDocuments,venueDocumentLabels } from '../../../packages/types/owner'
import { label,money,read,type Branch,type Order } from '../lib/api'
import { Status,useAction,useData } from './state'

const formValues=(event:FormEvent<HTMLFormElement>)=>Object.fromEntries(new FormData(event.currentTarget))
const indianTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})

type ManagedAccount={id:string;name:string;username:string;mustChangePassword:boolean;memberships?:{role:string}[]}
type StaffRecord={id:string;branchId:string;clockIn:string;clockOut:string|null;user?:{name:string;username:string|null}}

export function ManagedAccounts({branch}:{branch?:string}) {
  const endpoint=branch?'ops/'+branch+'/staff-accounts':'platform/owner-accounts'
  const data=useData<ManagedAccount[]>(endpoint),action=useAction()
  const [issued,setIssued]=useState<{username:string;password:string}|null>(null)
  function credentials(path:string,values:object,username?:string) {
    setIssued(null)
    void action.run(async()=>{
      const result=await read<{user?:ManagedAccount;temporaryPassword:string}>(path,values)
      setIssued({username:result.user?.username??username??'',password:result.temporaryPassword})
    })
  }
  return <section className="console-panel stack" id={branch?'managed-staff':'owner-accounts'}>
    <h2>{branch?'Staff IDs and passwords':'Venue owner IDs'}</h2>
    <form className="fields" onSubmit={e=>{e.preventDefault();credentials(endpoint,formValues(e))}}>
      <div className="fields two">
        <label className="field">Full name<input name="name" required minLength={2} maxLength={100}/></label>
        <label className="field">{branch?'Staff ID':'Owner ID'}<input name="username" required minLength={3} maxLength={48} autoComplete="off"/></label>
      </div>
      {branch&&<label className="field">Staff role<select name="role">{managedStaffRoles.map(role=><option value={role} key={role}>{label(role)}</option>)}</select></label>}
      <div><button className="button" disabled={action.busy}>{branch?'Create staff ID':'Create owner ID'}</button></div>
    </form>
    {issued&&<div className="panel stack" role="status">
      <b>Share this temporary password privately</b>
      <p>{issued.username} · <code>{issued.password}</code></p>
      <div className="form-actions"><button type="button" className="button outline compact" onClick={()=>void navigator.clipboard.writeText(issued.password)}>Copy password</button>
        <button type="button" className="button outline compact" onClick={()=>setIssued(null)}>Hide password</button></div>
      <p className="small muted">The account holder must choose a new password at first sign-in.</p>
    </div>}
    {data.data?.map(row=><div className="line-item divider" key={row.id}><span>{row.name} · {row.username}
      {row.memberships?.[0]&&' · '+label(row.memberships[0].role)}</span>
      <button className="button outline compact" type="button" disabled={action.busy}
        onClick={()=>{if(window.confirm('Reset this account and sign it out on all devices?'))credentials(endpoint+'/'+row.id+'/reset',{},row.username)}}>Reset password</button>
    </div>)}
    <Status error={action.error??data.error?.message}/>
  </section>
}

export function Attendance({branch,manage}:{branch:string;manage:boolean}) {
  const mine=useData<StaffRecord[]>('me/attendance',8000)
  const roster=useData<StaffRecord[]>(manage?'ops/'+branch+'/attendance':undefined,8000)
  const action=useAction()
  const open=mine.data?.find(row=>!row.clockOut)
  const rows=manage?roster.data:mine.data?.filter(row=>row.branchId===branch)
  return <section className="console-panel stack">
    <h2>Attendance</h2>
    <div className="row-between"><p>{open?(open.branchId===branch?'Clocked in':'Clocked in at another venue'):'Clocked out'}</p>
      <button className="button" disabled={action.busy||mine.isPending||!!open&&open.branchId!==branch}
        onClick={()=>void action.run(()=>read('me/attendance/'+branch,{clockedIn:!open}),open?'Clocked out.':'Clocked in.')}>{open?'Clock out':'Clock in'}</button>
    </div>
    <Status error={action.error??mine.error?.message??roster.error?.message} notice={action.notice}/>
    <div className="record-list">{rows?.map(row=><article className="panel record-card" key={row.id}>
      {row.user&&<h3>{row.user.name}{row.user.username?' · '+row.user.username:''}</h3>}
      <p>In · {indianTime.format(new Date(row.clockIn))} IST</p>
      <p>{row.clockOut?'Out · '+indianTime.format(new Date(row.clockOut))+' IST':'Active shift'}</p>
    </article>)}</div>
    {rows?.length===0&&<p className="muted">No attendance entries yet.</p>}
  </section>
}

export type GuestWifi={wifiName:string;wifiPassword:string;wifiSecurity:string;helpPhone:string}
type GuestAccess=GuestWifi&{code:string}
type PublicAccess=GuestWifi&{branch:{name:string;address:string;type:string;slug:string}}
const escapeWifi=(value:string)=>Array.from(value,char=>'\\;,:"'.includes(char)?'\\'+char:char).join('')
function wifiPayload(wifi:GuestWifi) {
  return 'WIFI:T:'+(wifi.wifiSecurity==='OPEN'?'nopass':'WPA')+';S:'+escapeWifi(wifi.wifiName)+';P:'+escapeWifi(wifi.wifiPassword)+';;'
}

export function QRDownload({value,title,file}:{value:string;title:string;file:string}) {
  const [qr,setQr]=useState('')
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    void QRCode.toDataURL(value,{width:360,margin:3}).then(data=>{if(active)setQr(data)},()=>{if(active)setError('The QR code could not be rendered.')})
    return ()=>{active=false}
  },[value])
  return qr?<figure className="stack venue-qr-figure"><img src={qr} width={180} height={180} alt={title}/>
    <a className="button outline compact" href={qr} download={file}>{title}</a></figure>:<Status error={error}/>
}
export function GuestAccessDesk({branch}:{branch:Branch}) {
  const endpoint='ops/'+branch.id+'/guest-access'
  const data=useData<GuestAccess|null>(endpoint)
  const action=useAction()
  const row=data.data
  const [origin,setOrigin]=useState('')
  useEffect(()=>{setOrigin(window.location.origin)},[])
  return <section className="console-panel stack">
    <h2>Free venue QR and guest Wi-Fi</h2>
    <p className="small muted">The guest QR is free to save and print. Add a dedicated guest network if you want its credentials visible to people who scan the code.</p>
    {data.isPending?<p>Loading QR settings…</p>:!data.error&&<form className="fields" key={row?.code??'new'} onSubmit={e=>{
      e.preventDefault()
      const values=formValues(e)
      void action.run(()=>read(endpoint,values),'Guest QR saved.')
    }}>
      <div className="fields two">
        <label className="field">Guest Wi-Fi network<input name="wifiName" defaultValue={row?.wifiName} maxLength={32}/></label>
        <label className="field">Network type<select name="wifiSecurity" defaultValue={row?.wifiSecurity??'WPA'}><option value="WPA">WPA or WPA2</option><option value="OPEN">Open network</option></select></label>
        <label className="field">Guest Wi-Fi password<input name="wifiPassword" type="password" autoComplete="new-password" maxLength={63} defaultValue={row?.wifiPassword}/></label>
        <label className="field">Guest assistance number<input name="helpPhone" type="tel" maxLength={24} defaultValue={row?.helpPhone}/></label>
      </div>
      <div><button className="button" disabled={action.busy}>{row?'Save guest settings':'Create free venue QR'}</button></div>
    </form>}
    <Status error={data.error?.message??action.error} notice={action.notice}/>
    {origin&&row&&<div className="fields two">
      <div className="stack"><QRDownload value={origin+'/venue-access/'+row.code} title="Download venue QR PNG" file={branch.slug+'-venue-qr.png'}/>
        {branch.published?<Link className="inline-link" href={'/venue-access/'+row.code}>Open guest page</Link>:<p className="muted small">The guest page opens once the venue is published.</p>}
      </div>
      {row.wifiName&&<QRDownload value={wifiPayload(row)} title="Download Wi-Fi QR PNG" file={branch.slug+'-wifi-qr.png'}/>}
    </div>}
  </section>
}
export function WifiInfo({info}:{info?:GuestWifi|null}) {
  const [revealed,setRevealed]=useState(false)
  if(!info||!info.wifiName&&!info.helpPhone)return null
  return <section className="panel stack">
    {info.wifiName&&<><h2 className="section-heading">Guest Wi-Fi</h2><p>Network · <b>{info.wifiName}</b></p>
      {info.wifiSecurity==='OPEN'?<p>Open network</p>:<div className="form-actions">
        <button className="button outline compact" type="button" onClick={()=>setRevealed(!revealed)}>{revealed?'Hide Wi-Fi password':'Show Wi-Fi password'}</button>
        {revealed&&<code>{info.wifiPassword}</code>}
      </div>}
    </>}
    {info.helpPhone&&<p>Venue assistance · <a className="inline-link" href={'tel:'+info.helpPhone.replace(/[^+0-9]/g,'')}>{info.helpPhone}</a></p>}
  </section>
}
export function PublicGuestAccess({code}:{code:string}) {
  const result=useData<PublicAccess>('venue-access/'+code)
  const venue=result.data?.branch
  return <section className="shell page stack-loose">
    <h1>{venue?.name??'Venue guest services'}</h1>
    {result.isPending&&<p>Loading guest services…</p>}
    <Status error={result.error?.message}/>
    {venue&&<><p>{venue.address}</p><WifiInfo info={result.data}/>
      <div className="form-actions"><Link className="button" href={'/'+(venue.type==='HOTEL'?'hotels':'restaurants')+'/'+venue.slug}>View venue</Link>
        <Link className="button outline" href="/account">My bills and bookings</Link>
        {venue.type==='RESTAURANT'&&<Link className="button outline" href="/dine">Open table ordering</Link>}
      </div></>}
  </section>
}

export type RegistrationProfile={legalName:string;phone:string;email:string;website?:string;amenities:string[];roomCount?:number;checkIn?:string;checkOut?:string;status:string;reviewNote?:string}
type VerificationDocument={id:string;kind:string;filename:string}
type Application={profile:RegistrationProfile|null;documents:VerificationDocument[]}
export function profileFrom(values:Record<string,FormDataEntryValue>,hotel:boolean) {
  return {legalName:values.legalName,phone:values.phone,email:values.contactEmail,website:values.website||undefined,
    amenities:String(values.amenities??'').split(',').map(text=>text.trim()).filter(Boolean),
    ...(hotel?{roomCount:Number(values.roomCount),checkIn:values.checkIn,checkOut:values.checkOut}:{})}
}
export function RegistrationFields({hotel,profile}:{hotel:boolean;profile?:RegistrationProfile|null}) {
  return <>
    <div className="fields two">
      <label className="field">Registered business name<input name="legalName" required minLength={2} maxLength={100} defaultValue={profile?.legalName}/></label>
      <label className="field">Contact phone<input name="phone" type="tel" required maxLength={24} defaultValue={profile?.phone}/></label>
      <label className="field">Contact email<input name="contactEmail" type="email" required defaultValue={profile?.email}/></label>
      <label className="field">Website (optional)<input name="website" type="url" defaultValue={profile?.website}/></label>
      {hotel&&<>
        <label className="field">Number of rooms<input name="roomCount" type="number" min={1} max={20000} required defaultValue={profile?.roomCount}/></label>
        <label className="field">Check-in (IST)<input name="checkIn" type="time" required defaultValue={profile?.checkIn??'14:00'}/></label>
        <label className="field">Check-out (IST)<input name="checkOut" type="time" required defaultValue={profile?.checkOut??'11:00'}/></label>
      </>}
    </div>
    <label className="field">Amenities (comma separated)<input name="amenities" maxLength={600} defaultValue={profile?.amenities.join(', ')}/></label>
  </>
}

function documentBase64(file:File) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(new Error('The document could not be read.'))
    reader.onload=()=>resolve(String(reader.result).split(',')[1]??'')
    reader.readAsDataURL(file)
  })
}
function Documents({branch,files,editable,captainId}:{branch:string;files:VerificationDocument[];editable:boolean;captainId?:string}) {
  const labels:Record<string,string>=captainId?captainDocumentLabels:venueDocumentLabels
  const action=useAction()
  return <section className="stack">
    <h3>Verification documents</h3>
    {files.map(file=><div className="line-item" key={file.id}><span>{labels[file.kind]}</span>
      <a className="inline-link" href={'/backend/ops/'+branch+'/verification-files/'+file.id} download>{file.filename}</a></div>)}
    {editable&&<form className="fields" onSubmit={e=>{
      e.preventDefault()
      const form=e.currentTarget
      const values=formValues(e), file=values.document
      void action.run(async()=>{
        if(!(file instanceof File)||file.size===0||file.size>512*1024) throw new Error('Choose a PDF, PNG or JPEG up to 512 KB.')
        await read('ops/'+branch+'/verification-files',{captainId,kind:values.kind,filename:file.name,base64:await documentBase64(file)})
        form.reset()
      },'Document saved.')
    }}>
      <div className="fields two">
        <label className="field">Document type<select name="kind">{Object.entries(labels).map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>
        <label className="field">Document (up to 512 KB)<input name="document" type="file" required accept="application/pdf,image/png,image/jpeg"/></label>
      </div><div><button className="button outline compact" disabled={action.busy}>Upload document</button></div>
    </form>}
    <Status {...action}/>
  </section>
}

export function ApplicationDesk({branch}:{branch:Branch}) {
  const endpoint='ops/'+branch.id+'/application'
  const data=useData<Application>(endpoint)
  const action=useAction()
  const profile=data.data?.profile
  const editable=!profile||['DRAFT','CHANGES_REQUESTED'].includes(profile.status)
  const ready=requiredVenueDocuments.every(kind=>data.data?.documents.some(file=>file.kind===kind))
  return <section className="console-panel stack">
    <div className="row-between"><h2>Listing verification</h2>{profile&&<span className="stat">{label(profile.status)}</span>}</div>
    {profile?.reviewNote&&<p>{profile.reviewNote}</p>}
    {data.isPending?<p>Loading verification…</p>:!data.error&&editable&&<form className="fields" onSubmit={e=>{
      e.preventDefault()
      void action.run(()=>read(endpoint,profileFrom(formValues(e),branch.type==='HOTEL')),'Registration details saved.')
    }}>
      <RegistrationFields hotel={branch.type==='HOTEL'} profile={profile}/>
      <div><button className="button" disabled={action.busy}>Save registration details</button></div>
    </form>}
    {profile&&data.data&&<>
      <Documents branch={branch.id} files={data.data.documents} editable={editable}/>
      {editable&&<><p className="small muted">Business registration and an operating license are required before submission.</p>
        <div><button type="button" className="button" disabled={!ready||action.busy} onClick={()=>void action.run(()=>read(endpoint+'/submit',{}),'Application submitted.')}>Submit for review</button></div></>}
    </>}
    <Status error={data.error?.message??action.error} notice={action.notice}/>
  </section>
}

type Pending=RegistrationProfile&{branchId:string;branch:{name:string;type:string;city:string}}
export function AdminApplications({branches}:{branches:{id:string;name:string;commissionBps?:number}[]}) {
  const query=useData<Pending[]>('platform/venue-applications',8000)
  return <><section className="console-panel stack" id="venue-applications"><h2>Venue applications</h2>
    <Status error={query.error?.message}/>{query.data?.length===0&&<p className="muted">No applications waiting for review.</p>}
    {query.data?.map(row=><ApplicationReview key={row.branchId} row={row}/>)}
  </section><CommissionForm branches={branches}/></>
}
function ApplicationReview({row}:{row:Pending}) {
  const data=useData<Application>('ops/'+row.branchId+'/application')
  const action=useAction()
  return <article className="panel stack">
    <h3>{row.branch.name} · {row.branch.city}</h3>
    <p>{row.legalName} · {row.email} · {row.phone}</p>
    {row.roomCount&&<p>{row.roomCount} rooms · Check-in {row.checkIn} · Check-out {row.checkOut} IST</p>}
    {!!row.amenities.length&&<p>{row.amenities.join(' · ')}</p>}
    {data.data&&<Documents branch={row.branchId} files={data.data.documents} editable={false}/>}
    <form className="fields" onSubmit={e=>{
      e.preventDefault()
      const values=formValues(e), formEvent=e.nativeEvent as SubmitEvent
      const status=(formEvent.submitter as HTMLButtonElement|null)?.value
      void action.run(()=>read('platform/venue-applications/'+row.branchId,{status,note:values.note}))
    }}>
      <label className="field">Review note<textarea name="note" maxLength={600}/></label>
      <div className="form-actions"><button className="button" value="APPROVED" disabled={action.busy||!data.data}>Approve and publish</button>
        <button className="button outline" value="CHANGES_REQUESTED" disabled={action.busy}>Request changes</button></div>
    </form><Status error={data.error?.message??action.error}/>
  </article>
}
function CommissionForm({branches}:{branches:{id:string;name:string;commissionBps?:number}[]}) {
  const [branchId,setBranch]=useState(branches[0]?.id??'')
  const action=useAction()
  const current=branches.find(row=>row.id===branchId)
  return <section className="console-panel stack"><h2>Order commission</h2>
    <p className="small muted">The rate is recorded on new orders and applied to the order subtotal before GST.</p>
    <form className="fields" onSubmit={e=>{
      e.preventDefault()
      const values=formValues(e)
      void action.run(()=>read('platform/commission/'+branchId,{commissionBps:Math.round(Number(values.rate)*100)}),'Commission saved.')
    }}>
      <div className="fields two"><label className="field">Venue<select value={branchId} onChange={e=>setBranch(e.target.value)} required>
        {branches.map(branch=><option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label className="field">Commission (%)<input key={branchId} name="rate" type="number" min={0} max={100} step=".01" required defaultValue={(current?.commissionBps??0)/100}/></label></div>
      <div><button className="button" disabled={action.busy||!branchId}>Save commission</button></div>
    </form><Status {...action}/>
  </section>
}

type Captain={id:string;status:string;vehicle:string;phone:string;user:ManagedAccount;documents:VerificationDocument[]}
type DeliveryOrder=Pick<Order,'id'|'reference'|'status'|'total'|'address'>&{delivery?:{status:string;captainId:string;fee:number}}
type Dispatch={captains:Captain[];accounts:ManagedAccount[];orders:DeliveryOrder[]}
export function DeliveryDesk({branch}:{branch:Branch}) {
  const endpoint='ops/'+branch.id+'/delivery'
  const data=useData<Dispatch>(endpoint,5000),action=useAction()
  const unregistered=data.data?.accounts.filter(user=>!data.data?.captains.some(captain=>captain.user.id===user.id))
  return <section className="console-panel stack">
    <h2>Delivery dispatch</h2>
    {branch.isOwner&&<form className="fields" onSubmit={e=>{e.preventDefault();void action.run(()=>read(endpoint+'/captains',formValues(e)),'Captain profile saved.')}}>
      <p>Create a Delivery Captain ID under <Link className="inline-link" href={'/dashboard/'+branch.id+'/staff'}>Staff</Link> to add a captain.</p>
      <div className="fields two"><label className="field">Captain ID<select name="userId" required defaultValue=""><option value="" disabled>Select a staff ID</option>
        {unregistered?.map(account=><option key={account.id} value={account.id}>{account.name} · {account.username}</option>)}</select></label>
        <label className="field">Vehicle registration<input name="vehicle" required minLength={3} maxLength={70}/></label>
        <label className="field">Captain phone<input name="phone" type="tel" required maxLength={24}/></label></div>
      <div><button className="button" disabled={action.busy||!unregistered?.length}>Add delivery captain</button></div>
    </form>}
    <Status error={action.error??data.error?.message} notice={action.notice}/>
    {data.data?.captains.map(captain=><CaptainCard key={captain.id} captain={captain} branch={branch}/>)}
    <h3>Delivery orders</h3>
    {data.data?.orders.map(order=><DispatchCard key={order.id} branch={branch.id} order={order} captains={data.data.captains.filter(captain=>captain.status==='VERIFIED')}/>)}
  </section>
}
function CaptainCard({captain,branch}:{captain:Captain;branch:Branch}) {
  const action=useAction()
  return <article className="panel stack">
    <div className="row-between"><h3>{captain.user.name}</h3><span className="stat">{label(captain.status)}</span></div>
    <p>{captain.vehicle} · {captain.phone}</p>
    <Documents branch={branch.id} files={captain.documents} editable={captain.status==='PENDING'} captainId={captain.id}/>
    {branch.isOwner&&captain.status==='PENDING'&&<div><button className="button" type="button" disabled={action.busy||captain.documents.length<2}
      onClick={()=>void action.run(()=>read('ops/'+branch.id+'/delivery/captains/'+captain.id+'/verify',{}),'Captain verified.')}>Verify captain</button></div>}
    <Status {...action}/>
  </article>
}
function DispatchCard({branch,order,captains}:{branch:string;order:DeliveryOrder;captains:Captain[]}) {
  const action=useAction()
  return <article className="panel stack">
    <div className="row-between"><h3>{order.reference}</h3><span className="stat">{label(order.delivery?.status??order.status)}</span></div>
    <p>{order.address} · {money(order.total)}</p>
    {order.delivery&&<p>Captain compensation · {money(order.delivery.fee)}</p>}
    {order.status==='READY'&&captains.length>0&&<form className="fields" onSubmit={e=>{
      e.preventDefault()
      const values=formValues(e)
      void action.run(()=>read('ops/'+branch+'/delivery/'+order.id+'/assign',{captainId:values.captainId,fee:Math.round(Number(values.fee)*100)}),'Order assigned.')
    }}>
      <div className="fields two"><label className="field">Verified captain<select name="captainId" required defaultValue={order.delivery?.captainId??captains[0].id}>
        {captains.map(captain=><option key={captain.id} value={captain.id}>{captain.user.name}</option>)}</select></label>
        <label className="field">Captain compensation (₹)<input type="number" name="fee" min={0} max={100000} step=".01" required defaultValue={(order.delivery?.fee??0)/100}/></label></div>
      <div><button className="button" disabled={action.busy}>Assign delivery</button></div>
    </form>}
    {order.delivery&&['ASSIGNED','PICKED_UP'].includes(order.delivery.status)&&<div><button className="button outline compact" type="button" disabled={action.busy}
      onClick={()=>void action.run(()=>read('me/deliveries/'+order.id+'/status',{status:order.delivery?.status==='ASSIGNED'?'PICKED_UP':'DELIVERED'}))}>
      {order.delivery.status==='ASSIGNED'?'Mark picked up':'Mark delivered'}</button></div>}
    <Status {...action}/>
  </article>
}

type RevenueRow={id:string;reference:string;total:number;platformFee:number;captainFee:number;order:{reference:string}|null}
export function OrderRevenue({branch}:{branch:string}) {
  const result=useData<RevenueRow[]>('ops/'+branch+'/order-revenue',8000)
  return <section className="console-panel stack scroll-table">
    <h2>Per-order revenue</h2><p className="small muted">Figures use completed invoices and delivery compensation. Refunds are reported separately in Finance.</p>
    <Status error={result.error?.message}/>
    <table className="data-table"><thead><tr><th>Order</th><th>Invoice</th><th>Gross</th><th>Commission</th><th>Captain</th></tr></thead>
      <tbody>{result.data?.map(row=><tr key={row.id}><td>{row.order?.reference}</td><td><a className="inline-link" href={'/backend/invoices/'+row.id+'/pdf'} download>{row.reference}</a></td>
        <td>{money(row.total)}</td><td>{money(row.platformFee)}</td><td>{money(row.captainFee)}</td></tr>)}</tbody>
    </table>
  </section>
}
