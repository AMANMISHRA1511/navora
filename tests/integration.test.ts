import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import test,{after} from 'node:test'
import { io } from 'socket.io-client'
import { db } from '../packages/database/client'
import { Prisma } from '@prisma/client'
import { digest, token } from '../packages/auth'
import { appPorts } from '../packages/testing'

const {api}=appPorts()
const today=(offset=0)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'})
  .format(new Date(Date.now()+offset*86400000))
const opts={headers:{'Content-Type':'application/json','X-Aurevia-Client':'1'}}
async function request(path:string,{cookie,body,key,expected=200}:{
  cookie?:string;body?:object;key?:string;expected?:number|number[]
}={}) {
  const response=await fetch(api+'/'+path,{...opts,method:body?'POST':'GET',headers:{...opts.headers,
    ...(cookie?{Cookie:cookie}:{}),...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined})
  const payload=await response.json()
  assert.ok((Array.isArray(expected)?expected:[expected]).includes(response.status),`${path} returned ${response.status}: ${JSON.stringify(payload)}`)
  const setCookie=response.headers.get('set-cookie')
  return {status:response.status,payload,cookie:setCookie?.split(';')[0],setCookie}
}
async function session(name:string,platformRole?:string) {
  const user=await db.user.create({data:{name,platformRole}})
  const value=token()
  await db.authSession.create({data:{userId:user.id,tokenHash:digest(value),expiresAt:new Date(Date.now()+1800000)}})
  return {...user,cookie:'aurevia_session='+value}
}
async function eventually<T>(work:()=>Promise<T>,pass:(result:T)=>boolean) {
  for(let i=0;i<55;i++) {
    const result=await work()
    if(pass(result))return result
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  throw new Error('The expected state did not arrive.')
}
async function makeBranch(type:'RESTAURANT'|'HOTEL',name:string) {
  return db.branch.create({data:{type,name,city:'Pune',locality:'Test district',address:'Test address',category:'Test',description:'Integration test venue',
    published:true,sortOrder:9999,slug:'fixture-'+randomUUID(),image:'/images/table.jpg',business:{create:{name}}}})
}
const bodyFor=(branchId:string,itemId:string,extra={})=>({branchId,mode:'TAKEAWAY',items:[{itemId,quantity:1}],...extra})
const createOrder=(cookie:string,body:object,expected:number|number[]=201,key=randomUUID())=>request('orders',{cookie,body,key,expected})
const createBooking=(cookie:string,body:object,expected:number|number[]=201,key=randomUUID())=>request('bookings',{cookie,body,key,expected})

test('PostgreSQL, worker, real-time and HTTP integration',async t=>{
  assert.equal(process.env.AUREVIA_TEST_DATABASE,'true','Integration tests require an explicitly designated test database.')
  const [restaurant,hotel,foreign,alice,bob,manager,waiter,developer]=await Promise.all([
    makeBranch('RESTAURANT','Test Kitchen'),makeBranch('HOTEL','Test Hotel'),makeBranch('RESTAURANT','Other tenant'),
    session('Alice Guest'),session('Bob Guest'),session('Branch Manager'),session('Assigned Waiter'),session('Developer','DEVELOPER'),
  ])
  await db.membership.createMany({data:[
    {userId:manager.id,businessId:restaurant.businessId,role:'OWNER'},{userId:manager.id,businessId:hotel.businessId,role:'OWNER'},
    {userId:waiter.id,businessId:restaurant.businessId,branchId:restaurant.id,role:'WAITER'},
  ]})
  // These scenarios advance unrelated tickets independently. FIFO has its own integration test.
  await db.restaurantHours.create({data:{branchId:restaurant.id,weekly:Prisma.JsonNull,enforceFifo:false}})
  const item=(name:string,stock:number,price=25000)=>db.menuItem.create({data:{branchId:restaurant.id,name,stock,price,category:'Test menu',description:'Test item'}})
  const [rice,dessert,starter,holdStock,complimentary]=await Promise.all([item('Fried rice',1),item('Dessert',40),item('Starter',80),item('Hold item',1),item('Complimentary dish',6)])
  const type=await db.roomType.create({data:{branchId:hotel.id,name:'Deluxe AC',description:'One AC room',rate:650000,maxGuests:2,airConditioned:true}})
  await db.room.create({data:{branchId:hotel.id,typeId:type.id,number:'201'}})
  const table=await db.diningTable.create({data:{branchId:restaurant.id,label:'T-08',seats:4,qrCode:token(),waiterId:waiter.id}})
  const stay=(offset:number,extra={})=>({branchId:hotel.id,typeId:type.id,guests:1,arrival:today(offset),departure:today(offset+2),email:'guest@example.net',...extra})
  let firstOrderId='',guestA='',guestB='',parent='',second='',water='',bookingId=''
  const webhookSecret=process.env.TEST_RAZORPAY_SECRET??'aurevia-local-integration-secret'
  async function webhook(orderId:string,paymentId:string,amount:number,expected=201,valid=true) {
    const event=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{id:paymentId,order_id:orderId,amount,currency:'INR',status:'captured'}}}})
    const signature=createHmac('sha256',valid?webhookSecret:'wrong').update(event).digest('hex')
    const response=await fetch(api+'/webhooks/razorpay',{method:'POST',headers:{'Content-Type':'application/json','X-Razorpay-Signature':signature},body:event})
    const payload=await response.json()
    assert.equal(response.status,expected,JSON.stringify(payload))
    return payload
  }
  const paymentRef=()=> 'order_'+randomUUID()
  const kitchenStatus=(id:string,status:string)=>request('ops/'+restaurant.id+'/orders/'+id+'/status',{cookie:manager.cookie,body:{status},expected:201})

  await t.test('auth validation, HTTP-only cookie, CSRF and revocation',async()=>{
    const email='register-'+randomUUID()+'@example.net', password='AnActualPassword!123'
    const registration=await request('auth/register',{body:{email,password,name:'Account Test'},expected:201})
    const login=await request('auth/login',{body:{email,password},expected:201})
    assert.ok(registration.cookie)
    assert.ok(login.cookie)
    assert.match(login.setCookie??'',/HttpOnly; SameSite=Lax/)
    assert.notEqual(registration.cookie,login.cookie)
    assert.equal((await request('auth/me',{cookie:login.cookie})).payload.email,email)
    const wrong=await fetch(api+'/auth/logout',{method:'POST',headers:{'Content-Type':'application/json',Cookie:login.cookie!},body:'{}'})
    assert.equal(wrong.status,403)
    await request('auth/logout',{cookie:login.cookie,body:{},expected:201})
    assert.equal((await request('auth/me',{cookie:login.cookie})).payload,null)
    await request('auth/login',{body:{email,password:'WrongPassword!123'},expected:401})
  })
  await t.test('1: concurrent orders cannot sell the final serving twice; request retry is idempotent',async()=>{
    const keyA=randomUUID(),keyB=randomUUID(),input=bodyFor(restaurant.id,rice.id)
    const attempts=await Promise.all([createOrder(alice.cookie,input,[201,409],keyA),createOrder(bob.cookie,input,[201,409],keyB)])
    assert.deepEqual(attempts.map(a=>a.status).sort(),[201,409])
    const index=attempts.findIndex(a=>a.status===201)
    firstOrderId=attempts[index].payload.id
    const winner=index===0?alice:bob,loser=index===0?bob:alice,key=index===0?keyA:keyB
    const retried=await createOrder(winner.cookie,input,201,key)
    assert.equal(retried.payload.id,firstOrderId)
    await createOrder(winner.cookie,bodyFor(restaurant.id,dessert.id),409,key)
    assert.equal((await db.menuItem.findUniqueOrThrow({where:{id:rice.id}})).stock,0)
    await request('orders/'+firstOrderId,{cookie:loser.cookie,expected:404})
  })
  await t.test('2: concurrent overlapping bookings cannot claim the last AC room',async()=>{
    const payload=stay(3)
    const attempts=await Promise.all([createBooking(alice.cookie,payload,[201,409]),createBooking(bob.cookie,payload,[201,409])])
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409])
    const row=await db.booking.findFirstOrThrow({where:{branchId:hotel.id}})
    await assert.rejects(db.booking.create({data:{...row,id:randomUUID(),reference:randomUUID(),guestCode:null}}))
  })
  await t.test('3, 4 and 12: table guests are isolated and supplemental tickets contain only new items',async()=>{
    await request('tables/'+table.qrCode+'/join',{cookie:alice.cookie,body:{},expected:409})
    await request('ops/'+restaurant.id+'/tables/'+table.id+'/session',{cookie:waiter.cookie,body:{open:true},expected:201})
    const joined=await Promise.all([alice,bob].map(u=>request('tables/'+table.qrCode+'/join',{cookie:u.cookie,body:{},expected:201})))
    guestA=joined[0].payload.id;guestB=joined[1].payload.id
    assert.notEqual(guestA,guestB)
    parent=(await createOrder(alice.cookie,bodyFor(restaurant.id,starter.id,{mode:'DINE_IN',tableGuestId:guestA}))).payload.id
    second=(await createOrder(bob.cookie,bodyFor(restaurant.id,starter.id,{mode:'DINE_IN',tableGuestId:guestB}))).payload.id
    await kitchenStatus(parent,'ACCEPTED')
    const extra=await createOrder(alice.cookie,bodyFor(restaurant.id,dessert.id,{mode:'DINE_IN',tableGuestId:guestA,parentId:parent}))
    assert.equal(extra.payload.parentId,parent)
    assert.deepEqual(extra.payload.items.map((line:{name:string})=>line.name),['Dessert'])
    assert.notEqual(extra.payload.kitchen.id,(await db.kitchenTicket.findUniqueOrThrow({where:{orderId:parent}})).id)
    await request('orders/'+second,{cookie:alice.cookie,expected:404})
    await request('me/dining/'+guestA,{cookie:bob.cookie,expected:404})
    assert.equal((await request('me/dining/'+guestA,{cookie:alice.cookie})).payload.orders.length,2)
  })
  await t.test('5, 6, 7 and 16: service assignment, acknowledgments, correct bill and reconnect replay',async()=>{
    const {payload:cursor}=await request('events/cursor')
    const socket=io(api,{transports:['websocket'],autoConnect:false,extraHeaders:{Cookie:alice.cookie}})
    function next(after:string,kind:string,action:()=>Promise<unknown>) {
      return new Promise<{id:string;kind:string}>(async(resolve,reject)=>{
        const timeout=setTimeout(()=>{socket.off('events',listener);reject(new Error('Live event timed out.'))},6500)
        function listener(rows:{id:string;kind:string}[]) {
          const event=rows.find(row=>row.kind===kind)
          if(event){clearTimeout(timeout);socket.off('events',listener);resolve(event)}
        }
        socket.on('events',listener)
        socket.once('connect',()=>socket.emit('subscribe',{branchId:restaurant.id,after}))
        try{await action();socket.connect()}catch(error){clearTimeout(timeout);reject(error)}
      })
    }
    try {
      const received=await next(cursor.id,'assistance.changed',async()=>{
        water=(await request('me/dining/'+guestA+'/requests',{cookie:alice.cookie,body:{kind:'WATER'},expected:201})).payload.id
      })
      const queue=(await request('ops/'+restaurant.id+'/requests',{cookie:waiter.cookie})).payload
      assert.equal(queue[0].guest.name,'Alice Guest')
      assert.equal(queue[0].guest.dining.table.label,'T-08')
      assert.equal(queue[0].kind,'WATER')
      socket.disconnect()
      await next(received.id,'assistance.changed',()=>request('ops/'+restaurant.id+'/requests/'+water,{
        cookie:waiter.cookie,body:{status:'ACKNOWLEDGED'},expected:201}))
      const current=await request('me/dining/'+guestA,{cookie:alice.cookie})
      assert.equal(current.payload.requests[0].status,'ACKNOWLEDGED')
      await request('me/dining/'+guestB+'/requests',{cookie:bob.cookie,body:{kind:'BILL'},expected:201})
      const bill=await request('ops/'+restaurant.id+'/requests?view=cashier',{cookie:manager.cookie})
      assert.equal(bill.payload[0].guest.name,'Bob Guest')
      assert.deepEqual(bill.payload[0].guest.orders.map((x:{id:string})=>x.id),[second])
    } finally {socket.disconnect()}
  })
  await t.test('8: one use voucher is concurrency safe',async()=>{
    const voucher=await db.voucher.create({data:{branchId:restaurant.id,code:'SINGLE',amount:3000,remaining:1}})
    const input=bodyFor(restaurant.id,starter.id,{voucher:voucher.code})
    const attempts=await Promise.all([alice,bob].map(u=>createOrder(u.cookie,input,[201,409])))
    assert.deepEqual(attempts.map(a=>a.status).sort(),[201,409])
    assert.equal(await db.voucherRedemption.count({where:{voucherId:voucher.id}}),1)
    assert.equal((await db.voucher.findUniqueOrThrow({where:{id:voucher.id}})).remaining,0)
  })
  await t.test('9: duplicate signed webhook has one financial effect; invalid signatures are refused',async()=>{
    const order=(await createOrder(alice.cookie,bodyFor(restaurant.id,starter.id,{payment:'ONLINE'}))).payload
    assert.equal(order.status,'HELD')
    const providerRef=paymentRef(),paymentId='pay_'+randomUUID()
    await db.payment.create({data:{providerRef,provider:'RAZORPAY',status:'PENDING',amount:order.total,orderId:order.id}})
    await webhook(providerRef,paymentId,order.total,401,false)
    const result=await Promise.all([webhook(providerRef,paymentId,order.total),webhook(providerRef,paymentId,order.total)])
    assert.deepEqual(result.map(r=>r.status),['CAPTURED','CAPTURED'])
    await kitchenStatus(order.id,'ACCEPTED');await kitchenStatus(order.id,'PREPARING');await kitchenStatus(order.id,'READY');await kitchenStatus(order.id,'COMPLETED')
    assert.equal(await db.payment.count({where:{orderId:order.id}}),1)
    assert.equal(await db.kitchenTicket.count({where:{orderId:order.id}}),1)
    assert.equal(await db.invoice.count({where:{orderId:order.id}}),1)
    assert.equal(await db.reward.count({where:{source:order.id}}),1)
  })
  await t.test('10: worker releases abandoned inventory and voucher reservations',async()=>{
    const voucher=await db.voucher.create({data:{branchId:restaurant.id,code:'EXPIRY',amount:3000,remaining:1}})
    const order=(await createOrder(alice.cookie,bodyFor(restaurant.id,holdStock.id,{payment:'ONLINE',voucher:voucher.code}))).payload
    assert.equal((await db.menuItem.findUniqueOrThrow({where:{id:holdStock.id}})).reserved,1)
    await db.order.update({where:{id:order.id},data:{expiresAt:new Date(Date.now()-1000)}})
    await eventually(()=>db.order.findUniqueOrThrow({where:{id:order.id}}),v=>v.status==='EXPIRED')
    const stock=await db.menuItem.findUniqueOrThrow({where:{id:holdStock.id}})
    assert.deepEqual([stock.stock,stock.reserved],[1,0])
    assert.equal((await db.voucher.findUniqueOrThrow({where:{id:voucher.id}})).remaining,1)
  })
  await t.test('11: capture after room hold expiry is queued for reconciliation without displacing a booking',async()=>{
    const booking=(await createBooking(alice.cookie,stay(10,{payment:'ONLINE'}))).payload
    const providerRef=paymentRef()
    await db.payment.create({data:{providerRef,provider:'RAZORPAY',status:'PENDING',amount:booking.total,bookingId:booking.id}})
    await db.booking.update({where:{id:booking.id},data:{expiresAt:new Date(Date.now()-1000)}})
    const replacement=(await createBooking(bob.cookie,stay(10))).payload
    assert.equal((await webhook(providerRef,'pay_'+randomUUID(),booking.total)).status,'REVIEW_REQUIRED')
    assert.equal((await db.booking.findUniqueOrThrow({where:{id:booking.id}})).status,'EXPIRED')
    assert.equal((await db.booking.findUniqueOrThrow({where:{id:replacement.id}})).status,'CONFIRMED')
  })
  await t.test('13: another tenant and out-of-role staff cannot read or write branch data',async()=>{
    await request('ops/'+foreign.id+'/orders',{cookie:manager.cookie,expected:403})
    await request('ops/'+foreign.id+'/menu',{cookie:manager.cookie,body:{},expected:403})
    await request('ops/'+restaurant.id+'/orders?view=kitchen',{cookie:waiter.cookie,expected:403})
    await request('ops/'+restaurant.id+'/cash',{cookie:waiter.cookie,body:{orders:[parent]},key:randomUUID(),expected:403})
    await request('platform/admin',{cookie:manager.cookie,expected:403})
  })
  await t.test('14, 15 and 18: order completion updates CRM and invoices; feedback creates a ticket and SLA worker escalates',async()=>{
    await Promise.all(['PREPARING'].map(s=>kitchenStatus(parent,s)))
    await kitchenStatus(parent,'READY')
    await request('ops/'+restaurant.id+'/cash',{cookie:manager.cookie,body:{orders:[parent]},key:randomUUID(),expected:201})
    await kitchenStatus(parent,'SERVED')
    await kitchenStatus(parent,'COMPLETED')
    assert.ok((await db.crmContact.findFirstOrThrow({where:{branchId:restaurant.id,userId:alice.id}})).completed>=1)
    assert.equal(await db.invoice.count({where:{orderId:parent}}),1)
    assert.ok(await db.stockMovement.count({where:{itemId:starter.id,kind:'CONSUMED'}})>0)
    const cursor=(await request('events/cursor')).payload.id
    await request('reviews',{cookie:alice.cookie,body:{type:'order',sourceId:parent,rating:1,body:'The meal arrived cold.'},expected:201})
    const ticket=await db.supportTicket.findFirstOrThrow({where:{branchId:restaurant.id,userId:alice.id,subject:'Low-rating review'}})
    const path='events?branchId='+restaurant.id+'&after='+cursor
    assert.ok((await request(path,{cookie:manager.cookie})).payload.some((e:{kind:string})=>e.kind==='feedback.received'))
    assert.ok(!(await request(path,{cookie:waiter.cookie})).payload.some((e:{kind:string})=>e.kind==='feedback.received'))
    await db.supportTicket.update({where:{id:ticket.id},data:{dueAt:new Date(Date.now()-1000)}})
    await eventually(()=>db.supportTicket.findUniqueOrThrow({where:{id:ticket.id}}),v=>v.status==='ESCALATED')
  })
  await t.test('17: inventory visibility follows committed stock changes',async()=>{
    const menu=(await request('listings/'+restaurant.slug)).payload.menuItems
    assert.equal(menu.find((m:{id:string})=>m.id===rice.id).available,false)
    const cursor=(await request('events/cursor')).payload.id
    await request('ops/'+restaurant.id+'/menu',{cookie:manager.cookie,body:{itemId:rice.id,name:rice.name,category:rice.category,
      description:rice.description,price:rice.price,taxBps:500,inclusive:false,stock:3,active:true},expected:201})
    assert.equal((await request('listings/'+restaurant.slug)).payload.menuItems.find((m:{id:string})=>m.id===rice.id).available,true)
    assert.ok((await request('events?branchId='+restaurant.id+'&after='+cursor)).payload.some((e:{kind:string})=>e.kind==='inventory.changed'))
  })
  await t.test('dining reservations enforce capacity, idempotency, cancellation and seating', async () => {
    const branch = await makeBranch('RESTAURANT', 'Reservation Fixture')
    await db.membership.create({ data: { userId: manager.id, businessId: branch.businessId, role: 'OWNER' } })
    await db.user.update({ where: { id: alice.id }, data: { email: alice.id + '@example.test' } })
    await db.user.update({ where: { id: bob.id }, data: { email: bob.id + '@example.test' } })
    const roster = 'ops/' + branch.id + '/reservations'
    const date = today(1)
    const availability = 'reservations/' + branch.id + '/slots?date=' + date
    await request(roster + '/settings', { cookie: manager.cookie, body: { enabled: true }, expected: 409 })
    await request(roster + '/settings', { cookie: alice.cookie, body: { enabled: true }, expected: 403 })
    const table = await db.diningTable.create({ data: { branchId: branch.id, label: 'R-01', seats: 6, qrCode: token() } })
    await request(roster + '/settings', { cookie: manager.cookie, body: { enabled: true }, expected: 201 })
    assert.deepEqual((await request(availability + '&partySize=7')).payload, [])
    assert.ok((await request(availability + '&partySize=6')).payload.includes('12:00'))
    const body = { branchId: branch.id, date, partySize: 6, time: '12:00' }
    await request('reservations', { body, expected: 401 })
    const attempts = [alice.cookie, bob.cookie].map(cookie => ({ cookie, key: randomUUID() }))
    const claims = await Promise.all(attempts.map(input => request('reservations', { ...input, body, expected: [201, 409] })))
    assert.deepEqual(claims.map(row => row.status).sort(), [201, 409])
    const winner = claims.findIndex(row => row.status === 201)
    const reservation = claims[winner].payload
    const retry = await request('reservations', { ...attempts[winner], body, expected: 201 })
    assert.equal(retry.payload.id, reservation.id)
    assert.equal((await request(availability + '&partySize=6')).payload.includes('12:00'), false)
    await request('me/reservations/' + reservation.id + '/cancel', { cookie: attempts[1-winner].cookie, body: {}, expected: 404 })
    assert.equal((await request(roster + '?date=' + date, { cookie: manager.cookie })).payload.rows[0].table.label, table.label)
    const stored = await db.diningReservation.findUniqueOrThrow({ where: { id: reservation.id } })
    await assert.rejects(db.diningReservation.create({ data: {
      branchId: branch.id, tableId: table.id, userId: bob.id, reference: 'TEST-' + randomUUID(),
      startsAt: stored.startsAt, endsAt: stored.endsAt, partySize: 6,
    } }), /no_overlapping_dining_reservations/)
    await request('me/reservations/' + reservation.id + '/cancel', { cookie: attempts[winner].cookie, body: {}, expected: 201 })
    assert.ok((await request(availability + '&partySize=6')).payload.includes('12:00'))
    await request(roster + '/settings', { cookie: manager.cookie, body: { enabled: false }, expected: 201 })
    await request(availability + '&partySize=6', { expected: 404 })

    const startsAt = new Date(Date.now() + 5 * 60000)
    const imminent = await db.diningReservation.create({ data: {
      branchId: branch.id, tableId: table.id, userId: alice.id, reference: 'TEST-' + randomUUID(), partySize: 2,
      startsAt, endsAt: new Date(startsAt.getTime() + 90 * 60000),
    } })
    const tableSession = 'ops/' + branch.id + '/tables/' + table.id + '/session'
    await request('me/reservations/' + imminent.id + '/cancel', { cookie: alice.cookie, body: {}, expected: 409 })
    await request(tableSession, { cookie: manager.cookie, body: { open: true }, expected: 409 })
    await request(roster + '/' + imminent.id, { cookie: manager.cookie, body: { status: 'NO_SHOW' }, expected: 409 })
    await request(roster + '/' + imminent.id, { cookie: manager.cookie, body: { status: 'SEATED' }, expected: 201 })
    assert.equal((await request('tables/' + table.qrCode)).payload.open, true)
    await request(tableSession, { cookie: manager.cookie, body: { open: false }, expected: 201 })
    assert.equal((await db.diningReservation.findUniqueOrThrow({ where: { id: imminent.id } })).status, 'COMPLETED')
  })

  await t.test('an event inquiry creates one linked CRM lead and stays private', async () => {
    const body = { branchId: hotel.id, kind: 'CORPORATE', eventDate: today(12), partySize: 60,
      email: 'events@example.test', details: 'A meeting room with lunch for the group.' }
    const key = randomUUID()
    await request('me/event-inquiries', { cookie: alice.cookie, body: { ...body, eventDate: today(-1) }, key, expected: 400 })
    const result = await request('me/event-inquiries', { cookie: alice.cookie, body, key, expected: 201 })
    const retry = await request('me/event-inquiries', { cookie: alice.cookie, body, key, expected: 201 })
    assert.equal(retry.payload.id, result.payload.id)
    assert.deepEqual((await request('me/event-inquiries', { cookie: bob.cookie })).payload, [])
    const inbox = 'ops/' + hotel.id + '/event-inquiries'
    await request(inbox, { cookie: waiter.cookie, expected: 403 })
    const rows = (await request(inbox, { cookie: manager.cookie })).payload
    assert.equal(rows.length, 1)
    assert.equal(rows[0].email, body.email)
    assert.equal(result.payload.email, undefined)
    await request(inbox + '/' + result.payload.id, { cookie: manager.cookie, body: { status: 'IN_PROGRESS' }, expected: 201 })
    const tracked = (await request('me/event-inquiries', { cookie: alice.cookie })).payload
    assert.equal(tracked[0].lead.status, 'IN_PROGRESS')
    const lead = await db.eventInquiry.findUniqueOrThrow({ where: { id: result.payload.id }, include: { lead: true } })
    assert.equal(lead.lead.branchId, hotel.id)
    assert.equal(lead.lead.kind, 'LEAD')
    assert.equal(lead.lead.status, 'IN_PROGRESS')
  })

  await t.test('19: hotel checkout revokes the folio and closes outstanding guest service requests',async()=>{
    bookingId=(await createBooking(alice.cookie,stay(0))).payload.id
    const path='ops/'+hotel.id+'/bookings/'+bookingId
    const checkedIn=await request(path+'/status',{cookie:manager.cookie,body:{status:'CHECKED_IN'},expected:201})
    const code=checkedIn.payload.guestCode
    assert.equal((await request('guest/'+code,{cookie:alice.cookie})).payload.id,bookingId)
    await request('guest/'+code,{cookie:bob.cookie,expected:404})
    const services='guest/'+code+'/services'
    const queue='ops/'+hotel.id+'/guest-services'
    await request(services,{cookie:bob.cookie,body:{kind:'TOWELS'},expected:404})
    await request(queue,{cookie:waiter.cookie,expected:403})
    const duplicate=await Promise.all([1,2].map(()=>request(services,{cookie:alice.cookie,body:{kind:'TOWELS'},expected:201})))
    const towels=duplicate[0].payload.id
    assert.equal(towels,duplicate[1].payload.id)
    await request(queue+'/'+towels,{cookie:manager.cookie,body:{status:'RESOLVED'},expected:409})
    await request(queue+'/'+towels,{cookie:manager.cookie,body:{status:'ACKNOWLEDGED'},expected:201})
    assert.equal((await request(services,{cookie:alice.cookie})).payload[0].status,'ACKNOWLEDGED')
    await request(queue+'/'+towels,{cookie:manager.cookie,body:{status:'RESOLVED'},expected:201})
    const pending=await request(services,{cookie:alice.cookie,body:{kind:'CLEANING'},expected:201})
    await request(path+'/status',{cookie:manager.cookie,body:{status:'CHECKED_OUT'},expected:409})
    await request(path+'/cash',{cookie:manager.cookie,body:{},expected:201})
    await request(path+'/status',{cookie:manager.cookie,body:{status:'CHECKED_OUT'},expected:201})
    await request('guest/'+code,{cookie:alice.cookie,expected:404})
    await request(services,{cookie:alice.cookie,body:{kind:'WATER'},expected:404})
    await request(queue+'/'+pending.payload.id,{cookie:manager.cookie,body:{status:'ACKNOWLEDGED'},expected:409})
    assert.equal((await db.hotelServiceRequest.findUniqueOrThrow({where:{id:pending.payload.id}})).status,'CANCELLED')
    assert.equal((await db.hotelServiceRequest.findUniqueOrThrow({where:{id:towels}})).status,'RESOLVED')
    assert.equal(await db.invoice.count({where:{bookingId}}),1)
  })
  await t.test('20: monthly reports match stored invoices and discounts',async()=>{
    const path='ops/'+restaurant.id+'/report?month='+today().slice(0,7)
    const payment=await db.payment.findFirstOrThrow({where:{orderId:parent,provider:'CASH'}})
    const refundPath='ops/'+restaurant.id+'/payments/'+payment.id+'/refund'
    const refundInput={amount:2500,reason:'Partial refund for a cold meal'}
    const refundKey=randomUUID()
    const refund=await request(refundPath,{cookie:manager.cookie,body:refundInput,key:refundKey,expected:201})
    const replay=await request(refundPath,{cookie:manager.cookie,body:refundInput,key:refundKey,expected:201})
    assert.equal(refund.payload.id,replay.payload.id)
    await request(refundPath,{cookie:manager.cookie,body:{amount:payment.amount,reason:'Exceeds remaining balance'},key:randomUUID(),expected:409})
    const report=(await request(path,{cookie:manager.cookie})).payload
    assert.equal(report.refunds._sum.amount,2500)
    const rows=await db.invoice.findMany({where:{branchId:restaurant.id}})
    assert.equal(report.invoices._count,rows.length)
    for(const field of ['net','tax','discount','total'] as const) assert.equal(report.invoices._sum[field],rows.reduce((s,r)=>s+r[field],0))
  })
  await t.test('21: developer deletion is refused and audited',async()=>{
    await request('platform/developer/database/delete',{cookie:developer.cookie,body:{table:'Order'},expected:403})
    assert.equal(await db.auditEvent.count({where:{action:'developer.delete.denied',userId:developer.id}}),1)
    assert.ok(await db.order.findUnique({where:{id:firstOrderId}}))
  })
  await t.test('24: combined bills require both owners and allocate each captured amount exactly once',async()=>{
    const order=(await createOrder(alice.cookie,bodyFor(restaurant.id,dessert.id,{mode:'DINE_IN',tableGuestId:guestA}))).payload
    const orders=[order.id,second],path='ops/'+restaurant.id+'/cash'
    await request('orders/'+second+'/bill-consent',{cookie:bob.cookie,body:{authorized:true},expected:201})
    await request(path,{cookie:manager.cookie,body:{orders},key:randomUUID(),expected:403})
    await request('orders/'+order.id+'/bill-consent',{cookie:alice.cookie,body:{authorized:true},expected:201})
    const key=randomUUID()
    const record=await request(path,{cookie:manager.cookie,body:{orders},key,expected:201})
    const duplicate=await request(path,{cookie:manager.cookie,body:{orders},key,expected:201})
    assert.deepEqual(record.payload,duplicate.payload)
    const paid=await db.payment.findMany({where:{orderId:{in:orders}}})
    assert.equal(paid.length,2)
    assert.equal(paid.reduce((s,p)=>s+p.amount,0),order.total+(await db.order.findUniqueOrThrow({where:{id:second}})).total)
  })
  await t.test('25: complimentary voucher consumes stock and creates a zero-total invoice',async()=>{
    const voucher=await db.voucher.create({data:{branchId:restaurant.id,code:'FREE',amount:complimentary.price,remaining:1}})
    const order=(await createOrder(alice.cookie,bodyFor(restaurant.id,complimentary.id,{voucher:voucher.code}))).payload
    assert.equal(order.total,0)
    await kitchenStatus(order.id,'ACCEPTED');await kitchenStatus(order.id,'PREPARING');await kitchenStatus(order.id,'READY');await kitchenStatus(order.id,'COMPLETED')
    const invoice=await db.invoice.findUniqueOrThrow({where:{orderId:order.id}})
    assert.equal(invoice.total,0)
    assert.equal(invoice.discount,complimentary.price)
    assert.equal((await db.menuItem.findUniqueOrThrow({where:{id:complimentary.id}})).stock,complimentary.stock-1)
    assert.equal(await db.auditEvent.count({where:{action:'order.complimentary',entityId:order.id}}),1)
  })
  await t.test('owner overview stays branch-scoped and counts real orders and invoices', async () => {
    const path = 'ops/' + restaurant.id + '/overview'
    await request(path, { cookie: waiter.cookie, expected: 403 })
    await request('ops/' + foreign.id + '/overview', { cookie: manager.cookie, expected: 403 })
    const result = (await request(path, { cookie: manager.cookie })).payload
    const orders = await db.order.count({ where: { branchId: restaurant.id, status: { notIn: ['EXPIRED', 'CANCELLED', 'HELD'] } } })
    const invoiced = await db.invoice.aggregate({ where: { branchId: restaurant.id }, _sum: { total: true } })
    assert.equal(result.orders, orders)
    assert.equal(result.invoiced, invoiced._sum.total ?? 0)
    assert.equal(result.recentOrders.length, Math.min(5, orders))
    assert.equal(result.trend.length, 7)
    assert.equal(result.trend.at(-1).day, today())
    assert.equal(result.trend.at(-1).orders, orders)
    assert.ok(result.topItems.length > 0)
  })

})
after(()=>db.$disconnect())
