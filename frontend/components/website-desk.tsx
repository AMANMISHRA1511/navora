'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { read, type Branch } from '../lib/api'
import { QRDownload } from './owner-tools'
import { Status, useAction, useData } from './state'

type SiteSettings={
  site:{
    displayName:string|null;accent:string;playStoreUrl:string|null;indusStoreUrl:string|null;
    requestedHost:string|null;activeHost:string|null;dnsToken:string|null;verifiedAt:string|null;
  }|null
  domainsEnabled:boolean;dnsTarget:string|null
}
const value=(form:FormData,key:string)=>String(form.get(key)??'').trim()
const candidate=(input:string)=>/^[\p{L}\d-]+(?:\.[\p{L}\d-]+)+$/u.test(input)

export function WebsiteDesk({branch}:{branch:Branch}) {
  const path='ops/'+branch.id+'/site'
  const settings=useData<SiteSettings>(path)
  const action=useAction()
  const [origin,setOrigin]=useState('')
  const [domainQuery,setDomainQuery]=useState('')
  const [hostname,setHostname]=useState('')
  useEffect(()=>setOrigin(window.location.origin),[])
  useEffect(()=>{setHostname(settings.data?.site?.requestedHost??'')},[settings.data?.site?.requestedHost])
  const site=settings.data?.site
  const instantPath='/site/'+encodeURIComponent(branch.slug)
  const live=Boolean(site?.activeHost&&settings.data?.domainsEnabled&&branch.published)
  const siteUrl=live?'https://'+site!.activeHost:origin+instantPath
  const appUrl=siteUrl+'/app'
  const title=branch.type==='HOTEL'?'Hotel website and app':'Restaurant website and app'
  return <div className="stack">
    <section className="console-panel stack">
      <h2>{title}</h2>
      {settings.isPending?<p>Loading website settings…</p>:settings.error?<Status error={settings.error.message}/>:!site?
        <><p>Create a branded website with a Navora link. Guests can {branch.type==='HOTEL'?'book rooms':'order from your menu'} once the listing is approved.</p>
          <div><button type="button" className="button" disabled={action.busy} onClick={()=>void action.run(()=>read(path,{}),'Your website is ready.')}>Create website now</button></div></>:
        <>
          {!branch.published&&<p className="stat">Preview available · customer checkout opens after listing approval</p>}
          <div className="form-actions">
            <a className="button" href={siteUrl} target="_blank" rel="noreferrer">Open website</a>
            <a className="button outline" href={appUrl} target="_blank" rel="noreferrer">Open app download page</a>
            {!branch.published&&<Link className="button outline" href={'/dashboard/'+branch.id+'/application'}>Complete listing verification</Link>}
          </div>
          <div className="fields two">
            <label className="field">Website link<input readOnly value={siteUrl}/></label>
            <label className="field">Customer app link<input readOnly value={appUrl}/></label>
          </div>
          {live&&<p>Instant Navora link <a className="inline-link" href={instantPath}>{origin+instantPath}</a></p>}
          <form className="fields" key={[site.displayName,site.accent,site.playStoreUrl,site.indusStoreUrl].join('|')} onSubmit={event=>{
            event.preventDefault()
            const form=new FormData(event.currentTarget)
            void action.run(()=>read(path,{displayName:value(form,'displayName')||null,accent:value(form,'accent'),
              playStoreUrl:value(form,'playStoreUrl')||null,indusStoreUrl:value(form,'indusStoreUrl')||null}),'Website settings saved.')
          }}>
            <div className="fields two">
              <label className="field">Website name<input name="displayName" defaultValue={site.displayName??''} placeholder={branch.name} maxLength={100}/></label>
              <label className="field">Brand colour<input name="accent" type="color" defaultValue={site.accent}/></label>
              <label className="field">Google Play link (optional)<input name="playStoreUrl" type="url" defaultValue={site.playStoreUrl??''}/></label>
              <label className="field">Indus Appstore link (optional)<input name="indusStoreUrl" type="url" defaultValue={site.indusStoreUrl??''}/></label>
            </div>
            <p className="muted">Customers can install the web app from the app page. Add store links if you also publish a native app.</p>
            <div><button className="button outline" disabled={action.busy}>Save website and app settings</button></div>
          </form>
        </>}
      <Status {...action}/>
    </section>
    {site&&<>
      <section className="console-panel stack">
        <h2>Find and buy a domain</h2>
        <p>Use your Navora link now, or check a domain at Namecheap. The registrar shows pricing and completes the purchase.</p>
        <label className="field">Domain to search<input value={domainQuery} onChange={event=>setDomainQuery(event.target.value)} placeholder="yourrestaurant.in" maxLength={254}/></label>
        <div>{candidate(domainQuery.trim())?<a className="button outline" href={'https://www.namecheap.com/domains/registration/results/?domain='+encodeURIComponent(domainQuery.trim())} target="_blank" rel="noreferrer">Check and buy at Namecheap</a>:
          <button className="button outline" disabled>Check and buy at Namecheap</button>}</div>
      </section>
      <section className="console-panel stack">
        <h2>Connect a custom domain</h2>
        <form className="fields" onSubmit={event=>{
          event.preventDefault()
          void action.run(()=>read(path+'/domain',{hostname:hostname.trim()}),'DNS verification record created.')
        }}>
          <label className="field">Domain you own<input value={hostname} onChange={event=>setHostname(event.target.value)} required placeholder="www.yourrestaurant.in" maxLength={254}/></label>
          <div><button className="button outline" disabled={action.busy}>Get DNS records</button></div>
        </form>
        {site.requestedHost&&site.dnsToken&&<div className="panel stack">
          <p>Add these records with your domain registrar.</p>
          <div className="fields two">
            <label className="field">TXT record name<input readOnly value={'_navora.'+site.requestedHost}/></label>
            <label className="field">TXT record value<input readOnly value={'navora-site='+site.dnsToken}/></label>
          </div>
          {settings.data?.dnsTarget?<p>Point <code>{site.requestedHost}</code> to <code>{settings.data.dnsTarget}</code> using a CNAME. For a root domain, use your registrar’s ALIAS or CNAME flattening.</p>:
            <p className="muted">The Navora hosting operator must configure a DNS routing target for custom domains.</p>}
          {!settings.data?.domainsEnabled&&<p className="muted">The current Navora deployment is using instant links. Custom HTTPS routing needs to be enabled by the hosting operator.</p>}
          {site.activeHost&&<p className="stat">{site.activeHost} · DNS ownership verified</p>}
          <div className="form-actions">
            <button type="button" className="button" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/domain/verify',{}),'Domain ownership verified.')}>Verify DNS ownership</button>
            <button type="button" className="button outline" disabled={action.busy} onClick={()=>void action.run(()=>read(path+'/domain',{hostname:null}),'Domain disconnected.')}>Disconnect domain</button>
          </div>
        </div>}
      </section>
      {origin&&<section className="console-panel stack"><h2>Website and app QR codes</h2>
        <div className="fields two">
          <QRDownload value={siteUrl} title="Download website QR PNG" file={branch.slug+'-website-qr.png'}/>
          <QRDownload value={appUrl} title="Download app QR PNG" file={branch.slug+'-app-qr.png'}/>
        </div>
      </section>}
    </>}
  </div>
}
