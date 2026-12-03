import { notFound } from 'next/navigation'
import { VenueSiteAccount } from '../../../../components/venue-site-pages'
import { pathForStore,siteBySlug } from '../../../../lib/venue-site'
import type { SiteParams } from '../layout'

export default async function StoreAccount({params,searchParams}:SiteParams&{searchParams:Promise<Record<string,unknown>>}) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return <VenueSiteAccount site={site} base={pathForStore(slug)} query={await searchParams}/>
}
