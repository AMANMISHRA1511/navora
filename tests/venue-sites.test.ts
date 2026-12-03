import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {request as httpRequest} from 'node:http'
import {request as httpsRequest} from 'node:https'
import { createSocket } from 'node:dgram'
import test,{after} from 'node:test'
import { domainName } from '../packages/config/domains'
import { appPorts } from '../packages/testing'
import { db } from '../packages/database/client'

const {api,web}=appPorts()
const password=process.env.DEV_PASSWORD??'AureviaLocal!2026'
type Request={cookie?:string;body?:object;expected?:number|number[];host?:string;origin?:string;headers?:Record<string,string>;key?:boolean}
async function send(base:string,path:string,{cookie,body,expected,host,origin,headers,key}:Request={}) {
  const url=new URL(base+path)
  const transport=url.protocol==='https:'?httpsRequest:httpRequest
  const result=await new Promise<{status:number;headers:import('node:http').IncomingHttpHeaders;text:string}>((resolve,reject)=>{
    const req=transport(url,{method:body?'POST':'GET',headers:{
      ...(cookie?{Cookie:cookie}:{}),...(host?{Host:host}:{}),...(origin?{Origin:origin}:{}),...headers,
      ...(key?{'Idempotency-Key':randomUUID()}:{}),
      ...(body?{'X-Aurevia-Client':'1','Content-Type':'application/json'}:{}),
    }},response=>{
      const chunks:Buffer[]=[]
      response.on('data',chunk=>chunks.push(chunk))
      response.on('error',reject)
      response.on('end',()=>resolve({status:response.statusCode??0,headers:response.headers,text:Buffer.concat(chunks).toString('utf8')}))
    })
    req.on('error',reject)
    req.end(body?JSON.stringify(body):undefined)
  })
  const statuses=Array.isArray(expected)?expected:[expected??(body?201:200)]
  assert.ok(statuses.includes(result.status),`${path} HTTP ${result.status} ${result.text.slice(0,300)}`)
  return {text:result.text,cookie:result.headers['set-cookie']?.[0]?.split(';')[0],headers:result.headers,
    json:()=>JSON.parse(result.text)}
}

async function dnsFixture(port:number) {
  const entries=new Map<string,string>()
  const socket=createSocket('udp4')
  socket.on('message',(message,sender)=>{
    if(message.length<17) return
    let pos=12
    const labels:string[]=[]
    while(message[pos]&&pos+message[pos]+1<message.length) {
      const size=message[pos++]
      labels.push(message.subarray(pos,pos+size).toString('ascii'))
      pos+=size
    }
    if(pos+5>message.length||message.readUInt16BE(pos+1)!==16) return
    const reply=Buffer.alloc(12)
    reply.writeUInt16BE(message.readUInt16BE(0),0)
    reply.writeUInt16BE(0x8180,2)
    reply.writeUInt16BE(1,4)
    const entry=entries.get(labels.join('.'))
    if(entry) reply.writeUInt16BE(1,6)
    const question=message.subarray(12,pos+5)
    if(!entry) {socket.send(Buffer.concat([reply,question]),sender.port,sender.address);return}
    const data=Buffer.from(entry)
    const answer=Buffer.alloc(13)
    answer.writeUInt16BE(0xc00c,0)
    answer.writeUInt16BE(16,2)
    answer.writeUInt16BE(1,4)
    answer.writeUInt16BE(data.length+1,10)
    answer[12]=data.length
    socket.send(Buffer.concat([reply,question,answer,data]),sender.port,sender.address)
  })
  await new Promise<void>((accept,reject)=>{socket.once('error',reject);socket.bind(port,'127.0.0.1',accept)})
  return {entries,close:()=>socket.close()}
}

test('accepts domain names and rejects hosts that cannot represent a public site',()=>{
  assert.equal(domainName('WWW.Example.IN.'),'www.example.in')
  assert.equal(domainName('café.example.in'),'xn--caf-dma.example.in')
  for(const host of ['localhost','127.0.0.1','x.local','https://example.in','x.in:80','u@x.in','x..in','-a.in','x.in/path'])
    assert.equal(domainName(host),null,host)
})

