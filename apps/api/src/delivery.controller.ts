import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { id } from '../../../packages/validation'
import { applyOrderStatus } from './orders'
import { actor, branchAccess, can, ownerAccess, parse, platform, type Request } from './security'

const jobOrder={id:true,reference:true,address:true,status:true,total:true,createdAt:true,branchId:true,
  branch:{select:{name:true,address:true}},items:{select:{name:true,quantity:true}}} as const
const documents={id:true,kind:true,filename:true} as const
const captainFields={id:true,status:true,phone:true,vehicle:true,user:{select:{name:true,username:true,id:true}}} as const

@Controller()
export class DeliveryController {
  @Get('ops/:branch/delivery')
  async dispatch(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    if(branch.type!=='RESTAURANT') reject(400,'Dispatch is available for restaurants.')
    const [captains,accounts,orders,files]=await Promise.all([
      db.deliveryCaptain.findMany({where:{branchId:branch.id},select:captainFields,orderBy:{user:{name:'asc'}},take:150}),
      db.user.findMany({where:{managedBranchId:branch.id,memberships:{some:{branchId:branch.id,role:'DELIVERY_CAPTAIN'}}},
        select:{id:true,name:true,username:true},orderBy:{name:'asc'},take:150}),
      db.order.findMany({where:{branchId:branch.id,mode:'DELIVERY',status:{in:['PLACED','ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY','COMPLETED']}},
        select:{...jobOrder,delivery:{select:{captainId:true,fee:true,status:true,deliveredAt:true}}},
        orderBy:{createdAt:'desc'},take:100}),
      db.verificationDocument.findMany({where:{branchId:branch.id,scope:{startsWith:'captain:'}},select:{...documents,scope:true}}),
    ])
    return {captains:captains.map(captain=>({...captain,documents:files.filter(file=>file.scope==='captain:'+captain.id)})),accounts,orders}
  }

