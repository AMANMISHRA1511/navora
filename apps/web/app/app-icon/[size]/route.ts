import { siteForRequest } from '../../../lib/venue-site'
import { siteIcon } from '../../../lib/venue-site-assets'

export async function GET(_request:Request,{params}:{params:Promise<{size:string}>}) {
  const site=await siteForRequest()
  if(!site) return new Response(null,{status:404})
  const {size}=await params
  return siteIcon(site,size)
}
