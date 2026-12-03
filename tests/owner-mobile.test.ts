import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import test,{after} from 'node:test'
import { db } from '../backend/database/client'
import { appPorts } from './support/ports'
import { openForReservation, openAt } from '../backend/api/src/service-windows'
import { deliverOrderWebhook } from '../backend/worker/src/order-webhook'

const {api}=appPorts()
const unique=randomUUID().slice(0,12)
const password='NavoraTest!2026'
const demoPassword=process.env.DEV_PASSWORD??'AureviaLocal!2026'

async function request(path:string,{cookie,body,expected=body?201:200,key}:{
  cookie?:string;body?:object;expected?:number;key?:string
}={}) {
  const response=await fetch(api+'/'+path,{method:body?'POST':'GET',headers:{'X-Aurevia-Client':'1',
    ...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(key?{'Idempotency-Key':key}:{})},
    body:body?JSON.stringify(body):undefined})
  const type=response.headers.get('content-type')
  const payload=type?.includes('application/pdf')?Buffer.from(await response.arrayBuffer()):await response.json()
  assert.equal(response.status,expected,`${path} ${JSON.stringify(payload)}`)
  return {payload,cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers}
}

test('Opening windows span midnight and cover the full reservation',()=>{
  const monday=[{day:1,opens:'20:00',closes:'02:00'}]
  assert.ok(openAt(monday,new Date('2026-11-30T21:00:00+05:30')))
  assert.ok(openAt(monday,new Date('2026-12-01T01:59:00+05:30')))
  assert.ok(!openAt(monday,new Date('2026-12-01T02:00:00+05:30')))
  assert.ok(!openForReservation(monday,new Date('2026-12-01T01:00:00+05:30'),new Date('2026-12-01T02:30:00+05:30')))
})

