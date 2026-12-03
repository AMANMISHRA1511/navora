import { siteForRequest } from '../../lib/venue-site'
import { siteManifest } from '../../lib/venue-site-assets'

export async function GET() {
  const site=await siteForRequest()
  if(!site) return new Response(null,{status:404})
  return siteManifest(site,'')
}
