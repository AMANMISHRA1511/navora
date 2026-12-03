import { serverRead, type Listing } from './api'

export async function experienceVenues(reservations: boolean, selected?: string) {
  const suffix = reservations ? '&type=RESTAURANT&reservations=true' : ''
  const venues = await serverRead<Listing[]>('listings?limit=80' + suffix)
  if (!selected || venues.some(venue => venue.slug === selected)) return venues

  // Direct listing links still work for venues outside the first directory page.
  const venue = await serverRead<Listing>('listings/' + encodeURIComponent(selected)).catch(() => null)
  return venue && (!reservations || (venue.type === 'RESTAURANT' && venue.reservationsEnabled)) ? [venue, ...venues] : venues
}
