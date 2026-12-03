import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { id } from '../../../packages/validation'
import { earlierInKitchen } from './queue-order'
import { openAt } from './service-windows'
import { actor, branchAccess, optionalBranch, parse, type Request } from './security'

const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const weeklySchema=z.array(z.object({day:z.number().int().min(0).max(6),opens:time,closes:time})
  .refine(slot=>slot.opens!==slot.closes,'Opening and closing times must differ.')).max(7)
  .refine(rows=>new Set(rows.map(row=>row.day)).size===rows.length,'Specify one service window per day.')
const elapsedMinute=60_000
const queueStatuses=['PLACED','ACCEPTED','PREPARING']

type Job={id:string;createdAt:Date;status:string;prepMinutes:number;preparingAt:Date|null;kitchen:{createdAt:Date}|null}
const queueSelect={id:true,createdAt:true,status:true,prepMinutes:true,preparingAt:true,kitchen:{select:{createdAt:true}}} as const

export function remaining(job:Pick<Job,'status'|'prepMinutes'|'preparingAt'>,now=Date.now()) {
  if(!queueStatuses.includes(job.status)) return 0
  if(!job.preparingAt||job.status!=='PREPARING') return job.prepMinutes
  return Math.max(1,Math.ceil(job.prepMinutes-(now-job.preparingAt.getTime())/elapsedMinute))
}

async function ahead(branchId:string,target?:Job) {
  const older=target?earlierInKitchen(target):{}
  const rows=await db.order.findMany({where:{branchId,status:{in:queueStatuses},...older},select:{status:true,prepMinutes:true,preparingAt:true}})
  return {queued:rows.length,waitMinutes:rows.reduce((total,row)=>total+remaining(row),0)}
}

@Controller()
export class TimingController {
  @Get('listings/:branch/order-timing')
  async timing(@Param('branch') raw:string) {
    const branch=await db.branch.findFirst({where:{id:parse(id,raw),type:'RESTAURANT',published:true},
      select:{id:true,openForOrders:true,serviceHours:{select:{weekly:true,enforceFifo:true}}}})
    if(!branch) reject(404,'Restaurant not found.')
    return {weekly:branch.serviceHours?.weekly??null,open:branch.openForOrders&&openAt(branch.serviceHours?.weekly),
      fifo:branch.serviceHours?.enforceFifo??true,...await ahead(branch.id)}
  }

  @Get('orders/:id/timing')
  async orderTiming(@Req() req:Request,@Param('id') raw:string,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    const order=await db.order.findFirst({where:{id:parse(id,raw),userId:user.id,branchId:optionalBranch(branch)},select:{...queueSelect,branchId:true,
      items:{select:{id:true,name:true,quantity:true,prepMinutes:true}}}})
    if(!order) reject(404,'Order not found.')
    const waiting=['PLACED','ACCEPTED'].includes(order.status)
    const active=waiting||order.status==='PREPARING'
    const now=Date.now()
    const queue=waiting?await ahead(order.branchId,order):{queued:0,waitMinutes:0}
    const estimateMinutes=active?remaining(order,now)+queue.waitMinutes:null
    const dishes=order.items.map(item=>({...item,
      estimateMinutes:active?remaining({...order,prepMinutes:item.prepMinutes},now)+queue.waitMinutes:null}))
    return {status:order.status,prepMinutes:order.prepMinutes,estimateMinutes,ahead:queue.queued,dishes,
      readyEstimate:estimateMinutes===null?null:new Date(now+estimateMinutes*elapsedMinute)}
  }

  @Get('ops/:branch/service-hours')
  async settings(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.restaurantHours.findUnique({where:{branchId:branch.id}})
  }

  @Post('ops/:branch/service-hours')
  async save(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await branchAccess(user,parse(id,raw),'manage')
    if(branch.type!=='RESTAURANT') reject(400,'Service hours apply to restaurants.')
    const data=parse(z.object({weekly:weeklySchema,enforceFifo:z.boolean().default(true)}),body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const row=await tx.restaurantHours.upsert({where:{branchId:branch.id},create:{branchId:branch.id,...data},update:data})
      await audit(tx,'restaurant.hours.saved',user.id,branch.id,branch.id)
      await emit(tx,branch.id,'restaurant.timing.changed',branch.id,'PUBLIC')
      return row
    })
  }
}
