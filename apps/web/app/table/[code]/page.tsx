import { TableAccess } from '../../../components/account'
export default async function TablePage({params}:{params:Promise<{code:string}>}) {
  return <TableAccess code={(await params).code}/>
}
