import { activityTrend, branchOverview, recentActivitySelection } from './overview'
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { audit } from '../../../packages/observability'
import { emit } from '../../../packages/events'
import { permissions, token } from '../../../packages/auth'
import { email, id, menuInput, name, queryId } from '../../../packages/validation'
import { recordKinds } from '../../../packages/types'
import { minute } from '../../../packages/config'
import { receiptPayments,recordCashRefund } from './refunds'
import { bookingCash, bookingPrivate, setBooking } from './bookings'
import { onlineConfigured, orderDetail, recordCash, updateOrder } from './orders'
import { actor, branchAccess, can, header, parse, platform, type Request } from './security'

const details=z.string().trim().max(1800)
import { queueOrderBy } from './queue-order'

const requestStatuses=['ACKNOWLEDGED','RESOLVED'] as const
const kitchenFields={id:true,reference:true,status:true,mode:true,parentId:true,createdAt:true,prepMinutes:true,items:{select:{id:true,name:true,quantity:true,notes:true,prepMinutes:true}},tableGuest:orderDetail.tableGuest} as const
const waiterRequestInclude={guest:{select:{name:true,dining:{select:{table:{select:{label:true}}}}}}} as const
const requestInclude={guest:{include:{dining:{include:{table:{select:{label:true}}}},orders:{include:{items:true,payments:{select:{amount:true,status:true}}}}}}} as const

