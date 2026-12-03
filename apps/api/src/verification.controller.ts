import { basename } from 'node:path'
import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { audit } from '../../../packages/observability'
import { emit } from '../../../packages/events'
import { captainDocumentLabels, requiredVenueDocuments, venueDocumentLabels } from '../../../packages/types/owner'
import { email, id, name } from '../../../packages/validation'
import { actor, branchAccess, parse, platform, throttle, type Actor, type Request } from './security'

const suppliedPhone=z.string().trim().regex(/^[+0-9 ()-]{7,24}$/)
const atTime=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const applicationInput=z.object({
  legalName:name,phone:suppliedPhone,email,
  website:z.url().refine(value=>/^https?:\/\//i.test(value),'Use an HTTP or HTTPS website.').optional(),
  amenities:z.array(z.string().trim().min(1).max(70)).max(20).default([]),
  roomCount:z.number().int().min(1).max(20000).optional(),checkIn:atTime.optional(),checkOut:atTime.optional(),
})
export function requireHotelDetails(venueType:string,input:z.infer<typeof applicationInput>) {
  if(venueType==='HOTEL'&&(!input.roomCount||!input.checkIn||!input.checkOut)) reject(400,'Enter the room count and check-in and check-out times.')
}
export const documentLimit=512*1024

const fileMetadata={id:true,kind:true,filename:true,mime:true,uploadedAt:true} as const
async function canReadDocument(user:Actor,branchId:string) {
  if(user.platformRole!=='ADMIN') await branchAccess(user,branchId,'manage')
}
function decodeDocument(encoded:string) {
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0) reject(400,'Invalid document encoding.')
  const data=Buffer.from(encoded,'base64')
  if(data.length<8||data.length>documentLimit) reject(400,'Documents must be between 8 bytes and 512 KB.')
  if(data.subarray(0,5).toString('ascii')==='%PDF-') return {data,mime:'application/pdf',extension:'.pdf'}
  if(data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return {data,mime:'image/png',extension:'.png'}
  if(data.subarray(0,3).equals(Buffer.from([255,216,255]))) return {data,mime:'image/jpeg',extension:'.jpg'}
  reject(400,'Use a PDF, PNG or JPEG document.')
}

type BinaryReply={type:(value:string)=>BinaryReply;header:(key:string,value:string)=>BinaryReply;send:(data:Buffer)=>unknown}

@Controller()
export class VerificationController {
  @Get('ops/:branch/application')
  async profile(@Req() req:Request,@Param('branch') raw:string) {
    const user=await actor(req)
    const branchId=parse(id,raw)
    await canReadDocument(user,branchId)
    const [profile,documents]=await Promise.all([
      db.venueApplication.findUnique({where:{branchId}}),
      db.verificationDocument.findMany({where:{branchId,scope:'venue'},select:fileMetadata,orderBy:{kind:'asc'}}),
    ])
    return {profile,documents}
  }

  @Post('ops/:branch/application')
  async update(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await branchAccess(user,parse(id,raw),'manage')
    const data=parse(applicationInput,body)
    requireHotelDetails(branch.type,data)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const profile=await tx.venueApplication.findUnique({where:{branchId:branch.id}})
      if(!profile&&branch.published) reject(409,'Unpublish the venue before submitting its first verification.')
      if(profile&&['SUBMITTED','APPROVED'].includes(profile.status)) reject(409,'This application is locked for review.')
      const row=await tx.venueApplication.upsert({where:{branchId:branch.id},create:{branchId:branch.id,...data},update:data})
      await audit(tx,'venue.application.updated',user.id,branch.id,branch.id)
      return row
    })
  }

  @Post('ops/:branch/verification-files')
  async upload(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await branchAccess(user,parse(id,raw),'manage')
    throttle('verification-file:'+user.id,24)
    const {captainId,kind,filename,base64}=parse(z.object({captainId:id.optional(),kind:z.string().max(45),
      filename:z.string().trim().min(1).max(135),base64:z.string().max(Math.ceil(documentLimit/3)*4)}),body)
    const labels=captainId?captainDocumentLabels:venueDocumentLabels
    if(!Object.hasOwn(labels,kind)) reject(400,'Choose a valid document category.')
    const content=decodeDocument(base64)
    const safeName=basename(filename).replace(/\.[^.]*$/,'').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,95)||'Document'
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      if(captainId) {
        const captain=await tx.deliveryCaptain.findFirst({where:{id:captainId,branchId:branch.id}})
        if(!captain||captain.status==='VERIFIED') reject(409,'The captain is unavailable or already verified.')
      } else {
        const profile=await tx.venueApplication.findUnique({where:{branchId:branch.id}})
        if(!profile||!['DRAFT','CHANGES_REQUESTED'].includes(profile.status)) reject(409,'Save your editable application before uploading.')
      }
      const scope=captainId?'captain:'+captainId:'venue'
      const data={...content,filename:safeName+content.extension}
      const {extension,...record}=data
      const row=await tx.verificationDocument.upsert({where:{branchId_scope_kind:{branchId:branch.id,scope,kind}},
        create:{branchId:branch.id,scope,kind,...record},update:{...record,uploadedAt:new Date()},select:fileMetadata})
      await audit(tx,'verification.document.uploaded',user.id,branch.id,row.id,{kind})
      return row
    })
  }

  @Get('ops/:branch/verification-files/:id')
  async download(@Req() req:Request,@Param('branch') raw:string,@Param('id') file:string,@Res() res:BinaryReply) {
    const branchId=parse(id,raw)
    await canReadDocument(await actor(req),branchId)
    const row=await db.verificationDocument.findFirst({where:{id:parse(id,file),branchId}})
    if(!row) reject(404,'Document not found.')
    return res.type(row.mime).header('Content-Disposition','attachment; filename="'+row.filename+'"').send(Buffer.from(row.data))
  }

  @Post('ops/:branch/application/submit')
  async submit(@Req() req:Request,@Param('branch') raw:string) {
    const user=await actor(req)
    const branch=await branchAccess(user,parse(id,raw),'manage')
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const profile=await tx.venueApplication.findUnique({where:{branchId:branch.id}})
      if(profile?.status==='SUBMITTED') return {status:profile.status}
      if(!profile||!['DRAFT','CHANGES_REQUESTED'].includes(profile.status)) reject(409,'Application is unavailable.')
      const count=await tx.verificationDocument.count({where:{branchId:branch.id,scope:'venue',kind:{in:[...requiredVenueDocuments]}}})
      if(count<requiredVenueDocuments.length) reject(409,'Upload the business registration and operating license.')
      await tx.venueApplication.update({where:{branchId:branch.id},data:{status:'SUBMITTED',reviewNote:null}})
      await audit(tx,'venue.application.submitted',user.id,branch.id,branch.id)
      return {status:'SUBMITTED'}
    })
  }

  @Get('platform/venue-applications')
  async pending(@Req() req:Request) {
    platform(await actor(req),'ADMIN')
    return db.venueApplication.findMany({where:{status:'SUBMITTED'},include:{branch:{select:{name:true,type:true,city:true}}},
      orderBy:{updatedAt:'asc'},take:100})
  }

  @Post('platform/venue-applications/:branch')
  async review(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    platform(user,'ADMIN')
    const branchId=parse(id,raw)
    const {status,note}=parse(z.object({status:z.enum(['APPROVED','CHANGES_REQUESTED']),note:z.string().trim().max(600).optional()})
      .refine(value=>value.status==='APPROVED'||!!value.note,'Explain what the owner needs to correct.'),body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branchId)
      const {count}=await tx.venueApplication.updateMany({where:{branchId,status:'SUBMITTED'},data:{status,reviewNote:note??null}})
      if(!count) reject(409,'Only a submitted application can be reviewed.')
      if(status==='APPROVED') {
        await tx.branch.update({where:{id:branchId},data:{published:true}})
        await emit(tx,branchId,'listing.changed',branchId,'PUBLIC')
      }
      await audit(tx,'venue.application.reviewed',user.id,branchId,branchId,{status})
      return {status}
    })
  }
}
