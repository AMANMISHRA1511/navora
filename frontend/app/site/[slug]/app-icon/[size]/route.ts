import { siteBySlug } from '../../../../../lib/venue-site'
import { siteIcon } from '../../../../../lib/venue-site-assets'

export async function GET(_request:Request,{params}:{params:Promise<{slug:string;size:string}>}) {
  const {slug,size}=await params
  const site=await siteBySlug(slug)
  if(!site) return new Response(null,{status:404})
  return siteIcon(site,size)
}
