import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common'
import { Resolver } from 'node:dns/promises'
import { domainName, configuredHost } from '../../../packages/config/domains'
import { storefrontSecret } from '../../../packages/config/storefront-signature'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { token } from '../../../packages/auth'
import { audit } from '../../../packages/observability'
import { id } from '../../../packages/validation'
import { z } from 'zod'
import { actor, ownerAccess, parse, throttle, type Request } from './security'

const siteBranch={id:true,slug:true,name:true,type:true,published:true,city:true,image:true,description:true} as const
const profile={displayName:true,accent:true,playStoreUrl:true,indusStoreUrl:true,activeHost:true} as const
const storeUrl=(hosts:string[],path:RegExp)=>z.url().max(500).refine(value=>{
  const url=new URL(value)
  return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&hosts.includes(url.hostname)&&path.test(url.pathname)
},'Enter a link to the app in the official store.')
const appearance=z.object({
  displayName:z.string().trim().min(2).max(100).nullable().default(null),
  accent:z.string().regex(/^#[0-9a-f]{6}$/i).default('#652855'),
  playStoreUrl:storeUrl(['play.google.com'],/^\/store\/apps\/details$/).nullable().default(null),
  indusStoreUrl:storeUrl(['www.indusappstore.com','indusappstore.com'],/^\/[^/]+/).nullable().default(null),
})
const resolver=new Resolver({timeout:1700,tries:2})
if(process.env.NODE_ENV!=='production'&&process.env.NAVORA_TEST_DNS_SERVER) resolver.setServers([process.env.NAVORA_TEST_DNS_SERVER])
const settings=(site:Awaited<ReturnType<typeof db.venueSite.findUnique>>)=>({
  site,dnsTarget:domainName(process.env.NAVORA_DOMAIN_TARGET??''),
  domainsEnabled:Boolean(storefrontSecret()),
})
const canRoute=(host:string)=>db.venueSite.findFirst({
  where:{activeHost:host,verifiedAt:{not:null},branch:{published:true}},select:{...profile,branch:{select:siteBranch}},
})

@Controller()
export class VenueSitesController {
  @Get('ops/:branch/site')
  async owned(@Req() req:Request,@Param('branch') value:string) {
    const branch=await ownerAccess(await actor(req),parse(id,value))
    return settings(await db.venueSite.findUnique({where:{branchId:branch.id}}))
  }

  @Post('ops/:branch/site')
  async create(@Req() req:Request,@Param('branch') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await ownerAccess(user,parse(id,value))
    const input=parse(appearance,body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const site=await tx.venueSite.upsert({where:{branchId:branch.id},create:{branchId:branch.id,...input},update:input})
      await audit(tx,'venue.site.saved',user.id,branch.id,branch.id)
      return settings(site)
    })
  }

  @Post('ops/:branch/site/domain')
  async requestHost(@Req() req:Request,@Param('branch') value:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await ownerAccess(user,parse(id,value))
    const {hostname}=parse(z.object({hostname:z.string().max(254).nullable()}),body)
    const host=hostname===null?null:domainName(hostname)
    if(hostname!==null&&!host) reject(400,'Enter a public domain name such as www.yourvenue.in.')
    if(host&&(host===configuredHost(process.env.SITE_URL)||host===domainName(process.env.NAVORA_DOMAIN_TARGET??'')))
      reject(400,'Choose your own domain name.')
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const existing=await tx.venueSite.findUnique({where:{branchId:branch.id}})
      if(!existing) reject(409,'Create the venue website first.')
      if(host&&host===existing.requestedHost) return settings(existing)
      const data=host?{requestedHost:host,dnsToken:token()}:{requestedHost:null,dnsToken:null,activeHost:null,verifiedAt:null}
      const site=await tx.venueSite.update({where:{branchId:branch.id},data})
      await audit(tx,host?'venue.domain.requested':'venue.domain.disconnected',user.id,branch.id,branch.id)
      return settings(site)
    })
  }

  @Post('ops/:branch/site/domain/verify')
  async verifyHost(@Req() req:Request,@Param('branch') value:string) {
    const user=await actor(req)
    const branch=await ownerAccess(user,parse(id,value))
    throttle('domain-verification:'+user.id,12)
    const site=await db.venueSite.findUnique({where:{branchId:branch.id},select:{requestedHost:true,dnsToken:true}})
    if(!site?.requestedHost||!site.dnsToken) reject(409,'Add a domain to get a DNS verification record.')
    const {requestedHost,dnsToken}=site
    const records=await resolver.resolveTxt('_navora.'+requestedHost).catch(()=>[] as string[][])
    if(!records.some(parts=>parts.join('')==='navora-site='+dnsToken)) reject(409,'The Navora TXT record was not found. Check the record and allow time for DNS updates.')
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const existing=await tx.venueSite.findUnique({where:{activeHost:requestedHost},select:{branchId:true}})
      if(existing&&existing.branchId!==branch.id) reject(409,'This domain is already connected to a venue.')
      const updated=await tx.venueSite.updateMany({where:{branchId:branch.id,requestedHost,dnsToken},data:{
        activeHost:requestedHost,verifiedAt:new Date(),
      }})
      if(!updated.count) reject(409,'The domain settings changed. Check the new DNS record.')
      await audit(tx,'venue.domain.verified',user.id,branch.id,branch.id)
      return settings(await tx.venueSite.findUnique({where:{branchId:branch.id}}))
    })
  }

  @Get('venue-sites/tls')
  async tls(@Query('domain') value:unknown) {
    const host=typeof value==='string'?domainName(value):null
    if(!storefrontSecret()||!host||!await canRoute(host)) reject(404,'Domain not connected.')
    return {allowed:true}
  }

  @Get('venue-sites/domain/:hostname')
  async route(@Param('hostname') value:string) {
    const host=domainName(value)
    const site=Boolean(storefrontSecret())&&host?await canRoute(host):null
    if(!site) reject(404,'No venue website is connected to this domain.')
    return site
  }

  @Get('venue-sites/:slug')
  async bySlug(@Param('slug') slug:string) {
    const site=await db.venueSite.findFirst({where:{branch:{slug}},select:{...profile,branch:{select:siteBranch}}})
    if(!site) reject(404,'Venue website not found.')
    if(!site.branch.published) {
      return {...site,activeHost:null,playStoreUrl:null,indusStoreUrl:null,
        branch:{...site.branch,description:'',image:''}}
    }
    return {...site,activeHost:storefrontSecret()?site.activeHost:null}
  }
}