test('Owner registration, scoped operations, live dish estimates, and delivery',async t=>{
  assert.equal(process.env.AUREVIA_TEST_DATABASE,'true')
  const admin=(await request('auth/login',{body:{email:'admin@aurevia.example',password:demoPassword}})).cookie
  const guest=(await request('auth/login',{body:{email:'guest@aurevia.example',password:demoPassword}})).cookie
  assert.ok(admin&&guest)
  const username='owner-'+unique
  const account=(await request('platform/owner-accounts',{cookie:admin,body:{name:'QA Venue Owner',username}})).payload
  const temporary=(await request('auth/login',{body:{username,password:account.temporaryPassword}})).cookie
  assert.ok(temporary)
  await request('ops/branches',{cookie:temporary,expected:403})
  const owner=(await request('auth/change-password',{cookie:temporary,body:{currentPassword:account.temporaryPassword,newPassword:password}})).cookie
  assert.ok(owner)
  await request('ops/branches',{cookie:temporary,expected:401})
  assert.deepEqual((await request('ops/branches',{cookie:owner})).payload,[])
  await request('platform/owner-accounts',{cookie:owner,body:{name:'Guest',username:'guest-'+unique},expected:403})

  const property={name:'QA Venue '+unique,city:'Pune',locality:'Test Road',address:'Avenue Road',category:'Premium',description:'Synthetic venue for acceptance testing'}
  const profile={legalName:property.name,phone:'9876543201',email:'owner@example.invalid',amenities:['Wi-Fi'],roomCount:15,checkIn:'14:00',checkOut:'11:00'}
  const venue=async (type:string)=> (await request('businesses',{cookie:owner,body:{...property,type,application:profile}})).payload.branch
  const [restaurant,hotel]=await Promise.all([venue('RESTAURANT'),venue('HOTEL')])
  await db.branch.updateMany({where:{id:{in:[restaurant.id,hotel.id]}},data:{sortOrder:9999}})
  const files=Buffer.from('%PDF-1.4\n% synthetic verification file\n%%EOF\n').toString('base64')
  const upload=(branch:string,kind:string,captainId?:string)=>request('ops/'+branch+'/verification-files',{
    cookie:owner,body:{kind,filename:'Fixture.pdf',base64:files,captainId}})
  const reviews=async (branch:string)=>{
    const application='ops/'+branch+'/application/submit'
    await request(application,{cookie:owner,body:{},expected:409})
    const file=(await upload(branch,'BUSINESS_REGISTRATION')).payload
    await upload(branch,'OPERATING_LICENSE')
    const link='ops/'+branch+'/verification-files/'+file.id
    await request(link,{cookie:guest,expected:403})
    assert.equal((await request(link,{cookie:admin})).payload.toString('base64'),files)
    await request(application,{cookie:owner,body:{}})
    await request('platform/venue-applications/'+branch,{cookie:admin,body:{status:'APPROVED'}})
  }

  await t.test('reviewed hotel metadata and a free, code-scoped guest QR',async()=>{
    const access=(await request('ops/'+hotel.id+'/guest-access',{cookie:owner,body:{
      wifiName:'Navora Guest',wifiPassword:'A-test-network',wifiSecurity:'WPA',helpPhone:'',
    }})).payload
    await request('venue-access/'+access.code,{expected:404})
    await reviews(hotel.id)
    const listing=(await request('listings/'+hotel.slug)).payload
    assert.equal(listing.property.roomCount,15)
    assert.equal(listing.property.email,undefined)
    assert.equal(listing.wifiPassword,undefined)
    const guestPage=(await request('venue-access/'+access.code)).payload
    assert.equal(guestPage.wifiPassword,'A-test-network')
    assert.equal(guestPage.branch.type,'HOTEL')
    await reviews(restaurant.id)
  })

  await t.test('online reservations follow the full service window',async()=>{
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'})
      .format(new Date(Date.now()+3*86_400_000))
    const day=new Date(date+'T00:00:00Z').getUTCDay()
    await db.branch.update({where:{id:restaurant.id},data:{reservationsEnabled:true}})
    await db.diningTable.create({data:{branchId:restaurant.id,label:'QA-01',seats:4,qrCode:randomUUID()}})
    await request('ops/'+restaurant.id+'/service-hours',{cookie:owner,body:{weekly:[{day,opens:'12:00',closes:'14:00'}]}})
    const slots=(await request('reservations/'+restaurant.id+'/slots?date='+date+'&partySize=2')).payload
    assert.deepEqual(slots,['12:00'])
    await request('reservations',{cookie:guest,key:randomUUID(),body:{branchId:restaurant.id,date,partySize:2,time:'13:30'},expected:409})
    await request('reservations',{cookie:guest,key:randomUUID(),body:{branchId:restaurant.id,date,partySize:2,time:'12:00'}})
    await db.restaurantHours.delete({where:{branchId:restaurant.id}})
  })

  const endpoint='ops/'+restaurant.id
  let captain:string
  let captainId:string
  let delivered:string
  await t.test('owner creates a branch-scoped staff ID and attendance',async()=>{
    const staffName='captain-'+unique
    const staff=(await request(endpoint+'/staff-accounts',{cookie:owner,body:{username:staffName,name:'QA Captain',role:'DELIVERY_CAPTAIN'}})).payload
    const temp=(await request('auth/login',{body:{username:staffName,password:staff.temporaryPassword}})).cookie
    await request(endpoint+'/menu',{cookie:temp,expected:403})
    captain=(await request('auth/change-password',{cookie:temp,body:{currentPassword:staff.temporaryPassword,newPassword:password}})).cookie!
    assert.deepEqual((await request('ops/branches',{cookie:captain})).payload.map((row:{id:string})=>row.id),[restaurant.id])
    await request('me/attendance/'+hotel.id,{cookie:captain,body:{clockedIn:true},expected:403})
    await Promise.all([true,true].map(clockedIn=>request('me/attendance/'+restaurant.id,{cookie:captain,body:{clockedIn}})))
    assert.equal((await request('me/attendance',{cookie:captain})).payload.length,1)
    await request('me/attendance/'+restaurant.id,{cookie:captain,body:{clockedIn:false}})
    assert.ok((await request(endpoint+'/attendance',{cookie:owner})).payload[0].clockOut)
    captainId=(await request(endpoint+'/delivery/captains',{cookie:owner,body:{userId:staff.user.id,phone:'9876543201',vehicle:'Test scooter'}})).payload.id
    await request(endpoint+'/delivery/captains/'+captainId+'/verify',{cookie:owner,body:{},expected:409})
  })

  const orderStatus=(id:string,status:string,expected=201)=>request(endpoint+'/orders/'+id+'/status',{cookie:owner,body:{status},expected})
  await t.test('dish snapshots, live ETA per dish, FIFO starts, verified dispatch, and invoice PDF',async()=>{
    await request('platform/commission/'+restaurant.id,{cookie:owner,body:{commissionBps:250},expected:403})
    await request('platform/commission/'+restaurant.id,{cookie:admin,body:{commissionBps:250}})
    const dishes=[]
    for(const [name,prepMinutes] of [['Chaat',8],['Biryani',24]] as const) {
      const saved=await request(endpoint+'/menu',{cookie:owner,body:{
        name,prepMinutes,category:'QA',description:'A synthetic dish',price:10000,taxBps:500,inclusive:false,stock:30,active:true,
      }})
      dishes.push(saved.payload.id)
    }
    const place=async (items:string[],delivery=false,expected=201)=>(await request('orders',{cookie:guest,key:randomUUID(),expected,body:{
      branchId:restaurant.id,mode:delivery?'DELIVERY':'TAKEAWAY',address:delivery?'Delivery test address':undefined,
      items:items.map(itemId=>({itemId,quantity:1})),
    }})).payload
    const publicTiming='listings/'+restaurant.id+'/order-timing'
    assert.equal((await request(publicTiming)).payload.fifo,true)
    await request(endpoint+'/service-hours',{cookie:owner,body:{weekly:[],enforceFifo:true}})
    assert.equal((await request(publicTiming)).payload.open,false)
    await place(dishes,false,409)
    await db.restaurantHours.delete({where:{branchId:restaurant.id}})
    const first=await place(dishes.slice(0,1))
    const second=await place(dishes,true)
    delivered=second.id
    assert.equal((await request(publicTiming)).payload.waitMinutes,32)
    const timing='orders/'+second.id+'/timing'
    let eta=(await request(timing,{cookie:guest})).payload
    assert.equal(eta.estimateMinutes,32)
    assert.equal(eta.ahead,1)
    assert.deepEqual(eta.dishes.map((line:{estimateMinutes:number})=>line.estimateMinutes).sort((a:number,b:number)=>a-b),[16,32])
    await request(timing,{cookie:captain,expected:404})
    await orderStatus(second.id,'ACCEPTED')
    await orderStatus(second.id,'PREPARING',409)
    await orderStatus(first.id,'ACCEPTED')
    await orderStatus(first.id,'PREPARING')
    await orderStatus(first.id,'READY')
    await orderStatus(second.id,'PREPARING')
    eta=(await request(timing,{cookie:guest})).payload
    assert.equal(eta.estimateMinutes,24)
    assert.equal(eta.ahead,0)
    await orderStatus(second.id,'READY')

    const assign=endpoint+'/delivery/'+second.id+'/assign'
    await request(assign,{cookie:owner,body:{captainId,fee:4000},expected:409})
    await upload(restaurant.id,'DRIVING_LICENSE',captainId)
    await upload(restaurant.id,'VEHICLE_REGISTRATION',captainId)
    await request(endpoint+'/delivery/captains/'+captainId+'/verify',{cookie:owner,body:{}})
    const before=(await request('events/cursor')).payload.id
    await request(assign,{cookie:owner,body:{captainId,fee:4000}})
    const feed=(await request('events?branchId='+restaurant.id+'&after='+before,{cookie:captain})).payload
    assert.ok(feed.some((row:{kind:string})=>row.kind==='delivery.assigned'))
    const jobs=(await request('me/deliveries',{cookie:captain})).payload.jobs
    assert.equal(jobs[0].order.address,'Delivery test address')
    const progress='me/deliveries/'+second.id+'/status'
    await request(progress,{cookie:guest,body:{status:'PICKED_UP'},expected:404})
    await request(progress,{cookie:captain,body:{status:'DELIVERED'},expected:409})
    await request(progress,{cookie:captain,body:{status:'PICKED_UP'}})
    await request(progress,{cookie:captain,body:{status:'DELIVERED'}})
    const earnings=(await request('me/deliveries',{cookie:captain})).payload
    assert.equal(earnings.earnedPaise,4000)
    assert.equal(earnings.jobs[0].order.address,null)
    await request(endpoint+'/cash',{cookie:owner,key:randomUUID(),body:{orders:[second.id]}})
    await orderStatus(second.id,'COMPLETED')
    const [bill]=(await request(endpoint+'/order-revenue',{cookie:owner})).payload
    assert.equal(bill.platformFee,500)
    assert.equal(bill.captainFee,4000)
    const pdfPath='invoices/'+bill.id+'/pdf'
    await request(pdfPath,{cookie:captain,expected:404})
    const invoice=await request(pdfPath,{cookie:guest})
    assert.match(invoice.headers.get('content-disposition')??'',/^attachment/)
    assert.equal(invoice.payload.subarray(0,5).toString(),'%PDF-')
  })

  await t.test('online payment enters FIFO at confirmation, after existing kitchen tickets',async()=>{
    const menu=(await request(endpoint+'/menu',{cookie:owner})).payload
    const input={branchId:restaurant.id,mode:'TAKEAWAY',items:[{itemId:menu[0].id,quantity:1}]}
    const held=(await request('orders',{cookie:guest,key:randomUUID(),body:{...input,payment:'ONLINE'}})).payload
    assert.equal(held.status,'HELD')
    const placed=(await request('orders',{cookie:guest,key:randomUUID(),body:input})).payload
    const providerRef='order_'+randomUUID()
    await db.payment.create({data:{orderId:held.id,providerRef,status:'PENDING',provider:'RAZORPAY',amount:held.total}})
    const raw=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{
      id:'pay_'+randomUUID(),order_id:providerRef,amount:held.total,currency:'INR',status:'captured',
    }}}})
    const signature=createHmac('sha256',process.env.TEST_RAZORPAY_SECRET??'aurevia-local-integration-secret').update(raw).digest('hex')
    const capture=await fetch(api+'/webhooks/razorpay',{method:'POST',headers:{
      'Content-Type':'application/json','X-Razorpay-Signature':signature,
    },body:raw})
    assert.equal(capture.status,201,await capture.text())
    const ticketIds=(await request(endpoint+'/orders?view=kitchen',{cookie:owner})).payload.map((order:{id:string})=>order.id)
    assert.ok(ticketIds.indexOf(placed.id)<ticketIds.indexOf(held.id))
    assert.equal((await request('orders/'+held.id+'/timing',{cookie:guest})).payload.ahead,1)
    await orderStatus(held.id,'ACCEPTED')
    await orderStatus(held.id,'PREPARING',409)
    await orderStatus(placed.id,'ACCEPTED')
    await orderStatus(placed.id,'PREPARING')
    await orderStatus(held.id,'PREPARING')
  })

  await t.test('signed webhook retries the same committed event',async()=>{
    assert.ok(delivered)
    const seen:{id:string;kind:string}[]=[]
    const secret='test-webhook-signing-secret-for-navora-qa'
    const receiver=createServer(async (req,res)=>{
      const raw=Buffer.concat(await Array.fromAsync(req)).toString('utf8')
      const signature=createHmac('sha256',secret).update(req.headers['x-navora-timestamp']+'.'+raw).digest('hex')
      if(signature!==req.headers['x-navora-signature']) {res.writeHead(400).end();return}
      const event=JSON.parse(raw)
      if(event.entityId!==delivered) {res.writeHead(204).end();return}
      seen.push(event)
      res.writeHead(seen.length===1?503:200).end()
    })
    await new Promise<void>(resolve=>receiver.listen(0,'127.0.0.1',resolve))
    const address=receiver.address()
    assert.ok(address&&typeof address!=='string')
    process.env.NAVORA_ORDER_WEBHOOK_URL='http://127.0.0.1:'+address.port+'/orders'
    process.env.NAVORA_ORDER_WEBHOOK_SECRET=secret
    process.env.NAVORA_WEBHOOK_ALLOW_LOCAL_TEST='true'
    try {
      await deliverOrderWebhook()
      const queued=await db.outboxEvent.create({data:{branchId:restaurant.id,kind:'order.changed',entityId:delivered,audience:'ORDER'}})
      for(let pass=0;pass<15&&!seen.length;pass++) await deliverOrderWebhook()
      assert.equal(seen.length,1)
      assert.equal(seen[0].id,queued.id.toString())
      await new Promise(resolve=>setTimeout(resolve,2100))
      await deliverOrderWebhook()
      assert.equal(seen.length,2)
      assert.equal(seen[0].id,seen[1].id)
      assert.equal(seen[0].kind,'order.changed')
    } finally { await new Promise<void>(resolve=>receiver.close(()=>resolve())) }
  })
})

after(()=>db.$disconnect())
