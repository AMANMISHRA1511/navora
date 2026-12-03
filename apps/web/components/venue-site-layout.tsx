import type { Metadata } from 'next'
import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { BedDouble, Utensils } from 'lucide-react'
import { siteName, type VenueSite } from '../lib/venue-site'
import { StoreWorker } from './storefront'

export function venueMetadata(site:VenueSite,base:string):Metadata {
  const title=siteName(site)
  return {
    title:{absolute:title},applicationName:title,description:site.branch.description||'The website for '+title,
    manifest:base+'/app.webmanifest',icons:{icon:base+'/app-icon/192',apple:base+'/app-icon/192'},
    robots:site.branch.published?undefined:{index:false,follow:false},
    alternates:site.activeHost?{canonical:'https://'+site.activeHost+'/'}:undefined,
  }
}

export function VenueSiteLayout({site,base,children}:{site:VenueSite;base:string;children:ReactNode}) {
  const title=siteName(site)
  const hotel=site.branch.type==='HOTEL'
  const Icon=hotel?BedDouble:Utensils
  return <div className="venue-site" style={{'--venue-site-accent':site.accent} as CSSProperties}>
    <header className="venue-site-header">
      <div className="shell venue-site-bar">
        <Link href={base||'/'} className="venue-site-mark"><span><Icon size={22}/></span><strong>{title}</strong></Link>
        <nav aria-label="Venue website">
          <Link href={base||'/'}>{hotel?'Rooms':'Menu'}</Link>
          {site.branch.published&&<Link href={base+'/account'}>{hotel?'My stays':'My orders'}</Link>}
          <Link className="venue-site-app-link" href={base+'/app'}>Get the app</Link>
        </nav>
      </div>
    </header>
    {children}
    <footer className="venue-site-footer"><div className="shell row-between"><b>{title}</b><span>Powered by Navora</span></div></footer>
    <StoreWorker base={base}/>
  </div>
}
