import { Controller, Get, Query, Req } from '@nestjs/common'
import { Server } from 'socket.io'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import type { Prisma } from '@prisma/client'
import { id } from '../../../packages/validation'
import { can, header, origins, parse, readSession, type Request } from './security'

async function feed(cookies: string|undefined, branchId: string|undefined, after: string) {
  const session=await readSession(cookies)
  const user=session?.user.mustChangePassword?undefined:session?.user
  const audience: Prisma.OutboxEventWhereInput[]=branchId?[{audience:'PUBLIC'}]:[]
  if(user) audience.push({userId:user.id})
  if(user&&branchId) {
    const branch=await db.branch.findUnique({where:{id:branchId}})
    if(branch) {
      if(can(user,branch,'order')||can(user,branch,'kitchen')||can(user,branch,'cashier')) audience.push({audience:'ORDER'})
      if(can(user,branch,'hotel')) audience.push({audience:'HOTEL'})
      if(can(user,branch,'support')) audience.push({audience:'SUPPORT'})
      if(can(user,branch,'cashier')) audience.push({audience:'CASHIER'})
      if(can(user,branch,'waiter')) audience.push({audience:'WAITER',assigneeId:can(user,branch,'manage')?undefined:user.id})
      if(can(user,branch,'delivery-self')||can(user,branch,'manage')) audience.push({audience:'DELIVERY',assigneeId:can(user,branch,'manage')?undefined:user.id})
      if(can(user,branch,'manage')) audience.push({audience:'OPERATIONS'})
    }
  }
  const rows=await db.outboxEvent.findMany({where:{id:{gt:BigInt(after)},branchId,OR:audience},
    orderBy:{id:'asc'},take:100,select:{id:true,kind:true,entityId:true,createdAt:true}})
  return rows.map(row=>({...row,id:row.id.toString()}))
}
const cursor=z.string().regex(/^\d{1,18}$/).default('0')
const feedInput=z.object({branchId:id.optional(),after:cursor})

@Controller('events')
export class EventsController {
  @Get()
  read(@Req() req:Request,@Query() query:unknown) {
    const {branchId,after}=parse(feedInput,query)
    return feed(header(req,'cookie'),branchId,after)
  }
  @Get('cursor')
  async cursor() {
    return {id:(await db.outboxEvent.findFirst({orderBy:{id:'desc'},select:{id:true}}))?.id.toString()??'0'}
  }
}

export function attachRealtime(http:ConstructorParameters<typeof Server>[0]) {
  const io=new Server(http,{
    serveClient:false,addTrailingSlash:false,maxHttpBufferSize:16000,cors:{origin:origins(),credentials:true},
    allowRequest:(req,cb)=>cb(null,!req.headers.origin||origins().includes(req.headers.origin)),
  })
  io.on('connection',socket=>{
    let branchId: string|undefined
    let after='0'
    let timer: NodeJS.Timeout|undefined
    let loading=false
    let version=0
    async function send() {
      if(loading || !socket.connected) return
      loading=true
      const current=version
      try {
        const events=await feed(socket.request.headers.cookie,branchId,after)
        if(version===current&&events.length) {
          after=events.at(-1)!.id
          socket.emit('events',events)
        }
      } catch {
        socket.emit('feed-error',{message:'Live updates are temporarily unavailable.'})
      } finally { loading=false }
    }
    socket.on('subscribe',payload=>{
      const parsed=feedInput.safeParse(payload)
      if(!parsed.success) return socket.emit('feed-error',{message:'Invalid live update subscription.'})
      version++
      branchId=parsed.data.branchId
      after=parsed.data.after
      if(!timer) timer=setInterval(()=>void send(),900)
      void send()
    })
    socket.on('disconnect',()=>{if(timer)clearInterval(timer)})
  })
  return io
}
