import { dates } from '../../../packages/validation'
import { today } from './api'

export type StaySearch = { arrival: string; departure: string; guests: number }
export type SearchInput = Record<string, string | string[] | undefined>

export function stayFrom(input: SearchInput): StaySearch | undefined {
  const range = dates.safeParse({ arrival: input.arrival, departure: input.departure })
  const guests = typeof input.guests === 'string' && /^\d{1,2}$/.test(input.guests) ? Number(input.guests) : 1
  if (!range.success || range.data.arrival < today() || guests < 1 || guests > 12) return undefined
  return { ...range.data, guests }
}

export function stayQuery(stay: StaySearch) {
  return new URLSearchParams({ arrival: stay.arrival, departure: stay.departure, guests: String(stay.guests) })
}
