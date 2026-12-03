import type { Prisma } from '@prisma/client'
import { db } from '../../../packages/database/client'
import { atomic, expireOrder, idempotent, lock, reference, reject, type Tx } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { checkoutDuration, nowPlus } from '../../../packages/config'
import { orderTransitions } from '../../../packages/types'
import { checkout, taxLine } from '../../../packages/validation'
import { type z } from 'zod'
import { openAt } from './service-windows'
import { earlierInKitchen } from './queue-order'
import { branchAccess, type Actor } from './security'

export const orderDetail = {items:true,invoice:true,kitchen:true,payments:{select:{provider:true,status:true,amount:true}},
  branch:{select:{name:true,slug:true}},tableGuest:{select:{name:true,dining:{select:{table:{select:{label:true}}}}}}} satisfies Prisma.OrderInclude

export async function createOrder(user: Actor, data: z.infer<typeof checkout>, key: string) {
  return atomic(tx=>idempotent(tx,`${user.id}:order:${key}`,data,async()=>{
    const {branchId}=data
    await lock(tx,`branch:${branchId}`)
    const branch = await tx.branch.findFirst({where:{id:branchId,type:'RESTAURANT',published:true,openForOrders:true},include:{serviceHours:true}})
    if (!branch||!openAt(branch.serviceHours?.weekly)) reject(409,'This kitchen is not accepting orders right now.')
    const guest = data.tableGuestId ? await tx.tableGuest.findFirst({where:{id:data.tableGuestId,userId:user.id,
      dining:{closedAt:null,table:{branchId}}}}) : null
    if (data.tableGuestId && !guest) reject(403,'This dining session is unavailable.')
    if (data.parentId) {
      const parent=await tx.order.findFirst({where:{id:data.parentId,branchId,userId:user.id,
        tableGuestId:guest?.id ?? null,mode:data.mode,status:{in:['PLACED','ACCEPTED','PREPARING','READY','SERVED']}}})
      if (!parent) reject(403,'This order cannot accept additional items.')
    }
    const quantities = new Map<string,number>()
    for (const item of data.items) quantities.set(item.itemId,(quantities.get(item.itemId)??0)+item.quantity)
    const menu = await tx.menuItem.findMany({where:{id:{in:[...quantities.keys()]},branchId,active:true}})
    if (menu.length!==quantities.size) reject(409,'One of your selected dishes is unavailable.')
    const byId = new Map(menu.map(item=>[item.id,item]))
    for (const item of menu) {
      if (item.stock-item.reserved < quantities.get(item.id)!) reject(409,`${item.name} has just become unavailable. Please select another item.`)
    }
    const subtotal = data.items.reduce((acc, line)=>acc+byId.get(line.itemId)!.price*line.quantity,0)
    if (subtotal>1000000000) reject(400,'This order exceeds the maximum checkout value.')
    const voucher = data.voucher ? await tx.voucher.findFirst({where:{
      branchId,code:data.voucher.toUpperCase(),remaining:{gt:0},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}],
    }}) : null
    if (data.voucher && (!voucher || !subtotal)) reject(409,'This voucher is unavailable.')
    const discount = Math.min(voucher?.amount ?? 0,subtotal)
    let priced=0
    let allocated=0
    const items = data.items.map(line=>{
      const menuItem=byId.get(line.itemId)!
      priced+=menuItem.price*line.quantity
      const cumulative=subtotal ? Number(BigInt(discount)*BigInt(priced)/BigInt(subtotal)) : 0
      const allocation=cumulative-allocated
      allocated=cumulative
      return {...line,name:menuItem.name,price:menuItem.price,discount:allocation,prepMinutes:menuItem.prepMinutes,
        ...taxLine(menuItem.price,line.quantity,menuItem.taxBps,menuItem.inclusive,allocation)}
    })
    const sum = (field:'net'|'tax'|'total') => items.reduce((acc,line)=>acc+line[field],0)
    const held=data.payment==='ONLINE' && sum('total')>0
    if (held && !onlineConfigured()) reject(503,'Online payments are unavailable. Choose payment at the venue.')
    const order = await tx.order.create({data:{reference:reference('ORD'),branchId,userId:user.id,tableGuestId:guest?.id,
      parentId:data.parentId,mode:data.mode,address:data.address,status:held?'HELD':'PLACED',
      net:sum('net'),tax:sum('tax'),total:sum('total'),discount,commissionBps:branch.commissionBps,
      prepMinutes:Math.max(...items.map(line=>line.prepMinutes)),expiresAt:held?nowPlus(checkoutDuration):null}})
    await tx.orderItem.createMany({data:items.map(line=>({...line,orderId:order.id,branchId}))})
    for (const [itemId,quantity] of quantities) {
      await tx.menuItem.update({where:{id:itemId},data:held?{reserved:{increment:quantity}}:{stock:{decrement:quantity}}})
      await tx.stockMovement.create({data:{itemId,quantity,reference:order.reference,kind:held?'RESERVED':'CONSUMED'}})
    }
    if (voucher) {
      await tx.voucher.update({where:{id:voucher.id},data:{remaining:{decrement:1}}})
      await tx.voucherRedemption.create({data:{orderId:order.id,voucherId:voucher.id,amount:discount}})
    }
    if (!held) await tx.kitchenTicket.create({data:{orderId:order.id,status:'PLACED',createdAt:new Date()}})
    await audit(tx,'order.created',user.id,branchId,order.id)
    if (!order.total) await audit(tx,'order.complimentary',user.id,branchId,order.id,{discount})
    await emit(tx,branchId,'inventory.changed',branchId,'PUBLIC')
    await emit(tx,branchId,'order.changed',order.id,'ORDER',user.id)
    return tx.order.findUniqueOrThrow({where:{id:order.id},include:orderDetail})
  }))
}

