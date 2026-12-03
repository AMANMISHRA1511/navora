import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reference, reject } from '../../../packages/database/transactions'
import { hashPassword, token } from '../../../packages/auth'
import { audit } from '../../../packages/observability'
import { emit } from '../../../packages/events'
import { defaultBrand } from '../../../packages/config/brand'
import { minute, nowPlus } from '../../../packages/config'
import { checkout, dates, email, id, name, queryId, roomRequest, secret, username } from '../../../packages/validation'
import { availability, bookingPrivate, createBooking } from './bookings'
import { createOrder, onlineConfigured, orderDetail } from './orders'
import { reconcile, startPayment } from './payments'
import { applicationInput, requireHotelDetails } from './verification.controller'
import { wifiFields } from './venue-guest.controller'
import { actor, cookie, createSession, header, parse, publicUser, sessionForRequest, shopHost, optionalBranch, signIn, throttle, type Request } from './security'

type Reply = {header: (name:string,value:string)=>void}
const authInput=z.object({email,password:secret})
const message=z.string().trim().min(5).max(1800)
const codeSchema=z.string().regex(/^[\w-]{43}$/)

const publicBranch = {id:true,slug:true,name:true,type:true,city:true,locality:true,address:true,category:true,
  description:true,image:true,featured:true,openForOrders:true,reservationsEnabled:true} as const

