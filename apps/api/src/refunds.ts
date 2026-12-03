import { atomic,idempotent,lock,reference,reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { db } from '../../../packages/database/client'
import { branchAccess,type Actor } from './security'

export async function receiptPayments(user:Actor,branchId:string) {
  await branchAccess(user,branchId,'reports')
  const payments=await db.payment.findMany({where:{status:'CAPTURED',OR:[{order:{branchId,status:'COMPLETED'}},{booking:{branchId,status:'CHECKED_OUT'}}]},
    include:{order:{select:{reference:true}},booking:{select:{reference:true}},refunds:{select:{amount:true}}},orderBy:{createdAt:'desc'},take:100})
  return payments.map(({id,provider,amount,order,booking,refunds})=>({
    id,provider,amount,reference:(order??booking)!.reference,refunded:refunds.reduce((sum,r)=>sum+r.amount,0),
  }))
}
export async function recordCashRefund(user:Actor,branchId:string,paymentId:string,amount:number,reason:string,key:string) {
  await branchAccess(user,branchId,'manage')
  return atomic(tx=>idempotent(tx,`${user.id}:refund:${key}`,{branchId,paymentId,amount,reason},async()=>{
    await lock(tx,`branch:${branchId}`)
    const payment=await tx.payment.findFirst({where:{id:paymentId,status:'CAPTURED',OR:[{order:{branchId,status:'COMPLETED'}},{booking:{branchId,status:'CHECKED_OUT'}}]},
      include:{order:true,booking:true,refunds:{select:{amount:true}}}})
    if(!payment)reject(404,'Completed receipt not found.')
    if(payment.provider!=='CASH')reject(409,'This payment requires a gateway refund.')
    const remaining=payment.amount-payment.refunds.reduce((sum,r)=>sum+r.amount,0)
    if(amount>remaining)reject(409,'The refund exceeds the amount left on this receipt.')
    const refund=await tx.refund.create({data:{reference:reference('REF'),paymentId,amount,reason}})
    const source=(payment.order??payment.booking)!
    await audit(tx,'payment.cash.refunded',user.id,branchId,refund.id,{paymentId,amount})
    await emit(tx,branchId,'payment.refunded',source.id,payment.orderId?'ORDER':'HOTEL',source.userId)
    return refund
  }))
}
