import { notFound } from 'next/navigation'
import { VenueSiteInstall } from '../../components/venue-site-pages'
import { siteForRequest } from '../../lib/venue-site'

export default async function AppDownload() {
  const site=await siteForRequest()
  if(!site) notFound()
  return <VenueSiteInstall site={site} base=""/>
}
