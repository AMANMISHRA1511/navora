import { createHmac } from 'node:crypto'
import { digest, token } from '../../../packages/auth'
import { db } from '../../../packages/database/client'

const eventKinds=['order.changed','payment.changed','delivery.assigned','delivery.changed','booking.changed']
const maxAttempts=8
export async function deliverOrderWebhook() {
  const configured=process.env.NAVORA_ORDER_WEBHOOK_URL
  const secret=process.env.NAVORA_ORDER_WEBHOOK_SECRET
  if(!configured||!secret||secret.length<32) return
  const url=new URL(configured)
  const testLoopback=process.env.NODE_ENV!=='production'&&process.env.NAVORA_WEBHOOK_ALLOW_LOCAL_TEST==='true'
    &&url.protocol==='http:'&&url.hostname==='127.0.0.1'
  if(url.username||url.password||!(url.protocol==='https:'||testLoopback)) throw new Error('Invalid Navora webhook destination.')
  const key='orders:'+digest(url.href)
  const newest=await db.outboxEvent.findFirst({orderBy:{id:'desc'},select:{id:true}})
  await db.webhookState.upsert({where:{key},create:{key,cursor:newest?.id??0n},update:{}})
  for(let i=0;i<8;i++) {
    const now=new Date()
    const leaseToken=token()
    const claim=await db.webhookState.updateMany({where:{key,AND:[
      {OR:[{leaseUntil:null},{leaseUntil:{lte:now}}]},{OR:[{nextAt:null},{nextAt:{lte:now}}]},
    ]},data:{leaseToken,leaseUntil:new Date(now.getTime()+20_000)}})
    if(!claim.count) return
    const state=await db.webhookState.findUniqueOrThrow({where:{key}})
    const event=await db.outboxEvent.findFirst({where:{id:{gt:state.cursor},kind:{in:eventKinds}},orderBy:{id:'asc'},
      select:{id:true,entityId:true,branchId:true,kind:true,createdAt:true}})
    if(!event) {
      await db.webhookState.updateMany({where:{key,leaseToken},data:{leaseToken:null,leaseUntil:null}})
      return
    }
    const stamp=Math.floor(Date.now()/1000).toString()
    const payload=JSON.stringify({...event,id:String(event.id)})
    const signature=createHmac('sha256',secret).update(stamp+'.'+payload).digest('hex')
    let delivered=false
    try {
      const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),
        headers:{'Content-Type':'application/json','X-Navora-Event':String(event.id),'X-Navora-Timestamp':stamp,'X-Navora-Signature':signature},body:payload})
      delivered=response.ok
      await response.body?.cancel()
    } catch {
      // A network failure keeps the cursor on the same event for a retry.
    }
    const exhausted=state.attempts+1>=maxAttempts
    await db.webhookState.updateMany({where:{key,leaseToken},data:{leaseToken:null,leaseUntil:null,
      ...(delivered?{cursor:event.id,attempts:0,nextAt:null,lastSuccess:new Date()}:
        exhausted?{cursor:event.id,attempts:0,nextAt:null,failures:{increment:1}}:
        {attempts:{increment:1},nextAt:new Date(Date.now()+2000*2**state.attempts)}),
    }})
    if(!delivered&&!exhausted) return
  }
}
