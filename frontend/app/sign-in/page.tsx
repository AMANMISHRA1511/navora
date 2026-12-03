import { siteForRequest } from '../../lib/venue-site'
import { VenueSiteLogin } from '../../components/venue-site-pages'
import { SignIn } from '../../components/auth'
export default async function SignInPage({searchParams}:{searchParams:Promise<{next?:string}>}) {
  const {next}=await searchParams
  const site=await siteForRequest()
  if(site) return <VenueSiteLogin site={site} base="" reserve={next==='reserve'}/>
  const destination=typeof next==='string'&&/^\/(?!\/|\\)[^\\]*$/.test(next)?next:'/account'
  return <SignIn next={destination} demo={process.env.AUREVIA_DEMO_SIGN_IN==='true'}/>
}