@ApiTags('Branch operations')
@Controller('ops')
export class OperationsController {
  @Get('branches')
  async branches(@Req() req:Request) {
    const user=await actor(req)
    const rows=await db.branch.findMany({where:{OR:user.memberships.map(m=>({businessId:m.businessId,...(m.branchId?{id:m.branchId}:{})}))},
      select:{id:true,businessId:true,name:true,slug:true,type:true,city:true,published:true},orderBy:{name:'asc'}})
    return rows.map(row=>{
      const memberships=user.memberships.filter(m=>m.businessId===row.businessId&&(!m.branchId||m.branchId===row.id))
      return {...row,isOwner:memberships.some(m=>m.role==='OWNER'),permissions:[...new Set([
        'attendance',...memberships.flatMap(m=>permissions[m.role]??[]),
      ])]}
    })
  }
  @Get(':branch/overview')
  async overview(@Req() req:Request,@Param('branch') raw:string) {
    const branch = await branchAccess(await actor(req), parse(id,raw), 'manage')
    return branchOverview(branch.id)
  }
  @Get(':branch/orders')
  async orders(@Req() req:Request,@Param('branch') raw:string,@Query('view') view:string) {
    const user=await actor(req), branchId=parse(id,raw)
    await branchAccess(user,branchId,view==='kitchen'?'kitchen':view==='cashier'?'cashier':'order')
    if(view==='kitchen') return db.order.findMany({where:{branchId,status:{in:['PLACED','ACCEPTED','PREPARING','READY']}},
      select:kitchenFields,orderBy:queueOrderBy,take:150})
    return db.order.findMany({where:{branchId,status:{notIn:['HELD','EXPIRED']}},
      include:orderDetail,orderBy:{createdAt:'desc'},take:150})
  }
  @Post(':branch/orders/:id/status')
  async orderStatus(@Req() req:Request,@Param('branch') branch:string,@Param('id') value:string,@Body() body:unknown) {
    const {status}=parse(z.object({status:z.enum(['ACCEPTED','PREPARING','READY','SERVED','OUT_FOR_DELIVERY','COMPLETED','CANCELLED'])}),body)
    return updateOrder(await actor(req),parse(id,branch),parse(id,value),status)
  }
  @Post(':branch/cash')
  async cash(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const {orders}=parse(z.object({orders:z.array(id).min(1).max(20).refine(v=>new Set(v).size===v.length,'Select each order once.')}),body)
    return recordCash(await actor(req),parse(id,raw),orders,parse(queryId,header(req,'idempotency-key')))
  }
  @Get(':branch/menu')
  async menu(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.menuItem.findMany({where:{branchId:branch.id},orderBy:[{category:'asc'},{name:'asc'}]})
  }
  @Post(':branch/menu')
  async menuSave(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    const branch=await branchAccess(user,branchId,'manage')
    if(branch.type!=='RESTAURANT') reject(409,'Menus belong to restaurants.')
    const {itemId,...data}=parse(menuInput.extend({itemId:id.optional()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const old=itemId?await tx.menuItem.findFirst({where:{id:itemId,branchId}}):null
      if(itemId && !old) reject(404,'Menu item not found.')
      if(old && old.reserved>data.stock) reject(409,'Stock cannot fall below the reserved quantity.')
      const item=old?await tx.menuItem.update({where:{id:old.id},data}):await tx.menuItem.create({data:{branchId,...data}})
      if(item.stock!==(old?.stock??0)) await tx.stockMovement.create({data:{itemId:item.id,kind:'ADJUSTED',quantity:item.stock-(old?.stock??0),reference:item.id}})
      await audit(tx,'menu.saved',user.id,branchId,item.id)
      await emit(tx,branchId,'inventory.changed',item.id,'PUBLIC')
      return item
    })
  }
  @Get(':branch/tables')
  async tables(@Req() req:Request,@Param('branch') raw:string) {
    const user=await actor(req), branchId=parse(id,raw)
    const branch=await branchAccess(user,branchId,'waiter')
    return db.diningTable.findMany({where:{branchId,waiterId:can(user,branch,'manage')?undefined:user.id},
      include:{sessions:{where:{closedAt:null},select:{id:true,openedAt:true,_count:{select:{guests:true}}}}},orderBy:{label:'asc'}})
  }
  @Post(':branch/tables')
  async newTable(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    const branch=await branchAccess(user,branchId,'manage')
    if(branch.type!=='RESTAURANT') reject(409,'Tables belong to restaurants.')
    const {label,seats,waiterEmail}=parse(z.object({label:name,seats:z.number().int().min(1).max(40),waiterEmail:email.optional()}),body)
    const waiter=waiterEmail?await db.user.findUnique({where:{email:waiterEmail},include:{memberships:true}}):null
    if(waiterEmail && !waiter?.memberships.some(m=>m.businessId===branch.businessId&&(!m.branchId||m.branchId===branchId)&&m.role==='WAITER'))
      reject(400,'Choose a waiter assigned to this branch.')
    return atomic(async tx=>{
      const row=await tx.diningTable.create({data:{branchId,label,seats,qrCode:token(),waiterId:waiter?.id}})
      await audit(tx,'table.created',user.id,branchId,row.id)
      return row
    })
  }
  @Post(':branch/tables/:id/session')
  async tableSession(@Req() req:Request,@Param('branch') raw:string,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw), tableId=parse(id,value)
    const branch=await branchAccess(user,branchId,'waiter')
    const {open}=parse(z.object({open:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const table=await tx.diningTable.findFirst({where:{id:tableId,branchId,waiterId:can(user,branch,'manage')?undefined:user.id}})
      if(!table) reject(404,'Table not found.')
      const current=await tx.diningSession.findFirst({where:{tableId,closedAt:null}})
      if(open&&current) return current
      if(!open&&!current) return {closed:true}
      if(open) {
        const now=new Date()
        const reserved=await tx.diningReservation.findFirst({where:{tableId,status:'CONFIRMED',endsAt:{gt:now},
          startsAt:{lt:new Date(now.getTime()+90*minute)}},select:{id:true}})
        if(reserved) reject(409,'This table has an upcoming reservation. Seat the reservation or choose another table.')
        const row=await tx.diningSession.create({data:{tableId}})
        await audit(tx,'table.opened',user.id,branchId,row.id)
        await emit(tx,branchId,'table.changed',tableId,'PUBLIC')
        return row
      }
      if (await tx.order.count({where:{tableGuest:{diningId:current!.id},status:{notIn:['COMPLETED','CANCELLED','EXPIRED']}}})) {
        reject(409,'Complete or cancel all table orders before closing the session.')
      }
      const row=await tx.diningSession.update({where:{id:current!.id},data:{closedAt:new Date()}})
      const reservation=await tx.diningReservation.findUnique({where:{sessionId:row.id},select:{id:true,userId:true}})
      if(reservation) {
        await tx.diningReservation.update({where:{id:reservation.id},data:{status:'COMPLETED'}})
        await audit(tx,'reservation.completed',user.id,branchId,reservation.id)
        await emit(tx,branchId,'reservation.changed',reservation.id,'OPERATIONS',reservation.userId)
      }
      await audit(tx,'table.closed',user.id,branchId,row.id)
      await emit(tx,branchId,'table.changed',tableId,'PUBLIC')
      return row
    })
  }
  @Get(':branch/requests')
  async requests(@Req() req:Request,@Param('branch') raw:string,@Query('view') view:string) {
    const user=await actor(req), branchId=parse(id,raw)
    const cash=view==='cashier'
    const branch=await branchAccess(user,branchId,cash?'cashier':'waiter')
    const managerial=can(user,branch,'manage')
    return db.waiterRequest.findMany({where:{guest:{dining:{table:{branchId},closedAt:null}},kind:cash?'BILL':{not:'BILL'},
      assignedId:cash||managerial?undefined:user.id},
      include:cash?requestInclude:waiterRequestInclude,orderBy:{createdAt:'desc'},take:100})
  }
  @Post(':branch/requests/:id')
  async request(@Req() req:Request,@Param('branch') raw:string,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw), requestId=parse(id,value)
    const {status}=parse(z.object({status:z.enum(requestStatuses)}),body)
    const branch=await db.branch.findUnique({where:{id:branchId}})
    if(!branch || (!can(user,branch,'waiter') && !can(user,branch,'cashier'))) reject(403,'You do not have access to these requests.')
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const request=await tx.waiterRequest.findFirst({where:{id:requestId,guest:{dining:{closedAt:null,table:{branchId}}}},include:{guest:{select:{userId:true}}}})
      if(!request) reject(404,'Request not found.')
      const cash=request.kind==='BILL'
      if(!can(user,branch,cash?'cashier':'waiter') || (!cash&&!can(user,branch,'manage')&&request.assignedId!==user.id))
        reject(403,'This request is assigned to another role or waiter.')
      if(request.status===status) return {id:request.id,status:request.status}
      if((request.status==='NEW'&&status!=='ACKNOWLEDGED')||(request.status==='ACKNOWLEDGED'&&status!=='RESOLVED')||request.status==='RESOLVED')
        reject(409,'This request cannot move to that status.')
      const row=await tx.waiterRequest.update({where:{id:requestId},data:{status}})
      await audit(tx,'waiter.status',user.id,branchId,requestId,{status})
      await emit(tx,branchId,'assistance.changed',row.id,cash?'CASHIER':'WAITER',request.guest.userId,row.assignedId)
      return row
    })
  }
  @Get(':branch/bookings')
  async bookings(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'hotel')
    return db.booking.findMany({where:{branchId:branch.id,status:{notIn:['HELD','EXPIRED']}},include:{...bookingPrivate,user:{select:{name:true}}},orderBy:{arrival:'desc'},take:120})
  }
  @Post(':branch/bookings/:id/status')
  async bookingStatus(@Req() req:Request,@Param('branch') raw:string,@Param('id') value:string,@Body() body:unknown) {
    const {status}=parse(z.object({status:z.enum(['CHECKED_IN','CHECKED_OUT','CANCELLED'])}),body)
    return setBooking(await actor(req),parse(id,raw),parse(id,value),status)
  }
  @Post(':branch/bookings/:id/cash')
  async stayCash(@Req() req:Request,@Param('branch') raw:string,@Param('id') value:string) {
    return bookingCash(await actor(req),parse(id,raw),parse(id,value))
  }
  @Get(':branch/rooms')
  async rooms(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.roomType.findMany({where:{branchId:branch.id},include:{rooms:true},orderBy:{rate:'asc'}})
  }
  @Post(':branch/rooms')
  async room(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    const branch=await branchAccess(user,branchId,'manage')
    if(branch.type!=='HOTEL') reject(409,'Rooms belong to hotels.')
    const {number,...input}=parse(z.object({name,description:details,number:z.string().trim().min(1).max(20),
      rate:z.number().int().min(100).max(50000000),maxGuests:z.number().int().min(1).max(12),airConditioned:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const type=await tx.roomType.upsert({where:{branchId_name:{branchId,name:input.name}},create:{...input,branchId},update:input})
      const room=await tx.room.create({data:{typeId:type.id,branchId,number}})
      await audit(tx,'room.created',user.id,branchId,room.id)
      await emit(tx,branchId,'rooms.changed',branchId,'PUBLIC')
      return room
    })
  }
  @Get(':branch/payments')
  async payments(@Req() req:Request,@Param('branch') raw:string) {
    return receiptPayments(await actor(req),parse(id,raw))
  }
  @Post(':branch/payments/:id/refund')
  async refund(@Req() req:Request,@Param('branch') raw:string,@Param('id') paymentId:string,@Body() body:unknown) {
    const {amount,reason}=parse(z.object({amount:z.number().int().positive().max(1000000000),reason:z.string().trim().min(5).max(300)}),body)
    return recordCashRefund(await actor(req),parse(id,raw),parse(id,paymentId),amount,reason,parse(queryId,header(req,'idempotency-key')))
  }
  @Get(':branch/report')
  async report(@Req() req:Request,@Param('branch') raw:string,@Query('month') rawMonth:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'reports')
    const month=parse(z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),rawMonth)
    const start=new Date(month+'-01T00:00:00+05:30')
    const [year,m]=month.split('-').map(Number)
    const end=new Date(Date.UTC(year,m,1)-330*60000)
    const date={gte:start,lt:end}
    return db.$transaction(async tx=>{
      const invoices=await tx.invoice.aggregate({where:{branchId:branch.id,createdAt:date},_sum:{net:true,tax:true,discount:true,total:true},_count:true})
      const payments=await tx.payment.groupBy({by:['status'],where:{OR:[{order:{branchId:branch.id}},{booking:{branchId:branch.id}}],createdAt:date},_sum:{amount:true}})
      const refunds=await tx.refund.aggregate({where:{createdAt:date,payment:{OR:[{order:{branchId:branch.id}},{booking:{branchId:branch.id}}]}},_sum:{amount:true}})
      const expenses=await tx.businessRecord.aggregate({where:{branchId:branch.id,kind:'EXPENSE',status:'CLOSED',createdAt:date},_sum:{amount:true}})
      const recent=await tx.invoice.findMany({where:{branchId:branch.id,createdAt:date},orderBy:{createdAt:'desc'},take:150})
      return {invoices,payments,refunds,expenses,recent,month}
    },{isolationLevel:'RepeatableRead'})
  }
  @Get(':branch/crm')
  async crm(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.crmContact.findMany({where:{branchId:branch.id},orderBy:{updatedAt:'desc'},take:100})
  }
  @Get(':branch/records')
  async records(@Req() req:Request,@Param('branch') raw:string,@Query('kind') value:string) {
    const kind=parse(z.enum(recordKinds),value)
    const branch=await branchAccess(await actor(req),parse(id,raw),kind==='EXPENSE'?'reports':'manage')
    return db.businessRecord.findMany({where:{branchId:branch.id,kind},orderBy:{updatedAt:'desc'},take:100})
  }
  @Post(':branch/records')
  async saveRecord(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    const {recordId,...data}=parse(z.object({recordId:id.optional(),kind:z.enum(recordKinds),title:name,notes:details,
      amount:z.number().int().min(0).max(500000000).optional(),status:z.enum(['OPEN','IN_PROGRESS','CLOSED'])}),body)
    await branchAccess(user,branchId,data.kind==='EXPENSE'?'reports':'manage')
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      if(recordId && !await tx.businessRecord.findFirst({where:{id:recordId,branchId,kind:data.kind}})) reject(404,'Record not found.')
      const record=recordId?await tx.businessRecord.update({where:{id:recordId},data}):await tx.businessRecord.create({data:{branchId,...data}})
      if(record.kind==='LEAD'&&recordId) {
        const inquiry=await tx.eventInquiry.findUnique({where:{leadId:recordId},select:{id:true,userId:true}})
        if(inquiry) await emit(tx,branchId,'event.inquiry.changed',inquiry.id,'OPERATIONS',inquiry.userId)
      }
      await audit(tx,'record.saved',user.id,branchId,record.id,{kind:data.kind})
      return record
    })
  }
  @Get(':branch/tickets')
  async tickets(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'support')
    return db.supportTicket.findMany({where:{branchId:branch.id},include:{user:{select:{name:true}},messages:{orderBy:{createdAt:'asc'}}},orderBy:{createdAt:'desc'},take:100})
  }
  @Post(':branch/tickets/:id')
  async ticket(@Req() req:Request,@Param('branch') raw:string,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw), ticketId=parse(id,value)
    await branchAccess(user,branchId,'support')
    const data=parse(z.object({reply:z.string().trim().min(5).max(1800).optional(),resolve:z.boolean().optional()}).refine(v=>v.reply||v.resolve,'Enter a reply or resolve this ticket.'),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const row=await tx.supportTicket.findFirst({where:{id:ticketId,branchId}})
      if(!row) reject(404,'Support ticket not found.')
      if(data.reply) await tx.ticketMessage.create({data:{ticketId,authorId:user.id,body:data.reply}})
      if(data.resolve) await tx.supportTicket.update({where:{id:ticketId},data:{status:'RESOLVED'}})
      await audit(tx,'support.updated',user.id,branchId,ticketId)
      await emit(tx,branchId,'support.changed',ticketId,'SUPPORT',row.userId)
      return {ok:true}
    })
  }
  @Get(':branch/vouchers')
  async vouchers(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.voucher.findMany({where:{branchId:branch.id},orderBy:{code:'asc'}})
  }
  @Post(':branch/vouchers')
  async voucher(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req),branchId=parse(id,raw)
    await branchAccess(user,branchId,'manage')
    const data=parse(z.object({code:z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,30}$/),amount:z.number().int().positive().max(10000000),
      remaining:z.number().int().min(1).max(100000),expiresAt:z.iso.datetime().optional()}),body)
    return atomic(async tx=>{
      const row=await tx.voucher.create({data:{...data,branchId,expiresAt:data.expiresAt?new Date(data.expiresAt):undefined}})
      await audit(tx,'voucher.created',user.id,branchId,row.id)
      return row
    })
  }
  @Get(':branch/settings')
  async settings(@Req() req:Request,@Param('branch') raw:string) {
    return branchAccess(await actor(req),parse(id,raw),'manage')
  }
  @Post(':branch/settings')
  async settingsSave(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    await branchAccess(user,branchId,'manage')
    const data=parse(z.object({name,category:name,description:z.string().trim().min(15).max(650),openForOrders:z.boolean(),autoFeedbackTicket:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const row=await tx.branch.update({where:{id:branchId},data})
      await audit(tx,'listing.changed',user.id,branchId,row.id)
      await emit(tx,branchId,'listing.changed',row.id,'PUBLIC')
      return row
    })
  }
  @Get(':branch/staff')
  async staff(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.membership.findMany({where:{businessId:branch.businessId,OR:[{branchId:branch.id},{branchId:null}]},
      select:{id:true,role:true,user:{select:{name:true,email:true}}}})
  }
  @Post(':branch/staff')
  async staffAdd(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req), branchId=parse(id,raw)
    const branch=await branchAccess(user,branchId,'manage')
    const data=parse(z.object({email,role:z.enum(['CHEF','WAITER','CASHIER','RECEPTION','SUPPORT','ACCOUNTANT'])}),body)
    const staff=await db.user.findUnique({where:{email:data.email}})
    if(!staff) reject(404,'Ask the staff member to register an account first.')
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const exists=await tx.membership.findFirst({where:{userId:staff.id,businessId:branch.businessId,branchId,role:data.role}})
      if(exists) return exists
      const row=await tx.membership.create({data:{userId:staff.id,businessId:branch.businessId,branchId,role:data.role}})
      await audit(tx,'staff.assigned',user.id,branchId,row.id,{role:data.role})
      return row
    })
  }
}

