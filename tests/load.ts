import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { db } from '../packages/database/client'
import { digest,token } from '../packages/auth'
import { appPorts } from '../packages/testing'

async function main() {
  assert.equal(process.env.AUREVIA_TEST_DATABASE,'true','Use a designated test database.')
  const {api}=appPorts()
  const next=()=>new Date(Date.now()+86400000).toISOString().slice(0,10)
  const later=()=>new Date(Date.now()+172800000).toISOString().slice(0,10)
  const manager=await db.user.create({data:{name:'Load Test Staff'}})
  const guest=await db.user.create({data:{name:'Load Test Customer'}})
  async function session(id:string) {
    const value=token()
    await db.authSession.create({data:{userId:id,tokenHash:digest(value),expiresAt:new Date(Date.now()+600000)}})
    return 'aurevia_session='+value
  }
  const [staffCookie,guestCookie]=await Promise.all([session(manager.id),session(guest.id)])
  async function branch(type:string) {
    return db.branch.create({data:{name:'Load test '+type,slug:'load-'+randomUUID(),type,city:'Pune',locality:'Fixture',address:'Fixture',
      category:'Test',description:'Load test workspace',sortOrder:9999,image:'/images/table.jpg',published:true,business:{create:{name:'Load test '+type}}}})
  }
  const [restaurant,hotel]=await Promise.all([branch('RESTAURANT'),branch('HOTEL')])
  await db.membership.create({data:{userId:manager.id,businessId:restaurant.businessId,role:'OWNER'}})
  const dish=await db.menuItem.create({data:{branchId:restaurant.id,name:'Only available dish',description:'Load test',category:'Lunch',stock:1,price:32000}})
  const room=await db.roomType.create({data:{branchId:hotel.id,name:'One room',description:'Load test',rate:530000,maxGuests:2,airConditioned:true,rooms:{create:{number:'01'}}}})
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7)
  const post=(path:string,body:unknown)=>fetch(api+'/'+path,{method:'POST',headers:{Cookie:guestCookie,'X-Aurevia-Client':'1',
    'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)}).then(r=>r.status)
  const start=performance.now()
  const [orders,bookings,reports,reads]=await Promise.all([
    Promise.all(Array.from({length:12},()=>post('orders',{branchId:restaurant.id,mode:'TAKEAWAY',items:[{itemId:dish.id,quantity:1}]}))),
    Promise.all(Array.from({length:12},()=>post('bookings',{branchId:hotel.id,typeId:room.id,arrival:next(),departure:later(),guests:1,email:'load@example.net'}))),
    Promise.all(Array.from({length:20},()=>fetch(api+'/ops/'+restaurant.id+'/report?month='+month,{headers:{Cookie:staffCookie}}).then(r=>r.status))),
    Promise.all(Array.from({length:20},()=>fetch(api+'/listings?limit=8').then(r=>r.status))),
  ])
  for(const group of [orders,bookings]) assert.deepEqual([...group].sort(),[201,...Array(11).fill(409)])
  for(const group of [reports,reads]) assert.ok(group.every(status=>status===200),String(group))
  console.log('64 concurrent requests in '+Math.round(performance.now()-start)+'ms. Exactly one order and one booking succeeded.')
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>db.$disconnect())
