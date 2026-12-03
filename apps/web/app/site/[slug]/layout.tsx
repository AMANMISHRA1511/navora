import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { pathForStore,siteBySlug } from '../../../lib/venue-site'
import { VenueSiteLayout,venueMetadata } from '../../../components/venue-site-layout'

export type SiteParams={params:Promise<{slug:string}>}
export async function generateMetadata({params}:SiteParams) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return venueMetadata(site,pathForStore(slug))
}
export default async function StoreLayout({children,params}:SiteParams&{children:ReactNode}) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return <VenueSiteLayout site={site} base={pathForStore(slug)}>{children}</VenueSiteLayout>
}
