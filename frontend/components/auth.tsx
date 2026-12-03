'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { read } from '../lib/api'
import { RegistrationFields,profileFrom } from './owner-tools'
import { Status,useAccount,useAction } from './state'

export function SignIn({next,demo,customerOnly=false}:{next:string;demo:boolean;customerOnly?:boolean}) {
  const [register,setRegister]=useState(false),router=useRouter(),action=useAction()
  const [byId,setById]=useState(false)
  const {register:registerField,handleSubmit,formState:{errors}}=useForm<{name:string;email:string;username:string;password:string}>({shouldUnregister:true})
  const finish=(needsPassword=false)=>{router.replace(needsPassword?'/change-password?next='+encodeURIComponent(next):next);router.refresh()}
  return <div className="auth-wrap"><section className="auth-card">
    <h1>{register?'Create an account':'Welcome back'}</h1><p>{register?'Keep track of orders, stays, and saved places.':'Sign in to your account.'}</p>
    <div className="pill-group"><button className={register?'':'current'} onClick={()=>setRegister(false)}>Sign in</button><button className={register?'current':''} onClick={()=>setRegister(true)}>Register</button></div>
    <form className="fields" onSubmit={handleSubmit(v=>action.run(async()=>{const result=await read<{mustChangePassword?:boolean}>(register?'auth/register':'auth/login',v);finish(result.mustChangePassword)}))}>
      {register&&<label className="field">Full name<input autoComplete="name" required minLength={2} maxLength={100} {...registerField('name',{required:true,minLength:2})}/></label>}
      {register||!byId?<label className="field">Email<input type="email" autoComplete="email" required maxLength={254} {...registerField('email',{required:true})}/></label>:
        <label className="field">Staff or owner ID<input autoComplete="username" required maxLength={48} {...registerField('username',{required:true})}/></label>}
      <label className="field">Password<input type="password" autoComplete={register?'new-password':'current-password'} required minLength={12} maxLength={128} {...registerField('password',{required:true,minLength:12})}/></label>
      {errors.password&&<p className="form-error">Use at least 12 characters.</p>}
      <button className="button" disabled={action.busy}>{register?'Create account':'Sign in'}</button>
    </form>
    {!register&&!customerOnly&&<button type="button" className="text-button" onClick={()=>setById(!byId)}>{byId?'Sign in with email':'Sign in with staff or owner ID'}</button>}
    {demo&&<details className="demo"><summary>Development accounts</summary><div>{['Guest','Manager','Waiter','Chef','Reception','Admin','Developer'].map(role=><button type="button" className="button outline compact" key={role} disabled={action.busy}
      onClick={()=>void action.run(async()=>{await read('auth/login',{email:role.toLowerCase()+'@aurevia.example',password:'AureviaLocal!2026'});finish()})}>{role}</button>)}</div></details>}
    <Status {...action}/>
  </section></div>
}
export function Onboarding({fixedType}:{fixedType?:'HOTEL'|'RESTAURANT'}) {
  const user=useAccount(),action=useAction(),router=useRouter()
  const [type,setType]=useState(fixedType??'RESTAURANT')
  const destination='/onboarding'+(fixedType?'/'+fixedType.toLowerCase():'')
  return <section className="shell page"><div className="dashboard-title"><p className="eyebrow">FOR HOSPITALITY BUSINESSES</p>
    <h1>{fixedType==='HOTEL'?'Register your hotel':fixedType==='RESTAURANT'?'Register your restaurant':'List your venue'}</h1>
    <p className="muted">Enter your listing details, then upload your documents and submit for review.</p>
    {!fixedType&&<nav className="form-actions"><Link className="button outline compact" href="/onboarding/hotel">Hotel registration</Link><Link className="button outline compact" href="/onboarding/restaurant">Restaurant registration</Link></nav>}</div>
    {user.isPending?<p>Checking your account…</p>:!user.data?.canRegisterVenues?<Link href={'/sign-in?next='+encodeURIComponent(destination)} className="button">Sign in or register</Link>:
      user.data.mustChangePassword?<Link className="button" href={'/change-password?next='+encodeURIComponent(destination)}>Change password</Link>:<form className="panel fields" style={{maxWidth:720}} onSubmit={event=>{
      event.preventDefault()
      const values=Object.fromEntries(new FormData(event.currentTarget))
      const input={name:values.name,type,city:values.city,locality:values.locality,address:values.address,category:values.category,
        createWebsite:values.createWebsite==='on',description:values.description,application:profileFrom(values,type==='HOTEL')}
      void action.run(async()=>{const result=await read<{branch:{id:string}}>('businesses',input);router.push('/dashboard/'+result.branch.id+(input.createWebsite?'/website':'/application'))})
    }}>
      <div className="fields two"><label className="field">Venue name<input name="name" required minLength={2} maxLength={100}/></label>
        {!fixedType&&<label className="field">Venue type<select value={type} onChange={event=>setType(event.target.value as typeof type)}><option value="RESTAURANT">Restaurant</option><option value="HOTEL">Hotel</option></select></label>}</div>
      <div className="fields two"><label className="field">City<input name="city" required minLength={2}/></label><label className="field">Locality<input name="locality" required minLength={2}/></label></div>
      <div className="fields two"><label className="field">Address<input name="address" required minLength={2} maxLength={100}/></label><label className="field">Cuisine or property style<input name="category" required minLength={2}/></label></div>
      <label className="field">Description<textarea name="description" required minLength={15} maxLength={600}/></label>
      <RegistrationFields hotel={type==='HOTEL'}/>
      <label className="check"><input type="checkbox" name="createWebsite" defaultChecked/> Create my venue website now</label>
      <button className="button" disabled={action.busy}>Create listing</button><Status {...action}/>
    </form>}
  </section>
}

export function ChangePassword({next}:{next:string}) {
  const user=useAccount(),action=useAction(),router=useRouter()
  return <section className="auth-wrap"><div className="auth-card">
    <h1>Change password</h1>
    {user.isPending?<p>Checking your account…</p>:user.data?<form className="fields" onSubmit={event=>{
      event.preventDefault()
      const values=Object.fromEntries(new FormData(event.currentTarget))
      void action.run(async()=>{await read('auth/change-password',values);router.replace(next);router.refresh()})
    }}><label className="field">Current password<input name="currentPassword" required minLength={12} maxLength={128} type="password" autoComplete="current-password"/></label>
    <label className="field">New password<input name="newPassword" required minLength={12} maxLength={128} type="password" autoComplete="new-password"/></label>
    <button className="button" disabled={action.busy}>Save new password</button></form>:<Link className="button" href="/sign-in">Sign in</Link>}
    <Status {...action}/>
  </div></section>
}
