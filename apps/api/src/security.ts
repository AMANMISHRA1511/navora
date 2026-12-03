import { storefrontHostHeader } from '../../../packages/config/storefront-signature'
import { db } from '../../../packages/database/client'
import { audit } from '../../../packages/observability'
import { checkPassword, digest, hashPassword, permissions, token } from '../../../packages/auth'
import { nowPlus, sessionDuration } from '../../../packages/config'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import type { z } from 'zod'
import { id as zBranchId } from '../../../packages/validation'

export const cookieName = process.env.SECURE_COOKIES==='true' ? '__Host-aurevia' : 'aurevia_session'
export const cookie = (value: string, lifespan = sessionDuration/1000) =>
  `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${lifespan}${process.env.SECURE_COOKIES==='true'?'; Secure':''}`
export type Request = { headers: Record<string, string|string[]|undefined>, ip: string, rawBody?: Buffer }
export function header(req: Request, name: string) {
  const value = req.headers[name]
  return typeof value==='string' ? value : undefined
}
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) reject(400,result.error.issues.map(i=>i.message).join(' '))
  return result.data
}
export const shopHost=(req:Request)=>header(req,storefrontHostHeader)??null
export async function sessionForRequest(req:Request) {
  const host=shopHost(req)
  const session=await readSession(header(req,'cookie'),host)
  if(session&&host) return {...session,user:{...session.user,memberships:[],platformRole:null}}
  return session
}
export async function readSession(cookies?: string, storefrontHost:string|null=null) {
  const value = cookies?.split(/;\s*/).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1)
  if (!value || !/^[\w-]{43}$/.test(value)) return null
  return db.authSession.findFirst({where:{storefrontHost,tokenHash:digest(value),expiresAt:{gt:new Date()}},include:{user:{include:{memberships:{include:{business:true,branch:true}}}}}})
}
export async function actor(req: Request) {
  const session = await sessionForRequest(req)
  if (!session) reject(401,'Sign in to continue.')
  if (session.user.mustChangePassword) reject(403,'Change your temporary password to continue.')
  return session.user
}
export type Actor = Awaited<ReturnType<typeof actor>>
export function publicUser(user: Actor) {
  return {id:user.id,name:user.name,email:user.email,username:user.username,platformRole:user.platformRole,
    mustChangePassword:user.mustChangePassword,canRegisterVenues:Boolean(user.email||user.managedOwner),
    memberships:user.memberships.map(m=>({businessId:m.businessId,business:m.business.name,branchId:m.branchId,role:m.role}))}
}
export async function createSession(userId: string, storefrontHost:string|null=null) {
  const key = token()
  await db.authSession.create({data:{userId,storefrontHost,tokenHash:digest(key),expiresAt:nowPlus(sessionDuration)}})
  return key
}
export async function signIn(where: {email:string}|{username:string}, password: string, storefrontHost:string|null=null) {
  const user = await db.user.findUnique({where})
  // Run the password hash for unknown addresses as well to reduce account-enumeration signals.
  const matched = user?.passwordHash ? await checkPassword(user.passwordHash,password) : await hashPassword(password).then(()=>false)
  if (!user || !matched) {
    await audit(db,'auth.denied')
    return reject(401,'The login or password is incorrect.')
  }
  return atomic(async tx=>{
    await lock(tx,'auth-user:'+user.id)
    const current=await tx.user.findUniqueOrThrow({where:{id:user.id}})
    if(current.passwordHash!==user.passwordHash) reject(401,'The login or password is incorrect.')
    const key=token()
    await tx.authSession.create({data:{userId:user.id,storefrontHost,tokenHash:digest(key),expiresAt:nowPlus(sessionDuration)}})
    await audit(tx,'auth.signed_in',user.id)
    return {user:current,key}
  })
}
export function can(user: Actor, branch: {id:string,businessId:string}, action: string) {
  return user.memberships.some(m=>m.businessId===branch.businessId &&
    (!m.branchId || m.branchId===branch.id) && permissions[m.role]?.includes(action))
}
export async function branchAccess(user: Actor, branchId: string, action: string) {
  const branch = await db.branch.findUnique({where:{id:branchId}})
  if (!branch || !can(user,branch,action)) reject(403,'You do not have access to this branch.')
  return branch
}
export async function ownerAccess(user: Actor, branchId: string) {
  const branch=await branchAccess(user,branchId,'manage')
  if(!user.memberships.some(member=>member.role==='OWNER'&&member.businessId===branch.businessId&&(!member.branchId||member.branchId===branch.id)))
    reject(403,'This action requires the venue owner.')
  return branch
}
export function allowInvoice(user:Actor,branch:{id:string;businessId:string},customerId?:string) {
  return user.id===customerId||['cashier','hotel','reports'].some(permission=>can(user,branch,permission))
}
export function platform(user: Actor, ...roles: string[]) {
  if (!user.platformRole || !roles.includes(user.platformRole)) reject(403,'This area requires platform access.')
}
export const origins = () => (process.env.WEB_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000').split(',').map(v=>v.trim())

const buckets = new Map<string, {count:number,expires:number}>()
export function throttle(key: string, limit: number) {
  const now=Date.now()
  if (buckets.size>10000) for (const [k,v] of buckets) if (v.expires<now) buckets.delete(k)
  const old=buckets.get(key)
  if (!old || old.expires<now) {
    if (!old && buckets.size>=20000) reject(429,'Too many requests. Try again shortly.')
    buckets.set(key,{count:1,expires:now+60000})
  } else if (++old.count>limit) reject(429,'Too many requests. Try again shortly.')
}

export const optionalBranch=(value:unknown)=>value===undefined?undefined:parse(zBranchId,value)