  @Post('ops/:branch/delivery/captains')
  async create(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const owner=await actor(req)
    const branch=await ownerAccess(owner,parse(id,raw))
    if(branch.type!=='RESTAURANT') reject(400,'Dispatch is available for restaurants.')
    const data=parse(z.object({userId:id,vehicle:z.string().trim().min(3).max(70),phone:z.string().trim().regex(/^[+0-9 ()-]{7,24}$/)}),body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const account=await tx.user.findFirst({where:{id:data.userId,managedBranchId:branch.id,memberships:{some:{branchId:branch.id,role:'DELIVERY_CAPTAIN'}}}})
      if(!account) reject(404,'Create a delivery captain staff ID for this branch first.')
      const row=await tx.deliveryCaptain.create({data:{branchId:branch.id,...data},select:captainFields})
      await audit(tx,'delivery.captain.created',owner.id,branch.id,row.id)
      return row
    })
  }

  @Post('ops/:branch/delivery/captains/:captain/verify')
  async verify(@Req() req:Request,@Param('branch') raw:string,@Param('captain') value:string) {
    const owner=await actor(req)
    const branch=await ownerAccess(owner,parse(id,raw))
    const captainId=parse(id,value)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const row=await tx.deliveryCaptain.findFirst({where:{id:captainId,branchId:branch.id}})
      if(!row) reject(404,'Captain not found.')
      if(row.status==='VERIFIED') return {status:row.status}
      const count=await tx.verificationDocument.count({where:{branchId:branch.id,scope:'captain:'+captainId,
        kind:{in:['DRIVING_LICENSE','VEHICLE_REGISTRATION']}}})
      if(count<2) reject(409,'Review the driving license and vehicle registration first.')
      await tx.deliveryCaptain.update({where:{id:captainId},data:{status:'VERIFIED'}})
      await audit(tx,'delivery.captain.verified',owner.id,branch.id,captainId)
      return {status:'VERIFIED'}
    })
  }

  @Post('ops/:branch/delivery/:order/assign')
  async assign(@Req() req:Request,@Param('branch') raw:string,@Param('order') value:string,@Body() body:unknown) {
    const owner=await actor(req)
    const branch=await branchAccess(owner,parse(id,raw),'manage')
    const orderId=parse(id,value)
    const {captainId,fee}=parse(z.object({captainId:id,fee:z.number().int().min(0).max(10000000)}),body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const order=await tx.order.findFirst({where:{id:orderId,branchId:branch.id,mode:'DELIVERY',status:'READY'},include:{delivery:true}})
      if(!order||order.delivery&&order.delivery.status!=='ASSIGNED') reject(409,'Only ready orders can be assigned.')
      const captain=await tx.deliveryCaptain.findFirst({where:{id:captainId,branchId:branch.id,status:'VERIFIED'}})
      if(!captain) reject(409,'Choose a verified captain from this branch.')
      const row=await tx.deliveryJob.upsert({where:{orderId},create:{orderId,branchId:branch.id,captainId,fee},update:{captainId,fee}})
      await audit(tx,'delivery.assigned',owner.id,branch.id,orderId,{captainId,fee})
      await emit(tx,branch.id,'delivery.assigned',orderId,'DELIVERY',undefined,captain.userId)
      return row
    })
  }

  @Get('me/deliveries')
  async jobs(@Req() req:Request) {
    const user=await actor(req)
    const branches=user.memberships.flatMap(member=>member.role==='DELIVERY_CAPTAIN'&&member.branchId?[member.branchId]:[])
    const where={branchId:{in:branches},captain:{userId:user.id,status:'VERIFIED' as const}}
    const [jobs,earned]=await Promise.all([
      db.deliveryJob.findMany({where,select:{orderId:true,status:true,fee:true,deliveredAt:true,order:{select:jobOrder}},
        orderBy:{assignedAt:'desc'},take:100}),
      db.deliveryJob.aggregate({where:{...where,status:'DELIVERED'},_sum:{fee:true}}),
    ])
    return {jobs:jobs.map(job=>job.deliveredAt?{...job,order:{...job.order,address:null}}:job),earnedPaise:earned._sum.fee??0}
  }

  @Post('me/deliveries/:order/status')
  async advance(@Req() req:Request,@Param('order') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const orderId=parse(id,value)
    const {status}=parse(z.object({status:z.enum(['PICKED_UP','DELIVERED'])}),body)
    const existing=await db.deliveryJob.findUnique({where:{orderId},select:{branchId:true}})
    if(!existing) reject(404,'Delivery not found.')
    return atomic(async tx=>{
      await lock(tx,'branch:'+existing.branchId)
      const job=await tx.deliveryJob.findUniqueOrThrow({where:{orderId},include:{captain:true,order:{
        include:{branch:{select:{id:true,businessId:true}},payments:{select:{status:true,amount:true}}},
      }}})
      const allowed=can(user,job.order.branch,'manage')||job.captain.userId===user.id&&job.captain.status==='VERIFIED'
        &&can(user,job.order.branch,'delivery-self')
      if(!allowed) reject(404,'Delivery not found.')
      if(job.status===status) return {status}
      if(status==='PICKED_UP'&&job.status!=='ASSIGNED'||status==='DELIVERED'&&job.status!=='PICKED_UP')
        reject(409,'This delivery cannot move to that status.')
      await tx.deliveryJob.update({where:{orderId},data:{status,deliveredAt:status==='DELIVERED'?new Date():null}})
      if(status==='PICKED_UP') await applyOrderStatus(tx,user.id,job.branchId,orderId,'OUT_FOR_DELIVERY')
      else {
        const paid=job.order.payments.filter(payment=>payment.status==='CAPTURED').reduce((sum,payment)=>sum+payment.amount,0)
        if(paid>=job.order.total) await applyOrderStatus(tx,user.id,job.branchId,orderId,'COMPLETED')
      }
      await audit(tx,'delivery.status',user.id,job.branchId,orderId,{status})
      await emit(tx,job.branchId,'delivery.changed',orderId,'DELIVERY',job.order.userId,job.captain.userId)
      return {status}
    })
  }

  @Post('platform/commission/:branch')
  async commission(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const admin=await actor(req)
    platform(admin,'ADMIN')
    const branchId=parse(id,raw)
    const {commissionBps}=parse(z.object({commissionBps:z.number().int().min(0).max(10000)}),body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branchId)
      const row=await tx.branch.update({where:{id:branchId},data:{commissionBps},select:{commissionBps:true}})
      await audit(tx,'commission.settings',admin.id,branchId,branchId,row)
      return row
    })
  }

  @Get('ops/:branch/order-revenue')
  async revenue(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'reports')
    const rows=await db.invoice.findMany({where:{branchId:branch.id,orderId:{not:null}},select:{
      id:true,reference:true,total:true,net:true,platformFee:true,createdAt:true,
      order:{select:{reference:true,commissionBps:true,delivery:{select:{fee:true,deliveredAt:true}}}},
    },orderBy:{createdAt:'desc'},take:150})
    return rows.map(row=>({...row,captainFee:row.order?.delivery?.deliveredAt?row.order.delivery.fee:0}))
  }
}
