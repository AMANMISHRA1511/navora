import { PublicGuestAccess } from '../../../components/owner-tools'
export default async function Page({params}:{params:Promise<{code:string}>}) {
  const {code}=await params
  return <PublicGuestAccess code={code}/>
}