@ApiTags('Marketplace and customer')
@Controller()
export class PublicController {
  @Get('health')
  async health() {
    await db.$queryRaw`SELECT 1`
    return {status:'ok',database:'reachable',onlinePayments:onlineConfigured()}
  }
  @Get('brand')
  async brand() {
    return await db.branding.findUnique({where:{key:'primary'}}) ?? defaultBrand
  }
  @Get('listings')
  async listings(@Query() query: unknown) {
    const q=parse(z.object({q:z.string().trim().max(100).optional(),city:z.string().trim().max(70).optional(),
      type:z.enum(['RESTAURANT','HOTEL']).optional(),limit:z.coerce.number().int().min(1).max(80).default(40),
      page:z.coerce.number().int().min(1).max(10000).default(1),featured:z.literal('true').optional(),reservations:z.literal('true').optional()}),query)
    return db.branch.findMany({where:{published:true,type:q.type,featured:q.featured?true:undefined,reservationsEnabled:q.reservations?true:undefined,
      city:q.city?{contains:q.city,mode:'insensitive'}:undefined,OR:q.q?['name','city','category','locality'].map(field=>({[field]:{contains:q.q,mode:'insensitive'}})):undefined},
      select:{...publicBranch,roomTypes:{orderBy:{rate:'asc'},take:1,select:{rate:true}}},
      orderBy:[{sortOrder:'asc'},{name:'asc'},{id:'asc'}],take:q.limit,skip:(q.page-1)*q.limit})
  }
  @Get('listings/:slug')
  async listing(@Param('slug') slug: string) {
    const branch=await db.branch.findFirst({where:{slug,published:true},select:{...publicBranch,
      menuItems:{where:{active:true},select:{id:true,name:true,category:true,description:true,price:true,taxBps:true,inclusive:true,stock:true,reserved:true,prepMinutes:true},orderBy:{category:'asc'}},
      application:{select:{status:true,amenities:true,roomCount:true,checkIn:true,checkOut:true,website:true}},
      roomTypes:{orderBy:{rate:'asc'}},reviews:{where:{published:true},orderBy:{createdAt:'desc'},take:30,
        select:{id:true,rating:true,body:true,createdAt:true,user:{select:{name:true}}}}}})
    if (!branch) reject(404,'Listing not found.')
    const {application,...listing}=branch
    return {...listing,property:application?.status==='APPROVED'?{amenities:application.amenities,roomCount:application.roomCount,checkIn:application.checkIn,checkOut:application.checkOut,website:application.website}:null,
      menuItems:branch.menuItems.map(({stock,reserved,...item})=>({...item,available:branch.openForOrders && stock>reserved}))}
  }
  @Get('listings/:branch/availability')
  roomAvailability(@Param('branch') branch: string,@Query() query: unknown) {
    const input=parse(dates,query)
    return availability(parse(id,branch),input.arrival,input.departure)
  }
  @Get('auth/me')
  async me(@Req() req: Request) {
    const session=await sessionForRequest(req)
    return session ? publicUser(session.user) : null
  }
  @Post('auth/register')
  async register(@Req() req: Request,@Body() body: unknown,@Res({passthrough:true}) res: Reply) {
    throttle('register:'+req.ip,20)
    const data=parse(authInput.extend({name}),body)
    const user=await db.user.create({data:{name:data.name,email:data.email,passwordHash:await hashPassword(data.password)}})
    res.header('Set-Cookie',cookie(await createSession(user.id,shopHost(req))))
    await audit(db,'auth.registered',user.id)
    return {id:user.id,name:user.name}
  }
  @Post('auth/guest')
  async guest(@Req() req: Request,@Body() body: unknown,@Res({passthrough:true}) res: Reply) {
    const current=await sessionForRequest(req)
    if(current) return publicUser(current.user)
    throttle('guest:'+req.ip,35)
    const data=parse(z.object({name}),body)
    const user=await db.user.create({data:{name:data.name}})
    res.header('Set-Cookie',cookie(await createSession(user.id,shopHost(req))))
    return {id:user.id,name:user.name}
  }
  @Post('auth/login')
  async login(@Req() req: Request,@Body() body: unknown,@Res({passthrough:true}) res: Reply) {
    const {password,...identifier}=parse(z.union([authInput,z.object({username,password:secret})]),body)
    throttle('login:'+req.ip,50)
    throttle('login:account:'+('email' in identifier?identifier.email:identifier.username),12)
    const {user,key}=await signIn(identifier,password,shopHost(req))
    res.header('Set-Cookie',cookie(key))
    return {id:user.id,name:user.name,mustChangePassword:user.mustChangePassword}
  }
  @Post('auth/logout')
  async logout(@Req() req: Request,@Res({passthrough:true}) res: Reply) {
    const session=await sessionForRequest(req)
    if(session) await db.authSession.deleteMany({where:{id:session.id}})
    res.header('Set-Cookie',cookie('',0))
    return {ok:true}
  }
  @Get('auth/sessions')
  async sessions(@Req() req: Request) {
    const user=await actor(req)
    return db.authSession.findMany({where:{userId:user.id,expiresAt:{gt:new Date()}},select:{id:true,createdAt:true,expiresAt:true},orderBy:{createdAt:'desc'}})
  }
  @Post('auth/sessions/:id/revoke')
  async revoke(@Req() req: Request,@Param('id') sessionId: string) {
    const user=await actor(req)
    await db.authSession.deleteMany({where:{id:parse(id,sessionId),userId:user.id}})
    return {ok:true}
  }
  @Get('me/favorites')
  async favorites(@Req() req: Request) {
    const user=await actor(req)
    return (await db.favorite.findMany({where:{userId:user.id,branch:{published:true}},orderBy:{createdAt:'desc'},select:{branch:{select:publicBranch}}})).map(x=>x.branch)
  }
  @Post('me/favorites/:branch')
  async favorite(@Req() req:Request,@Param('branch') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const branchId=parse(id,value)
    const {saved}=parse(z.object({saved:z.boolean()}),body)
    if(!await db.branch.findFirst({where:{id:branchId,published:true}})) reject(404,'Listing not found.')
    if(saved) await db.favorite.upsert({where:{userId_branchId:{userId:user.id,branchId}},create:{userId:user.id,branchId},update:{}})
    else await db.favorite.deleteMany({where:{userId:user.id,branchId}})
    return {saved}
  }
  @Get('tables/:code')
  async table(@Param('code') code:string) {
    const row=await db.diningTable.findFirst({where:{qrCode:parse(codeSchema,code),branch:{published:true}},select:{
      label:true,branch:{select:{name:true,slug:true,guestAccess:{select:wifiFields}}},sessions:{where:{closedAt:null},take:1,select:{id:true}}}})
    if(!row) reject(404,'Table link not found.')
    return {label:row.label,branch:row.branch,open:Boolean(row.sessions.length)}
  }
  @Post('tables/:code/join')
  async join(@Req() req:Request,@Param('code') code:string,@Body() body:unknown) {
    const user=await actor(req)
    const {displayName}=parse(z.object({displayName:name.optional()}),body)
    const table=await db.diningTable.findFirst({where:{qrCode:parse(codeSchema,code),branch:{published:true}}})
    if(!table) reject(404,'Table link not found.')
    return atomic(async tx=>{
      await lock(tx,`branch:${table.branchId}`)
      const dining=await tx.diningSession.findFirst({where:{tableId:table.id,closedAt:null}})
      if(!dining) reject(409,'Ask your waiter to open a dining session for this table.')
      const guest=await tx.tableGuest.upsert({where:{diningId_userId:{diningId:dining.id,userId:user.id}},create:{diningId:dining.id,userId:user.id,name:displayName??user.name},update:{}})
      const branch=await tx.branch.findUniqueOrThrow({where:{id:table.branchId},select:{slug:true}})
      return {id:guest.id,name:guest.name,slug:branch.slug}
    })
  }
  @Get('me/dining/:id')
  async dining(@Req() req:Request,@Param('id') value:string) {
    const user=await actor(req)
    const guest=await db.tableGuest.findFirst({where:{id:parse(id,value),userId:user.id,dining:{closedAt:null}},
      include:{dining:{include:{table:{select:{label:true,branchId:true}}}},requests:{orderBy:{createdAt:'desc'}},orders:{include:orderDetail,orderBy:{createdAt:'desc'}}}})
    if(!guest) reject(404,'Dining session is unavailable.')
    return guest
  }
  @Post('me/dining/:id/requests')
  async request(@Req() req:Request,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const {kind}=parse(z.object({kind:z.enum(['WATER','ASSISTANCE','BILL'])}),body)
    const guest=await db.tableGuest.findFirst({where:{id:parse(id,value),userId:user.id,dining:{closedAt:null}},include:{dining:{include:{table:true}}}})
    if(!guest) reject(404,'Dining session is unavailable.')
    const table=guest.dining.table
    return atomic(async tx=>{
      await lock(tx,`branch:${table.branchId}`)
      if(await tx.diningSession.count({where:{id:guest.diningId,closedAt:null}})===0) reject(409,'This dining session has closed.')
      const existing=await tx.waiterRequest.findFirst({where:{guestId:guest.id,kind,status:{in:['NEW','ACKNOWLEDGED']}}})
      if(existing) return existing
      if(kind==='BILL' && !await tx.order.count({where:{tableGuestId:guest.id,status:{notIn:['HELD','EXPIRED','CANCELLED']}}})) reject(409,'Place an order before requesting the bill.')
      const request=await tx.waiterRequest.create({data:{guestId:guest.id,kind,assignedId:kind==='BILL'?null:table.waiterId}})
      await audit(tx,'waiter.requested',user.id,table.branchId,request.id,{kind})
      await emit(tx,table.branchId,'assistance.changed',request.id,kind==='BILL'?'CASHIER':'WAITER',user.id,request.assignedId)
      return request
    })
  }
  @Post('orders')
  async order(@Req() req:Request,@Body() body:unknown) {
    return createOrder(await actor(req),parse(checkout,body),parse(queryId,header(req,'idempotency-key')))
  }
  @Get('orders')
  async orders(@Req() req:Request,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    return db.order.findMany({where:{userId:user.id,branchId:optionalBranch(branch)},include:orderDetail,orderBy:{createdAt:'desc'},take:100})
  }
  @Get('orders/:id')
  async oneOrder(@Req() req:Request,@Param('id') value:string,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    const order=await db.order.findFirst({where:{id:parse(id,value),userId:user.id,branchId:optionalBranch(branch)},include:orderDetail})
    if(!order) reject(404,'Order not found.')
    return order
  }
  @Post('orders/:id/bill-consent')
  async consent(@Req() req:Request,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const order=await db.order.findFirst({where:{id:parse(id,value),userId:user.id,tableGuest:{dining:{closedAt:null}}}})
    if(!order) reject(404,'Dining order not found.')
    const {authorized}=parse(z.object({authorized:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,`branch:${order.branchId}`)
      const consent=await tx.billConsent.upsert({where:{orderId:order.id},create:{orderId:order.id,userId:user.id,revoked:!authorized},update:{revoked:!authorized}})
      await audit(tx,'bill.consent',user.id,order.branchId,order.id,{authorized})
      return consent
    })
  }
  @Post('bookings')
  async book(@Req() req:Request,@Body() body:unknown) {
    return createBooking(await actor(req),parse(roomRequest,body),parse(queryId,header(req,'idempotency-key')))
  }
  @Get('bookings')
  async bookings(@Req() req:Request,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    return db.booking.findMany({where:{userId:user.id,branchId:optionalBranch(branch)},include:bookingPrivate,orderBy:{createdAt:'desc'},take:100})
  }
  @Get('bookings/:id')
  async oneBooking(@Req() req:Request,@Param('id') value:string,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    const booking=await db.booking.findFirst({where:{id:parse(id,value),userId:user.id,branchId:optionalBranch(branch)},include:bookingPrivate})
    if(!booking) reject(404,'Booking not found.')
    return booking
  }
  @Get('guest/:code')
  async guestPortal(@Req() req:Request,@Param('code') code:string) {
    const user=await actor(req)
    const row=await db.booking.findFirst({where:{userId:user.id,guestCode:parse(codeSchema,code),status:'CHECKED_IN'},include:bookingPrivate})
    if(!row) reject(404,'Guest access has expired or is unavailable.')
    return row
  }
  @Post('payment/:type/:id')
  async pay(@Req() req:Request,@Param('type') type:string,@Param('id') value:string,@Query('branchId') branch:unknown) {
    return startPayment((await actor(req)).id,parse(z.enum(['order','booking']),type),parse(id,value),optionalBranch(branch))
  }
  @Post('webhooks/razorpay')
  webhook(@Req() req:Request) {
    return reconcile(req.rawBody,header(req,'x-razorpay-signature'))
  }
  @Post('reviews')
  async review(@Req() req:Request,@Body() body:unknown) {
    const user=await actor(req)
    const input=parse(z.object({type:z.enum(['order','booking']),sourceId:id,rating:z.number().int().min(1).max(5),body:message}),body)
    const {sourceId,rating}=input
    const source=input.type==='order'?await db.order.findFirst({where:{id:sourceId,userId:user.id,status:'COMPLETED'}}):
      await db.booking.findFirst({where:{id:sourceId,userId:user.id,status:'CHECKED_OUT'}})
    if(!source) reject(403,'Only completed visits can be reviewed.')
    return atomic(async tx=>{
      const branch=await tx.branch.findUniqueOrThrow({where:{id:source.branchId}})
      const review=await tx.review.create({data:{branchId:branch.id,userId:user.id,sourceId,rating,body:input.body}})
      if(rating<=2) {
        if(branch.autoFeedbackTicket) await tx.supportTicket.create({data:{branchId:branch.id,userId:user.id,reference:reference('SUP'),
          subject:'Low-rating review',body:input.body,dueAt:nowPlus(60*minute)}})
        await emit(tx,branch.id,'feedback.received',review.id,'SUPPORT',user.id)
      }
      await emit(tx,branch.id,'reviews.changed',review.id,'PUBLIC')
      return review
    })
  }
  @Get('me/tickets')
  async tickets(@Req() req:Request) {
    const user=await actor(req)
    return db.supportTicket.findMany({where:{userId:user.id},include:{branch:{select:{name:true}},messages:{orderBy:{createdAt:'asc'}}},orderBy:{createdAt:'desc'},take:100})
  }
  @Post('me/tickets')
  async ticket(@Req() req:Request,@Body() body:unknown) {
    const user=await actor(req)
    const data=parse(z.object({branchId:id,subject:name,body:message}),body)
    if(!await db.branch.findFirst({where:{id:data.branchId,published:true}})) reject(404,'Listing not found.')
    return atomic(async tx=>{
      const ticket=await tx.supportTicket.create({data:{...data,userId:user.id,reference:reference('SUP'),dueAt:nowPlus(24*60*minute)}})
      await emit(tx,data.branchId,'support.changed',ticket.id,'SUPPORT',user.id)
      return ticket
    })
  }
  @Post('me/tickets/:id/messages')
  async ticketMessage(@Req() req:Request,@Param('id') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const data=parse(z.object({body:message}),body)
    return atomic(async tx=>{
      const ticket=await tx.supportTicket.findFirst({where:{id:parse(id,value),userId:user.id,status:{not:'RESOLVED'}}})
      if(!ticket) reject(404,'Open ticket not found.')
      const result=await tx.ticketMessage.create({data:{...data,ticketId:ticket.id,authorId:user.id}})
      await emit(tx,ticket.branchId,'support.changed',ticket.id,'SUPPORT',user.id)
      return result
    })
  }
  @Get('me/rewards')
  async rewards(@Req() req:Request) {
    const user=await actor(req)
    return db.reward.findMany({where:{userId:user.id},orderBy:{createdAt:'desc'},take:100})
  }
  @Post('businesses')
  async business(@Req() req:Request,@Body() body:unknown) {
    const user=await actor(req)
    if(!user.email&&!user.managedOwner) reject(403,'Create an account to register a business.')
    const {application,createWebsite,...input}=parse(z.object({name,city:name,locality:name,address:name,category:name,type:z.enum(['RESTAURANT','HOTEL']),
      description:z.string().trim().min(15).max(600),application:applicationInput.optional(),createWebsite:z.boolean().default(false)}),body)
    if(application) requireHotelDetails(input.type,application)
    const base=input.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'venue'
    return atomic(async tx=>{
      const business=await tx.business.create({data:{name:input.name,memberships:{create:{userId:user.id,role:'OWNER'}}}})
      const branch=await tx.branch.create({data:{...input,businessId:business.id,slug:base+'-'+token().slice(0,6).toLowerCase().replace(/_/g,'x'),
        image:input.type==='HOTEL'?'/images/lake.jpg':'/images/table.jpg',application:application?{create:application}:undefined,venueSite:createWebsite?{create:{}}:undefined}})
      await audit(tx,'business.registered',user.id,branch.id,business.id)
      return {business,branch}
    })
  }
}