@ApiTags('Platform')
@Controller('platform')
export class PlatformController {
  @Get('admin')
  async admin(@Req() req:Request) {
    platform(await actor(req),'ADMIN')
    const [branches,users,activeOrders,bookings,reviewPayments,publishedVenues,invoices,trend,activity]=await Promise.all([
      db.branch.findMany({select:{id:true,name:true,type:true,city:true,published:true},orderBy:{name:'asc'},take:150}),
      db.user.count({where:{email:{not:null}}}),db.order.count({where:{status:{notIn:['EXPIRED','CANCELLED']}}}),db.booking.count({where:{status:{in:['CONFIRMED','CHECKED_IN','CHECKED_OUT']}}}),
      db.payment.count({where:{status:'REVIEW_REQUIRED'}}),
      db.branch.count({where:{published:true}}),
      db.invoice.aggregate({_sum:{total:true,platformFee:true}}),
      activityTrend(),
      db.auditEvent.findMany({select:recentActivitySelection,orderBy:{createdAt:'desc'},take:12}),
    ])
    return {branches,users,activeOrders,bookings,reviewPayments,publishedVenues,invoiced:invoices._sum.total??0,platformFees:invoices._sum.platformFee??0,trend,activity}
  }
  @Post('admin/listings/:id')
  async publish(@Req() req:Request,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req)
    platform(user,'ADMIN')
    const branchId=parse(id,value)
    const data=parse(z.object({published:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${branchId}`)
      const application=await tx.venueApplication.findUnique({where:{branchId},select:{status:true}})
      if(data.published&&application&&application.status!=='APPROVED') reject(409,'Approve the venue application before publishing.')
      const row=await tx.branch.update({where:{id:branchId},data})
      await audit(tx,'listing.moderated',user.id,branchId,row.id,data)
      await emit(tx,branchId,'listing.changed',row.id,'PUBLIC')
      return {id:row.id,published:row.published}
    })
  }
  @Post('admin/branding')
  async branding(@Req() req:Request,@Body() body:unknown) {
    const user=await actor(req)
    platform(user,'ADMIN')
    const data=parse(z.object({name,accent:z.string().regex(/^#[a-fA-F0-9]{6}$/)}),body)
    return atomic(async tx=>{
      const row=await tx.branding.upsert({where:{key:'primary'},create:{key:'primary',...data},update:data})
      await audit(tx,'branding.updated',user.id)
      return row
    })
  }
  @Get('developer')
  async developer(@Req() req:Request) {
    platform(await actor(req),'ADMIN','DEVELOPER')
    const start=performance.now()
    await db.$queryRaw`SELECT 1`
    const databaseMs=Math.round(performance.now()-start)
    const [worker,outbox,ledger,auditEvents,incidents]=await Promise.all([db.workerHeartbeat.findUnique({where:{key:'maintenance'}}),
      db.outboxEvent.count(),db.payment.count({where:{status:'REVIEW_REQUIRED'}}),
      db.auditEvent.findMany({select:{id:true,action:true,branchId:true,createdAt:true},orderBy:{createdAt:'desc'},take:45}),
      db.businessRecord.findMany({where:{kind:'INCIDENT'},select:{id:true,title:true,status:true,updatedAt:true},orderBy:{updatedAt:'desc'},take:20})])
    return {databaseMs,worker,outbox,ledger,auditEvents,incidents,onlinePayments:onlineConfigured()}
  }
  @Post('developer/database/delete')
  async forbiddenDelete(@Req() req:Request) {
    const user=await actor(req)
    platform(user,'DEVELOPER','ADMIN')
    await audit(db,'developer.delete.denied',user.id)
    reject(403,'Database deletions are blocked from the developer console.')
  }
}
