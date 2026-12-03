import type { Prisma } from '@prisma/client'
import { randomBytes } from 'node:crypto'
import { digest } from '../auth'
import { audit } from '../observability'
import { emit } from '../events'
import { db } from './client'

export type Tx = Prisma.TransactionClient
export class DomainError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}
export function reject(status: number, message: string): never { throw new DomainError(status, message) }
export const reference = (prefix: string) => prefix + '-' + randomBytes(6).toString('hex').toUpperCase()
export const atomic = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn,{maxWait:10000,timeout:15000})
export async function lock(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0::bigint))`
}
export async function idempotent<T>(tx: Tx, key: string, body: unknown, execute: () => Promise<T>): Promise<T> {
  await lock(tx,`request:${key}`)
  const fingerprint = digest(JSON.stringify(body))
  const original = await tx.idempotency.findUnique({where:{key}})
  if (original) {
    if (original.signature!==fingerprint) reject(409,'This request key was already used for another checkout.')
    return original.result as T
  }
  const result = await execute()
  await tx.idempotency.create({data:{key,signature:fingerprint,result:JSON.parse(JSON.stringify(result))}})
  return result
}
export async function expireOrder(tx: Tx, orderId: string, expiryOnly: boolean) {
  const order = await tx.order.findUniqueOrThrow({where:{id:orderId},include:{items:true,voucher:true}})
  if (expiryOnly && (order.status!=='HELD' || !order.expiresAt || order.expiresAt.getTime()>Date.now())) return
  if (!['HELD','PLACED','ACCEPTED'].includes(order.status)) reject(409,'This order can no longer be cancelled.')
  const held = order.status==='HELD'
  for (const item of order.items) {
    await tx.menuItem.update({where:{id:item.itemId},data:held ? {reserved:{decrement:item.quantity}} : {stock:{increment:item.quantity}}})
    await tx.stockMovement.create({data:{itemId:item.itemId,reference:order.reference,kind:held?'RELEASED':'RETURNED',quantity:item.quantity}})
  }
  if (order.voucher && !order.voucher.released) {
    await tx.voucher.update({where:{id:order.voucher.voucherId},data:{remaining:{increment:1}}})
    await tx.voucherRedemption.update({where:{orderId},data:{released:true}})
  }
  const updated = await tx.order.update({where:{id:orderId},data:{status:expiryOnly?'EXPIRED':'CANCELLED',expiresAt:null}})
  await tx.kitchenTicket.updateMany({where:{orderId},data:{status:'CANCELLED'}})
  await audit(tx,expiryOnly?'order.expired':'order.cancelled',order.userId,order.branchId,order.id)
  await emit(tx,order.branchId,'inventory.changed',order.branchId,'PUBLIC')
  await emit(tx,order.branchId,'order.changed',order.id,'ORDER',order.userId)
  return updated
}
export async function expireBooking(tx: Tx, bookingId: string) {
  const booking = await tx.booking.findFirst({where:{id:bookingId,status:'HELD',expiresAt:{lte:new Date()}}})
  if (!booking) return
  await tx.booking.update({where:{id:bookingId},data:{status:'EXPIRED',expiresAt:null}})
  await audit(tx,'booking.expired',booking.userId,booking.branchId,booking.id)
  await emit(tx,booking.branchId,'rooms.changed',booking.branchId,'PUBLIC')
  await emit(tx,booking.branchId,'booking.changed',booking.id,'HOTEL',booking.userId)
}
