import { notFound } from 'next/navigation'
import { VenueSiteReserve } from '../../../../components/venue-site-pages'
import { pathForStore,siteBySlug } from '../../../../lib/venue-site'
import type { SiteParams } from '../layout'

export default async function Page({params}:SiteParams) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return <VenueSiteReserve site={site} base={pathForStore(slug)}/>
}
