import { Queue, Worker } from 'bullmq'
import { db } from '../../../packages/database/client'
import { atomic, expireBooking, expireOrder, lock } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { deliverOrderWebhook } from './order-webhook'
import { audit } from '../../../packages/observability'

export async function maintain() {
  const now=new Date()
  const [orders,bookings,tickets]=await Promise.all([
    db.order.findMany({where:{status:'HELD',expiresAt:{lte:now}},select:{id:true,branchId:true},take:100}),
    db.booking.findMany({where:{status:'HELD',expiresAt:{lte:now}},select:{id:true,branchId:true},take:100}),
    db.supportTicket.findMany({where:{status:'OPEN',dueAt:{lte:now}},select:{id:true,branchId:true,userId:true},take:100}),
  ])
  for(const order of orders) await atomic(async tx=>{
    await lock(tx,`branch:${order.branchId}`)
    await expireOrder(tx,order.id,true)
  })
  for(const booking of bookings) await atomic(async tx=>{
    await lock(tx,`branch:${booking.branchId}`)
    await expireBooking(tx,booking.id)
  })
  for(const ticket of tickets) await atomic(async tx=>{
    await lock(tx,`branch:${ticket.branchId}`)
    const {count}=await tx.supportTicket.updateMany({where:{id:ticket.id,status:'OPEN',dueAt:{lte:now}},data:{status:'ESCALATED'}})
    if(count) {
      await audit(tx,'support.escalated',ticket.userId,ticket.branchId,ticket.id)
      await emit(tx,ticket.branchId,'support.escalated',ticket.id,'SUPPORT',ticket.userId)
    }
  })
  await deliverOrderWebhook().catch(error=>console.error('Order webhook processing failed:',error instanceof Error?error.message:'Unknown error'))
  await db.workerHeartbeat.upsert({where:{key:'maintenance'},create:{key:'maintenance'},update:{seenAt:now}})
}
async function main() {
  const url=new URL(process.env.REDIS_URL??'redis://127.0.0.1:56379')
  const connection={host:url.hostname,port:Number(url.port||6379),username:url.username||undefined,
    password:url.password?decodeURIComponent(url.password):undefined,db:Number(url.pathname.slice(1)||0),tls:url.protocol==='rediss:'?{}:undefined,maxRetriesPerRequest:null}
  const queue=new Queue('aurevia-maintenance',{connection})
  const worker=new Worker('aurevia-maintenance',maintain,{connection,concurrency:1})
  worker.on('error',error=>console.error('Worker error:',error.message))
  worker.on('failed',(job,error)=>console.error('Failed maintenance job:',job?.id,error.message))
  await queue.upsertJobScheduler('hold-expiry-and-sla',{every:Number(process.env.MAINTENANCE_INTERVAL_MS??5000)},
    {name:'maintain',opts:{removeOnComplete:50,removeOnFail:100,attempts:3,backoff:{type:'exponential',delay:2000}}})
  for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,async()=>{
    await worker.close()
    await queue.close()
    await db.$disconnect()
  })
  console.log('Aurevia worker ready')
}
if(require.main===module) main().catch(error=>{console.error(error);process.exitCode=1})
