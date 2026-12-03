import { notFound } from 'next/navigation'
import { VenueSiteHome } from '../../../components/venue-site-pages'
import { pathForStore,siteBySlug } from '../../../lib/venue-site'
import type { SearchInput } from '../../../lib/stays'
import type { SiteParams } from './layout'

export default async function StoreHome({params,searchParams}:SiteParams&{searchParams:Promise<SearchInput>}) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) notFound()
  return <VenueSiteHome site={site} base={pathForStore(slug)} query={await searchParams}/>
}
