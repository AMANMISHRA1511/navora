import { ChangePassword } from '../../components/auth'
export default async function Page({searchParams}:{searchParams:Promise<{next?:string}>}) {
  const {next}=await searchParams
  return <ChangePassword next={typeof next==='string'&&/^\/(?!\/|\\)[^\\]*$/.test(next)?next:'/account'}/>
}
