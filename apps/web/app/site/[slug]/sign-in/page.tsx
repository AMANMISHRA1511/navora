import { notFound } from 'next/navigation'
import { VenueSiteLogin } from '../../../../components/venue-site-pages'
import { pathForStore,siteBySlug } from '../../../../lib/venue-site'
import type { SiteParams } from '../layout'

export default async function Page({params,searchParams}:SiteParams&{searchParams:Promise<{next?:string}>}) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return <VenueSiteLogin site={site} base={pathForStore(slug)} reserve={(await searchParams).next==='reserve'}/>
}
