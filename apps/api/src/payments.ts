import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, expireBooking, expireOrder, lock, reject } from '../../../packages/database/transactions'
import { audit } from '../../../packages/observability'
import { emit } from '../../../packages/events'
import { confirmOrder, onlineConfigured } from './orders'
import { confirmBooking } from './bookings'

export async function startPayment(userId: string, type: 'order'|'booking', id: string, branchId?:string) {
  if (!onlineConfigured()) reject(503,'Online payments are unavailable.')
  const resource = type==='order' ? await db.order.findFirst({where:{id,userId,branchId}}) : await db.booking.findFirst({where:{id,userId,branchId}})
  if (!resource) reject(404,'Checkout not found.')
  return atomic(async tx=>{
    await lock(tx,`payment:${type}:${id}`)
    const held = type==='order' ? await tx.order.findFirst({where:{id,userId,branchId,status:'HELD',expiresAt:{gt:new Date()}}}) :
      await tx.booking.findFirst({where:{id,userId,branchId,status:'HELD',expiresAt:{gt:new Date()}}})
    if (!held) reject(409,'This checkout is no longer active.')
    const relation=type==='order'?{orderId:id}:{bookingId:id}
    const previous=await tx.payment.findFirst({where:{...relation,provider:'RAZORPAY',status:'PENDING'}})
    if (previous) return {key:process.env.RAZORPAY_KEY_ID,orderId:previous.providerRef,amount:previous.amount,currency:'INR'}
    const response=await fetch('https://api.razorpay.com/v1/orders',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64')},
      body:JSON.stringify({amount:held.total,currency:'INR',receipt:held.reference}),signal:AbortSignal.timeout(6500),
    }).catch(()=>reject(502,'The payment provider could not be reached.'))
    const data=z.object({id:z.string().startsWith('order_'),amount:z.number().int(),currency:z.literal('INR')}).safeParse(await response.json().catch(()=>null))
    if (!response.ok || !data.success || data.data.amount!==held.total) reject(502,'The payment provider could not start this checkout.')
    await tx.payment.create({data:{...relation,provider:'RAZORPAY',providerRef:data.data.id,amount:held.total,status:'PENDING'}})
    return {key:process.env.RAZORPAY_KEY_ID,orderId:data.data.id,amount:held.total,currency:'INR'}
  })
}

const capturedEvent=z.object({event:z.literal('payment.captured'),payload:z.object({payment:z.object({entity:z.object({
  id:z.string().startsWith('pay_'),order_id:z.string().startsWith('order_'),currency:z.literal('INR'),
  amount:z.number().int().positive(),status:z.literal('captured'),
})})})})
export async function reconcile(raw:Buffer|undefined, signature:string|undefined) {
  const secret=process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) reject(503,'Payment webhooks are not configured.')
  if (!raw || !signature || !/^[0-9a-f]{64}$/i.test(signature)) reject(401,'Invalid webhook signature.')
  const expected=createHmac('sha256',secret).update(raw).digest()
  if (!timingSafeEqual(expected,Buffer.from(signature,'hex'))) reject(401,'Invalid webhook signature.')
  let payload: unknown
  try { payload=JSON.parse(raw.toString()) } catch { return reject(400,'Invalid webhook payload.') }
  const kind=z.object({event:z.string()}).safeParse(payload)
  if (!kind.success) reject(400,'Invalid webhook event.')
  if (kind.data.event!=='payment.captured') return {status:'IGNORED'}
  const parsed=capturedEvent.safeParse(payload)
  if (!parsed.success) reject(400,'Invalid captured payment.')
  const event=parsed.data.payload.payment.entity
  const relation=await db.payment.findUnique({where:{providerRef:event.order_id},include:{order:true,booking:true}})
  const resource=relation?.order ?? relation?.booking
  if (!relation || !resource || relation.provider!=='RAZORPAY') {
    await audit(db,'payment.unmapped',undefined,undefined,event.order_id,{payment:event.id})
    return {status:'REVIEW_REQUIRED'}
  }
  return atomic(async tx=>{
    await lock(tx,`branch:${resource.branchId}`)
    const payment=await tx.payment.findUniqueOrThrow({where:{id:relation.id},include:{order:true,booking:true}})
    const current=payment.order ?? payment.booking!
    await lock(tx,`gateway-payment:${event.id}`)
    const tracked=await tx.payment.findUnique({where:{gatewayPaymentId:event.id}})
    if(tracked && tracked.id!==payment.id) {
      await audit(tx,'payment.gateway_reference_conflict',current.userId,current.branchId,payment.id,{gateway:event.id})
      return {status:'REVIEW_REQUIRED'}
    }
    if (payment.status!=='PENDING') {
      const old=await tx.auditEvent.findFirst({where:{action:'payment.webhook',entityId:payment.id,detail:{path:['gateway'],equals:event.id}}})
      if (!old) await audit(tx,'payment.additional_capture',current.userId,current.branchId,payment.id,{gateway:event.id,amount:event.amount})
      return {status:old?payment.status:'REVIEW_REQUIRED'}
    }
    const valid=payment.amount===event.amount && current.status==='HELD' && Boolean(current.expiresAt && current.expiresAt.getTime()>Date.now())
    const status=valid?'CAPTURED':'REVIEW_REQUIRED'
    await tx.payment.update({where:{id:payment.id},data:{status,gatewayPaymentId:event.id,...(!valid?{amount:event.amount}:{})}})
    if (valid && payment.orderId) await confirmOrder(tx,payment.orderId)
    if (valid && payment.bookingId) await confirmBooking(tx,payment.bookingId)
    if (!valid && current.status==='HELD' && current.expiresAt && current.expiresAt.getTime()<=Date.now()) {
      if (payment.orderId) await expireOrder(tx,payment.orderId,true)
      if (payment.bookingId) await expireBooking(tx,payment.bookingId)
    }
    await audit(tx,'payment.webhook',current.userId,current.branchId,payment.id,{status,gateway:event.id,amount:event.amount})
    await emit(tx,current.branchId,'payment.changed',current.id,payment.orderId?'ORDER':'HOTEL',current.userId)
    return {status}
  })
}
