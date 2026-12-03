import { Workspace } from '../../../components/operations'
export default async function Desk({params}:{params:Promise<{branch:string}>}) {
  return <Workspace branchId={(await params).branch} view="kitchen"/>
}
