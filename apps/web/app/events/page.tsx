import type { Metadata } from 'next'
import { EventInquiryForm } from '../../components/experiences'
import { experienceVenues } from '../../lib/experience-venues'

export const metadata: Metadata = { title: 'Plan an event' }

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const { venue } = await searchParams
  const selected = typeof venue === 'string' ? venue : undefined
  return <EventInquiryForm venues={await experienceVenues(false, selected)} selected={selected} />
}
