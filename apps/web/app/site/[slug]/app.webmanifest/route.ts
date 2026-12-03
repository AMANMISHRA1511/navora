import { pathForStore,siteBySlug } from '../../../../lib/venue-site'
import { siteManifest } from '../../../../lib/venue-site-assets'

export async function GET(_request:Request,{params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params
  const site=await siteBySlug(slug)
  if(!site) return new Response(null,{status:404})
  return siteManifest(site,pathForStore(slug))
}
