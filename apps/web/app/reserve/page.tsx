import { siteForRequest } from '../../lib/venue-site'
import { VenueSiteReserve } from '../../components/venue-site-pages'
import type { Metadata } from 'next'
import { ReserveTable } from '../../components/experiences'
import { experienceVenues } from '../../lib/experience-venues'

export const metadata: Metadata = { title: 'Book a table' }

export default async function ReservePage({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const site=await siteForRequest()
  if(site) return <VenueSiteReserve site={site} base=""/>
  const { venue } = await searchParams
  const selected = typeof venue === 'string' ? venue : undefined
  return <ReserveTable venues={await experienceVenues(true, selected)} selected={selected} />
}
