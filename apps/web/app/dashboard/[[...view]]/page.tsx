import { Workspace } from '../../../components/operations'
export default async function Dashboard({params}:{params:Promise<{view?:string[]}>}) {
  const {view}=await params
  return <Workspace branchId={view?.[0]} view={view?.[1]}/>
}