export const onlineConfigured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET)

export async function confirmOrder(tx: Tx, orderId: string) {
  const order=await tx.order.findUniqueOrThrow({where:{id:orderId},include:{items:true}})
  for (const item of order.items) {
    await tx.menuItem.update({where:{id:item.itemId},data:{reserved:{decrement:item.quantity},stock:{decrement:item.quantity}}})
    await tx.stockMovement.create({data:{itemId:item.itemId,quantity:item.quantity,reference:order.reference,kind:'CONSUMED'}})
  }
  await tx.kitchenTicket.create({data:{orderId,status:'PLACED',createdAt:new Date()}})
  await tx.order.update({where:{id:orderId},data:{status:'PLACED',expiresAt:null}})
  await emit(tx,order.branchId,'order.changed',order.id,'ORDER',order.userId)
}

export async function updateOrder(user: Actor, branchId: string, orderId: string, status: string) {
  const branch=await db.branch.findFirst({where:{id:branchId}})
  if (!branch) reject(404,'Order not found.')
  const kitchenStatus=['ACCEPTED','PREPARING','READY'].includes(status)
  await branchAccess(user,branchId,kitchenStatus?'kitchen':'order')
  return atomic(async tx=>{
    await lock(tx,`branch:${branchId}`)
    return applyOrderStatus(tx,user.id,branchId,orderId,status)
  })
}

