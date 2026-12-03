import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common'
import { z } from 'zod'
import { checkPassword, digest, hashPassword, token } from '../../../packages/auth'
import { nowPlus, sessionDuration } from '../../../packages/config'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { audit } from '../../../packages/observability'
import { managedStaffRoles } from '../../../packages/types/owner'
import { id, name, secret, username } from '../../../packages/validation'
import { actor, branchAccess, cookie, header, ownerAccess, parse, platform, readSession, throttle, type Request } from './security'

const profile = z.object({username,name})
const details = {id:true,name:true,username:true,mustChangePassword:true} as const
const makePassword = () => 'Nv!' + token().slice(0,22)
const workFields = {id:true,branchId:true,clockIn:true,clockOut:true} as const

@Controller()
export class StaffAccountsController {
  @Post('auth/change-password')
  async change(@Req() req:Request,@Body() body:unknown,@Res({passthrough:true}) res:{header:(key:string,value:string)=>void}) {
    const session=await readSession(header(req,'cookie'))
    if(!session?.user.passwordHash) reject(401,'Sign in first.')
    throttle('change-password:'+session.userId,10)
    const {currentPassword,newPassword}=parse(z.object({currentPassword:secret,newPassword:secret}).refine(
      value=>value.currentPassword!==value.newPassword,'Choose a different password.'),body)
    if(!await checkPassword(session.user.passwordHash,currentPassword)) reject(401,'The current password is incorrect.')
    const passwordHash=await hashPassword(newPassword)
    const key=await atomic(async tx=>{
      await lock(tx,'auth-user:'+session.userId)
      const current=await tx.authSession.findUnique({where:{id:session.id},include:{user:true}})
      if(!current||current.user.passwordHash!==session.user.passwordHash) reject(401,'Sign in again.')
      await tx.user.update({where:{id:session.userId},data:{passwordHash,mustChangePassword:false}})
      await tx.authSession.deleteMany({where:{userId:session.userId}})
      const value=token()
      await tx.authSession.create({data:{userId:session.userId,tokenHash:digest(value),expiresAt:nowPlus(sessionDuration)}})
      await audit(tx,'auth.password_changed',session.userId)
      return value
    })
    res.header('Set-Cookie',cookie(key))
    return {ok:true}
  }

  @Get('platform/owner-accounts')
  async owners(@Req() req:Request) {
    platform(await actor(req),'ADMIN')
    return db.user.findMany({where:{managedOwner:true},select:details,orderBy:{createdAt:'desc'},take:100})
  }

  @Post('platform/owner-accounts')
  async createOwner(@Req() req:Request,@Body() body:unknown) {
    const admin=await actor(req)
    platform(admin,'ADMIN')
    throttle('provision:'+admin.id,20)
    const input=parse(profile,body)
    const temporaryPassword=makePassword()
    const passwordHash=await hashPassword(temporaryPassword)
    const user=await atomic(async tx=>{
      const row=await tx.user.create({data:{...input,managedOwner:true,mustChangePassword:true,passwordHash},select:details})
      await audit(tx,'owner.provisioned',admin.id,undefined,row.id)
      return row
    })
    return {user,temporaryPassword}
  }

  @Post('platform/owner-accounts/:user/reset')
  async resetOwner(@Req() req:Request,@Param('user') raw:string) {
    const admin=await actor(req)
    platform(admin,'ADMIN')
    return this.reset(admin.id,parse(id,raw),null)
  }

  @Get('ops/:branch/staff-accounts')
  async staff(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await ownerAccess(await actor(req),parse(id,raw))
    return db.user.findMany({where:{managedBranchId:branch.id},select:{...details,memberships:{
      where:{branchId:branch.id},select:{role:true},
    }},orderBy:{name:'asc'},take:150})
  }

  @Post('ops/:branch/staff-accounts')
  async createStaff(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const owner=await actor(req)
    const branch=await ownerAccess(owner,parse(id,raw))
    throttle('provision:'+owner.id,20)
    const {role,...input}=parse(profile.extend({role:z.enum(managedStaffRoles)}),body)
    if(role==='DELIVERY_CAPTAIN'&&branch.type!=='RESTAURANT') reject(400,'Delivery captains belong to restaurant branches.')
    const temporaryPassword=makePassword()
    const passwordHash=await hashPassword(temporaryPassword)
    const user=await atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const row=await tx.user.create({data:{...input,managedBranchId:branch.id,passwordHash,mustChangePassword:true,
        memberships:{create:{role,businessId:branch.businessId,branchId:branch.id}}},select:details})
      await audit(tx,'staff.provisioned',owner.id,branch.id,row.id,{role})
      return row
    })
    return {user,temporaryPassword}
  }

  @Post('ops/:branch/staff-accounts/:user/reset')
  async resetStaff(@Req() req:Request,@Param('branch') raw:string,@Param('user') userId:string) {
    const owner=await actor(req)
    const branch=await ownerAccess(owner,parse(id,raw))
    return this.reset(owner.id,parse(id,userId),branch.id)
  }

  private async reset(actorId:string,userId:string,branchId:string|null) {
    throttle('provision:'+actorId,20)
    const temporaryPassword=makePassword()
    const passwordHash=await hashPassword(temporaryPassword)
    await atomic(async tx=>{
      await lock(tx,'auth-user:'+userId)
      const {count}=await tx.user.updateMany({where:{id:userId,managedBranchId:branchId,managedOwner:branchId===null,platformRole:null},
        data:{passwordHash,mustChangePassword:true}})
      if(!count) reject(404,'Managed account not found.')
      await tx.authSession.deleteMany({where:{userId}})
      await audit(tx,'managed_password.reset',actorId,branchId??undefined,userId)
    })
    return {temporaryPassword}
  }

  @Get('me/attendance')
  async myAttendance(@Req() req:Request) {
    const user=await actor(req)
    return db.staffAttendance.findMany({where:{userId:user.id},select:{...workFields,branch:{select:{name:true}}},
      orderBy:{clockIn:'desc'},take:45})
  }

  @Post('me/attendance/:branch')
  async clock(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    const branchId=parse(id,raw)
    const {clockedIn}=parse(z.object({clockedIn:z.boolean()}),body)
    return atomic(async tx=>{
      await lock(tx,'attendance:'+user.id)
      const open=await tx.staffAttendance.findFirst({where:{userId:user.id,clockOut:null}})
      if(open&&open.branchId!==branchId) reject(409,'Clock out of the other branch first.')
      if(!clockedIn&&!open) return {clockedIn:false}
      if(!clockedIn&&open) {
        await tx.staffAttendance.update({where:{id:open.id},data:{clockOut:new Date()}})
        await audit(tx,'attendance.clock_out',user.id,branchId,open.id)
        return {clockedIn:false}
      }
      const branch=await tx.branch.findFirst({where:{id:branchId,OR:user.memberships.map(member=>({
        businessId:member.businessId,...(member.branchId?{id:member.branchId}:{}),
      }))}})
      if(!branch) reject(403,'This branch is unavailable for your account.')
      if(!open) {
        const row=await tx.staffAttendance.create({data:{branchId,userId:user.id}})
        await audit(tx,'attendance.clock_in',user.id,branchId,row.id)
      }
      return {clockedIn:true}
    })
  }

  @Get('ops/:branch/attendance')
  async attendance(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.staffAttendance.findMany({where:{branchId:branch.id,OR:[
      {clockOut:null},{clockIn:{gte:nowPlus(-31*86400000)}},
    ]},select:{...workFields,user:{select:{name:true,username:true}}},orderBy:{clockIn:'desc'},take:300})
  }
}
