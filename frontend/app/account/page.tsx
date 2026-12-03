import { siteForRequest } from '../../lib/venue-site'
import { VenueSiteAccount } from '../../components/venue-site-pages'
import { Account } from '../../components/account'
export default async function AccountPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}) {
  const route=await searchParams
  const site=await siteForRequest()
  if(site) return <VenueSiteAccount site={site} base="" query={route}/>
  return <Account route={Object.fromEntries(Object.entries(route).filter(([,value])=>typeof value==='string'))}/>
}
