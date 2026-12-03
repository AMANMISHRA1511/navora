import type { Metadata, Viewport } from 'next'
import type { CSSProperties, ReactNode } from 'react'
import { Header, Footer, MobileDock } from '../components/chrome'
import { MarketplaceOnly, Providers } from '../components/state'
import { siteForRequest } from '../lib/venue-site'
import { VenueSiteLayout,venueMetadata } from '../components/venue-site-layout'
import { readBrand } from '../lib/brand'
import './styles.css'
import './navora.css'
import './navora-operations.css'

export async function generateMetadata(): Promise<Metadata> {
  const site=await siteForRequest()
  if(site) return venueMetadata(site,'')
  const { name } = await readBrand()
  return {
    title: { default: name + ' — Discover food and stays', template: '%s · ' + name },
    description: 'Discover restaurants, order good food, and book memorable stays across India.',
    applicationName: name,
    manifest: '/manifest.webmanifest',
    icons: { icon: '/icon.png', apple: '/icon.png' },
  }
}

export const viewport: Viewport = { themeColor: '#180c20' }

export default async function RootLayout({ children }: { children: ReactNode }) {
  const site=await siteForRequest()
  const brand=site?{accent:site.accent,name:site.branch.name}:await readBrand()
  return (
    <html lang="en" suppressHydrationWarning>
      <body style={{ '--brand-accent': brand.accent } as CSSProperties}>
        <a href="#content" className="skip">Skip to content</a>
        <Providers platform={!site}>
          {!site&&<MarketplaceOnly><Header brand={brand} /></MarketplaceOnly>}
          <main id="content">{site?<VenueSiteLayout site={site} base="">{children}</VenueSiteLayout>:children}</main>
          {!site&&<MarketplaceOnly><Footer brand={brand} /><MobileDock /></MarketplaceOnly>}
        </Providers>
      </body>
    </html>
  )
}