export async function applyOrderStatus(tx:Tx,actorId:string,branchId:string,orderId:string,status:string) {
  const order=await tx.order.findFirst({where:{id:orderId,branchId},include:{user:{select:{name:true}},payments:true,delivery:true,kitchen:{select:{createdAt:true}}}})
  if (!order) reject(404,'Order not found.')
  if (order.status===status) return {id:order.id,status:order.status}
  if (!orderTransitions[order.status]?.includes(status)) reject(409,'This order cannot move to that status.')
  if (status==='PREPARING' && ((await tx.restaurantHours.findUnique({where:{branchId},select:{enforceFifo:true}}))?.enforceFifo??true)) {
    const older=await tx.order.findFirst({where:{branchId,status:{in:['PLACED','ACCEPTED']},...earlierInKitchen(order)},select:{id:true}})
    if(older) reject(409,'Start the oldest waiting order first.')
  }
  if(order.delivery&&((status==='OUT_FOR_DELIVERY'&&order.delivery.status!=='PICKED_UP')||
     (status==='COMPLETED'&&order.delivery.status!=='DELIVERED'))) reject(409,'Update the assigned delivery first.')
  if (status==='CANCELLED') {
    if (order.payments.some(p=>p.status==='CAPTURED')) reject(409,'Captured payments require a refund before cancellation.')
    return expireOrder(tx,order.id,false)
  }
  if (status==='OUT_FOR_DELIVERY' && order.mode!=='DELIVERY') reject(409,'Only delivery orders can be dispatched.')
  if (status==='SERVED' && order.mode!=='DINE_IN') reject(409,'Only dine-in orders can be marked served.')
  if (status==='COMPLETED') {
    if (order.mode==='DELIVERY' && order.status!=='OUT_FOR_DELIVERY') reject(409,'Dispatch the delivery before completing it.')
    const paid = order.payments.filter(p=>p.status==='CAPTURED').reduce((sum,p)=>sum+p.amount,0)
    if (paid<order.total) reject(409,'Record payment before completing this order.')
    await tx.invoice.upsert({where:{orderId},create:{reference:reference('INV'),branchId,orderId,
      net:order.net,tax:order.tax,discount:order.discount,total:order.total,platformFee:Math.round(order.net*order.commissionBps/10000)},update:{}})
    await tx.reward.create({data:{userId:order.userId,source:order.id,points:Math.floor(order.total/10000)}})
    await tx.crmContact.upsert({where:{branchId_userId:{branchId,userId:order.userId}},
      create:{branchId,userId:order.userId,name:order.user.name,completed:1,totalSpent:order.total},
      update:{completed:{increment:1},totalSpent:{increment:order.total}}})
  }
  const updated=await tx.order.update({where:{id:orderId},data:{status,preparingAt:status==='PREPARING'?new Date():undefined}})
  await tx.kitchenTicket.updateMany({where:{orderId},data:{status}})
  await audit(tx,'order.status',actorId,branchId,orderId,{status})
  await emit(tx,branchId,'order.changed',order.id,'ORDER',order.userId)
  return updated
}

export async function recordCash(user: Actor, branchId: string, orderIds: string[], key: string) {
  await branchAccess(user,branchId,'cashier')
  return atomic(tx=>idempotent(tx,`${user.id}:cash:${key}`,{branchId,orderIds},async()=>{
    await lock(tx,`branch:${branchId}`)
    const orders=await tx.order.findMany({where:{id:{in:orderIds},branchId},include:{
      payments:true,tableGuest:{select:{diningId:true}}}})
    if (orders.length!==orderIds.length) reject(404,'One or more orders are unavailable.')
    if (orders.length>1) {
      const diningId=orders[0].tableGuest?.diningId
      if (!diningId || !orders.every(o=>o.tableGuest?.diningId===diningId)) reject(409,'Combined bills must belong to the same dining session.')
      const consents=await tx.billConsent.findMany({where:{orderId:{in:orderIds},revoked:false}})
      if (!orders.every(o=>consents.some(c=>c.orderId===o.id && c.userId===o.userId))) reject(403,'Each guest must authorize their order for combined payment.')
    }
    const receipt=reference('CASH')
    const allocations=[]
    for (const order of orders) {
      if (!['PLACED','ACCEPTED','PREPARING','READY','SERVED','OUT_FOR_DELIVERY'].includes(order.status)) reject(409,'An order cannot receive payment in its current state.')
      if (order.payments.some(p=>p.status==='PENDING')) reject(409,'An online payment is still pending.')
      const amount=order.total-order.payments.filter(p=>p.status==='CAPTURED').reduce((sum,p)=>sum+p.amount,0)
      if (amount<=0) reject(409,'An order is already paid.')
      await tx.payment.create({data:{providerRef:receipt+'-'+order.id,provider:'CASH',status:'CAPTURED',amount,orderId:order.id}})
      allocations.push({orderId:order.id,amount})
      await audit(tx,'payment.cash.recorded',user.id,branchId,order.id,{amount,receipt})
    }
    for (const order of orders) await emit(tx,branchId,'payment.changed',order.id,'ORDER',order.userId)
    return {receipt,allocations}
  }))
}
