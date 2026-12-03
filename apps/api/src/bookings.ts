import { db } from '../../../packages/database/client'
import { atomic, expireBooking, idempotent, lock, reference, reject, type Tx } from '../../../packages/database/transactions'
import { nowPlus, checkoutDuration } from '../../../packages/config'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { token } from '../../../packages/auth'
import { bookingTransitions } from '../../../packages/types'
import { roomRequest, stayPrice } from '../../../packages/validation'
import { type z } from 'zod'
import { onlineConfigured } from './orders'
import { branchAccess, type Actor } from './security'

const date = (value: string) => new Date(value+'T00:00:00.000Z')
export const occupied = ['HELD','CONFIRMED','CHECKED_IN']
export const bookingPrivate = {room:{include:{type:true}},branch:{select:{name:true,slug:true}},invoice:true,
  payments:{select:{amount:true,provider:true,status:true}}} as const
export function indiaToday() {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
}
export const intersecting = (arrival:Date, departure:Date) => ({arrival:{lt:departure},departure:{gt:arrival},
  OR:[{status:{in:['CONFIRMED','CHECKED_IN']}},{status:'HELD',expiresAt:{gt:new Date()}}]})
export async function availability(branchId: string, arrival: string, departure: string) {
  if (arrival<indiaToday()) reject(400,'Arrival must be today or later.')
  return db.roomType.findMany({where:{branchId,branch:{published:true}},include:{
    _count:{select:{rooms:{where:{inService:true,bookings:{none:intersecting(date(arrival),date(departure))}}}}},
  },orderBy:{rate:'asc'}})
}
export async function createBooking(user: Actor, input: z.infer<typeof roomRequest>, key: string) {
  if (input.arrival<indiaToday()) reject(400,'Arrival must be today or later.')
  if (input.payment==='ONLINE' && !onlineConfigured()) reject(503,'Online payments are unavailable. Choose pay at property.')
  return atomic(tx=>idempotent(tx,`${user.id}:booking:${key}`,input,async()=>{
    await lock(tx,`branch:${input.branchId}`)
    const {branchId}=input
    const type=await tx.roomType.findFirst({where:{id:input.typeId,branchId,branch:{published:true,type:'HOTEL'}}})
    if (!type || type.maxGuests<input.guests) reject(409,'This room type is unavailable for your party size.')
    const arrival=date(input.arrival), departure=date(input.departure)
    const expired=await tx.booking.findMany({where:{branchId,status:'HELD',expiresAt:{lte:new Date()}},select:{id:true}})
    for (const booking of expired) await expireBooking(tx,booking.id)
    const room=await tx.room.findFirst({where:{branchId,typeId:type.id,inService:true,
      bookings:{none:intersecting(arrival,departure)}},orderBy:{number:'asc'}})
    if (!room) reject(409,'This room is no longer available for those dates.')
    const nights=(departure.getTime()-arrival.getTime())/86400000
    const total=stayPrice(type.rate,nights)
    const held=input.payment==='ONLINE'
    const booking=await tx.booking.create({data:{reference:reference('STAY'),branchId,roomId:room.id,userId:user.id,
      arrival,departure,guests:input.guests,contactEmail:input.email,status:held?'HELD':'CONFIRMED',
      expiresAt:held?nowPlus(checkoutDuration):null,...total},include:bookingPrivate})
    await audit(tx,'booking.created',user.id,branchId,booking.id)
    await emit(tx,branchId,'booking.changed',booking.id,'HOTEL',user.id)
    await emit(tx,branchId,'rooms.changed',branchId,'PUBLIC')
    return booking
  }))
}
export async function confirmBooking(tx: Tx, bookingId: string) {
  const booking=await tx.booking.update({where:{id:bookingId},data:{status:'CONFIRMED',expiresAt:null}})
  await emit(tx,booking.branchId,'booking.changed',booking.id,'HOTEL',booking.userId)
}
export async function setBooking(user: Actor, branchId: string, id: string, status: string) {
  await branchAccess(user,branchId,'hotel')
  return atomic(async tx=>{
    await lock(tx,`branch:${branchId}`)
    const booking=await tx.booking.findFirst({where:{id,branchId},include:{payments:true}})
    if (!booking) reject(404,'Booking not found.')
    if (booking.status===status) return booking
    if (!bookingTransitions[booking.status]?.includes(status)) reject(409,'This booking cannot move to that status.')
    if (status==='CANCELLED' && booking.payments.some(p=>p.status==='CAPTURED')) reject(409,'Captured payments require a refund before cancellation.')
    if (status==='CHECKED_IN') {
      const today=indiaToday()
      if (today<booking.arrival.toISOString().slice(0,10) || today>=booking.departure.toISOString().slice(0,10)) reject(409,'Check-in is available during the booked stay.')
    }
    if (status==='CHECKED_OUT') {
      const balance=booking.total-booking.payments.filter(p=>p.status==='CAPTURED').reduce((sum,p)=>sum+p.amount,0)
      if (balance>0) reject(409,'Record payment before checkout.')
      await tx.invoice.create({data:{reference:reference('INV'),branchId,bookingId:id,
        net:booking.net,tax:booking.tax,discount:0,total:booking.total}})
      await tx.businessRecord.create({data:{branchId,kind:'HOUSEKEEPING',title:'Prepare room after checkout',notes:booking.reference,status:'OPEN'}})
      await tx.hotelServiceRequest.updateMany({where:{bookingId:id,status:{in:['NEW','ACKNOWLEDGED']}},data:{status:'CANCELLED'}})
    }
    const updated=await tx.booking.update({where:{id},data:{status,guestCode:status==='CHECKED_IN'?token():null}})
    await audit(tx,'booking.status',user.id,branchId,id,{status})
    await emit(tx,branchId,'booking.changed',booking.id,'HOTEL',booking.userId)
    await emit(tx,branchId,'rooms.changed',branchId,'PUBLIC')
    return updated
  })
}
export async function bookingCash(user: Actor, branchId: string, bookingId: string) {
  await branchAccess(user,branchId,'hotel')
  return atomic(async tx=>{
    await lock(tx,`branch:${branchId}`)
    const booking=await tx.booking.findFirst({where:{id:bookingId,branchId},include:{payments:true}})
    if (!booking) reject(404,'Booking not found.')
    if (!['CONFIRMED','CHECKED_IN'].includes(booking.status)) reject(409,'This stay cannot receive payment.')
    const amount=booking.total-booking.payments.filter(p=>p.status==='CAPTURED').reduce((sum,p)=>sum+p.amount,0)
    if (amount<=0) reject(409,'This stay is already paid.')
    const payment=await tx.payment.create({data:{providerRef:reference('CASH'),provider:'CASH',status:'CAPTURED',bookingId,amount}})
    await audit(tx,'payment.cash.recorded',user.id,branchId,bookingId,{amount})
    await emit(tx,branchId,'payment.changed',booking.id,'HOTEL',booking.userId)
    return payment
  })
}
