import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { cache } from 'react'
import { ApiError,serverRead,type Venue } from '../../../lib/api'
import { id } from '../../../../../packages/validation'
import { stayFrom, type SearchInput } from '../../../lib/stays'
import { VenuePage } from '../../../components/venue'

type Params={params:Promise<{kind:string;slug:string}>,searchParams:Promise<SearchInput>}
const venueBySlug=cache(async(kind:string,slug:string)=>{
  if(!['hotels','restaurants'].includes(kind))notFound()
  try {
    const venue=await serverRead<Venue>('listings/'+encodeURIComponent(slug))
    if((venue.type==='HOTEL')!==(kind==='hotels'))notFound()
    return venue
  } catch(error){if(error instanceof ApiError&&error.status===404)notFound();throw error}
})
export async function generateMetadata({params}:Params):Promise<Metadata> {
  const {kind,slug}=await params
  const venue=await venueBySlug(kind,slug)
  return {title:venue.name,description:venue.description,alternates:process.env.SITE_URL?{canonical:process.env.SITE_URL+'/'+kind+'/'+slug}:undefined,
    openGraph:{title:venue.name,description:venue.description}}
}
export default async function Venue({params,searchParams}:Params) {
  const {kind,slug}=await params
  const venue=await venueBySlug(kind,slug)
  const query=await searchParams
  const guest=id.safeParse(query.guest).data
  const parent=id.safeParse(query.parent).data
  const stay=kind==='hotels'?stayFrom(query):undefined
  const schema={'@context':'https://schema.org','@type':venue.type==='HOTEL'?'Hotel':'Restaurant',name:venue.name,
    address:venue.address,description:venue.description,image:process.env.SITE_URL?process.env.SITE_URL+venue.image:undefined}
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,'\\u003c')}}/>
    <VenuePage initial={venue} guest={guest} parent={parent} stay={stay}/></>
}
