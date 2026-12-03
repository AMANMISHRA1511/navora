import { GuestFolio } from '../../../components/account'
export default async function GuestPage({params}:{params:Promise<{code:string}>}) {
  return <GuestFolio code={(await params).code}/>
}