test('instant branded sites, DNS verification, tenant routing and shared operations',async t=>{
  assert.equal(process.env.AUREVIA_TEST_DATABASE,'true')
  const dns=await dnsFixture(Number(process.env.TEST_SITE_DNS_PORT??55354))
  t.after(()=>dns.close())
  const signIn=(email:string)=>send(api,'/auth/login',{body:{email:email+'@aurevia.example',password}})
  const owner=(await signIn('manager')).cookie
  const guest=(await signIn('guest')).cookie
  const chef=(await signIn('chef')).cookie
  const admin=(await signIn('admin')).cookie
  assert.ok(owner&&guest&&admin&&chef)
  const [restaurant,hotel]=await Promise.all([
    db.branch.findUniqueOrThrow({where:{slug:'ember-and-olive'}}),
    db.branch.findUniqueOrThrow({where:{slug:'the-wildfern-house'}}),
  ])
  const ownerPath=(branch:string)=>'/ops/'+branch+'/site'
  const suffix=randomUUID().slice(0,8)
  const restaurantHost='ember-site-qa-'+suffix+'.in'
  const hotelHost='wildfern-site-qa-'+suffix+'.in'
  const customWeb=(host:string,path:string,data:Request={})=>send(web,path,{...data,host})
  const branchLink=(slug:string)=>'/site/'+slug

  await t.test('the website is granted immediately with a new listing, held checkout waits for approval',async()=>{
    const body={name:'Instant Website '+suffix,type:'RESTAURANT',city:'Pune',locality:'Test Road',category:'Indian',
      address:'Avenue Road',description:'A sample branch for website acceptance testing',createWebsite:true}
    const {branch}=(await send(api,'/businesses',{cookie:owner,body})).json()
    assert.equal(branch.published,false)
    const preview=await send(web,branchLink(branch.slug))
    assert.match(preview.text,/Opening soon/)
    assert.match(preview.text,/Instant Website/)
    assert.ok(!preview.text.includes('sample branch for website acceptance testing'))
    const accountPage=await send(web,branchLink(branch.slug)+'/account',{expected:[200,404]})
    assert.match(accountPage.text,/could not be found|NEXT_HTTP_ERROR_FALLBACK;404/)
  })

  await t.test('just the owner can set appearance, get the app and stage a domain',async()=>{
    await send(api,ownerPath(restaurant.id),{cookie:chef,body:{},expected:403})
    await send(api,ownerPath(restaurant.id),{cookie:owner,body:{playStoreUrl:'https://fake.invalid/store/apps/details?id=com.test'},expected:400})
    await send(api,ownerPath(restaurant.id),{cookie:owner,body:{
      displayName:'Ember Kitchen Online',accent:'#5c2452',playStoreUrl:'https://play.google.com/store/apps/details?id=com.navora.ember',
      indusStoreUrl:'https://www.indusappstore.com/apps/testapp',
    }})
    await send(api,ownerPath(hotel.id),{cookie:owner,body:{displayName:'Wildfern Direct'}})
    const page=await send(web,branchLink(restaurant.slug))
    assert.match(page.text,/Ember Kitchen Online/)
    assert.match(page.text,/Our menu/)
    const app=await send(web,branchLink(restaurant.slug)+'/app')
    assert.match(app.text,/Google Play/)
    assert.match(app.text,/Indus Appstore/)
    const manifest=(await send(web,branchLink(restaurant.slug)+'/app.webmanifest')).json()
    assert.equal(manifest.name,'Ember Kitchen Online')
    assert.equal(manifest.scope,branchLink(restaurant.slug))
    const icon=await fetch(web+manifest.icons[1].src)
    assert.equal(icon.status,200)
    const png=Buffer.from(await icon.arrayBuffer())
    assert.equal(png.readUInt32BE(16),512)
    assert.equal(png.readUInt32BE(20),512)
    const sw=await send(web,branchLink(restaurant.slug)+'/app-worker')
    assert.equal(sw.headers['service-worker-allowed'],branchLink(restaurant.slug))
  })

  await t.test('a valid DNS challenge enables the issued domain and protects the route',async()=>{
    for(const [branch,host] of [[restaurant.id,restaurantHost],[hotel.id,hotelHost]]) {
      await send(api,'/venue-sites/tls?domain='+host,{expected:404})
      const previous=(await send(api,ownerPath(branch),{cookie:owner})).json().site.activeHost
      const {site}=(await send(api,ownerPath(branch)+'/domain',{cookie:owner,body:{hostname:host}})).json()
      assert.equal(site.activeHost,previous)
      assert.ok(site.dnsToken)
      await customWeb(host,'/',{expected:404})
      dns.entries.set('_navora.'+host,'navora-site=different')
      await send(api,ownerPath(branch)+'/domain/verify',{cookie:owner,body:{},expected:409})
      dns.entries.set('_navora.'+host,'navora-site='+site.dnsToken)
      const verified=(await send(api,ownerPath(branch)+'/domain/verify',{cookie:owner,body:{}})).json()
      assert.equal(verified.site.activeHost,host)
      await send(api,'/venue-sites/tls?domain='+host)
      const publicSite=(await send(api,'/venue-sites/domain/'+host)).json()
      assert.equal(publicSite.branch.id,branch)
      assert.equal(publicSite.dnsToken,undefined)
      assert.equal((await customWeb(host,'/app.webmanifest')).json().scope,'/')
      await customWeb(host,'/dashboard',{expected:404})
      await customWeb(host,'/backend/ops/branches',{cookie:owner,expected:404})
    }
    await customWeb('unclaimed-'+suffix+'.in','/backend/listings/'+restaurant.slug,{expected:404})
    const home=await customWeb(restaurantHost,'/')
    assert.match(home.text,/Ember Kitchen Online/)
    assert.match(home.text,/href="\/app"/)
    assert.ok(!home.text.includes('Taste India, The Navora Way'))
  })

  await t.test('custom site orders and bookings use shared ops, scoped cookies and branch inventory',async()=>{
    const register=(host:string)=>customWeb(host,'/backend/auth/guest',{body:{name:'Site Guest'},origin:'https://'+host})
    const restCookie=(await register(restaurantHost)).cookie
    const hotelCookie=(await register(hotelHost)).cookie
    assert.ok(restCookie&&hotelCookie)
    assert.equal((await send(api,'/auth/me',{cookie:restCookie})).json(),null)
    assert.equal((await customWeb(hotelHost,'/backend/auth/me',{cookie:restCookie})).json(),null)
    await send(api,'/auth/me',{headers:{'x-navora-shop-host':restaurantHost},cookie:restCookie,expected:403})
    await customWeb(restaurantHost,'/backend/listings/'+hotel.slug,{expected:404})
    await customWeb(restaurantHost,'/backend/auth/logout',{cookie:restCookie,origin:'https://other.in',body:{},expected:403})
    const item=await db.menuItem.findFirstOrThrow({where:{branchId:restaurant.id,active:true,stock:{gt:0}}})
    const orderBody={branchId:restaurant.id,mode:'TAKEAWAY',items:[{itemId:item.id,quantity:1}]}
    const order=(await customWeb(restaurantHost,'/backend/orders',{cookie:restCookie,key:true,body:orderBody})).json()
    assert.ok((await send(api,'/ops/'+restaurant.id+'/orders',{cookie:owner})).json().some((row:{id:string})=>row.id===order.id))
    assert.equal((await customWeb(restaurantHost,'/backend/orders/'+order.id+'/timing',{cookie:restCookie})).json().prepMinutes,item.prepMinutes)
    await customWeb(restaurantHost,'/backend/orders',{cookie:restCookie,body:{...orderBody,branchId:hotel.id},key:true,expected:404})
    const tableDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(Date.now()+5*86_400_000))
    const tableTimes=(await customWeb(restaurantHost,'/backend/reservations/'+restaurant.id+'/slots?date='+tableDate+'&partySize=2')).json()
    assert.ok(tableTimes.length>0)
    const reservationBody={branchId:restaurant.id,date:tableDate,partySize:2,time:tableTimes[0]}
    await customWeb(restaurantHost,'/backend/reservations',{cookie:restCookie,key:true,body:reservationBody,expected:403})
    const tableCookie=(await customWeb(restaurantHost,'/backend/auth/login',{body:{email:'guest@aurevia.example',password}})).cookie
    assert.ok(tableCookie)
    const reservation=(await customWeb(restaurantHost,'/backend/reservations',{cookie:tableCookie,key:true,body:reservationBody})).json()
    assert.ok(reservation.reference)
    const roomType=await db.roomType.findFirstOrThrow({where:{branchId:hotel.id}})
    const date=(days:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(Date.now()+days*86_400_000))
    const booking=(await customWeb(hotelHost,'/backend/bookings',{cookie:hotelCookie,key:true,body:{
      branchId:hotel.id,typeId:roomType.id,arrival:date(5),departure:date(7),guests:1,email:'test@example.net',
    }})).json()
    assert.ok((await send(api,'/ops/'+hotel.id+'/bookings',{cookie:owner})).json().some((row:{id:string})=>row.id===booking.id))
    assert.equal((await customWeb(hotelHost,'/backend/bookings/'+booking.id,{cookie:hotelCookie})).json().branchId,hotel.id)
    await customWeb(hotelHost,'/backend/bookings/'+booking.id,{cookie:restCookie,expected:401})
  })

  await t.test('unpublishing a listing disables the custom domain and keeps an instant preview',async check=>{
    check.after(()=>send(api,'/platform/admin/listings/'+hotel.id,{cookie:admin,body:{published:true}}))
    await send(api,'/platform/admin/listings/'+hotel.id,{cookie:admin,body:{published:false}})
    await send(api,'/venue-sites/tls?domain='+hotelHost,{expected:404})
    await customWeb(hotelHost,'/',{expected:404})
    assert.match((await send(web,branchLink(hotel.slug))).text,/Opening soon/)
  })
})
after(()=>db.$disconnect())
