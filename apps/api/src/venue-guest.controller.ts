import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common'
import PDFDocument from 'pdfkit'
import { z } from 'zod'
import { token } from '../../../packages/auth'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { audit } from '../../../packages/observability'
import { id } from '../../../packages/validation'
import { actor, allowInvoice, branchAccess, optionalBranch, parse, type Request } from './security'

const wifiSchema=z.object({
  wifiName:z.string().trim().max(32),
  wifiPassword:z.string().max(63),
  wifiSecurity:z.enum(['WPA','OPEN']),
  helpPhone:z.string().trim().regex(/^[+0-9 ()-]{0,24}$/),
}).refine(value=>!value.wifiPassword||value.wifiSecurity==='WPA'&&value.wifiPassword.length>=8,'WPA passwords require 8–63 characters.')
  .refine(value=>!value.wifiName||value.wifiSecurity==='OPEN'||value.wifiPassword.length>=8,'Enter a Wi-Fi password or choose an open network.')
const publicFields={wifiName:true,wifiPassword:true,wifiSecurity:true,helpPhone:true} as const

type BinaryReply={type:(value:string)=>BinaryReply;header:(key:string,value:string)=>BinaryReply;send:(data:Buffer)=>unknown}

@Controller()
export class VenueGuestController {
  @Get('ops/:branch/guest-access')
  async settings(@Req() req:Request,@Param('branch') raw:string) {
    const branch=await branchAccess(await actor(req),parse(id,raw),'manage')
    return db.venueGuestAccess.findUnique({where:{branchId:branch.id}})
  }

  @Post('ops/:branch/guest-access')
  async save(@Req() req:Request,@Param('branch') raw:string,@Body() body:unknown) {
    const user=await actor(req)
    const branch=await branchAccess(user,parse(id,raw),'manage')
    const input=parse(wifiSchema,body)
    return atomic(async tx=>{
      await lock(tx,'branch:'+branch.id)
      const row=await tx.venueGuestAccess.upsert({where:{branchId:branch.id},
        create:{branchId:branch.id,code:token(),...input},update:input})
      await audit(tx,'venue.guest_access.saved',user.id,branch.id,branch.id)
      return row
    })
  }

  @Get('venue-access/:code')
  async open(@Param('code') raw:string) {
    const code=parse(z.string().regex(/^[\w-]{43}$/),raw)
    const venue=await db.venueGuestAccess.findFirst({where:{code,branch:{published:true}},select:{
      ...publicFields,branch:{select:{name:true,type:true,slug:true,address:true}},
    }})
    if(!venue) reject(404,'This guest QR code is unavailable.')
    return venue
  }

  @Get('invoices/:id/pdf')
  async invoice(@Req() req:Request,@Param('id') raw:string,@Res() res:BinaryReply,@Query('branchId') branch:unknown) {
    const user=await actor(req)
    const invoice=await db.invoice.findFirst({where:{id:parse(id,raw),branchId:optionalBranch(branch)},include:{
      branch:{select:{id:true,businessId:true,name:true,address:true}},
      order:{select:{userId:true,reference:true,items:{select:{name:true,quantity:true,total:true}}}},
      booking:{select:{userId:true,reference:true,arrival:true,departure:true,room:{select:{type:{select:{name:true}}}}}},
    }})
    if(!invoice||!allowInvoice(user,invoice.branch,invoice.order?.userId??invoice.booking?.userId)) reject(404,'Invoice not found.')
    const pdf=new PDFDocument({size:'A4',margin:51,info:{Title:invoice.reference}})
    const chunks:Buffer[]=[]
    const result=new Promise<Buffer>((resolve,reject)=>{pdf.on('data',chunk=>chunks.push(chunk));pdf.on('end',()=>resolve(Buffer.concat(chunks)));pdf.on('error',reject)})
    const price=(paise:number)=>'INR '+(paise/100).toFixed(2)
    pdf.font('Helvetica-Bold').fontSize(21).fillColor('#301735').text(invoice.branch.name)
    pdf.font('Helvetica').fontSize(11).fillColor('#2e2733').text(invoice.branch.address).moveDown()
    pdf.font('Helvetica-Bold').fontSize(16).text('Invoice '+invoice.reference)
    pdf.font('Helvetica').fontSize(10).text(new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'long'}).format(invoice.createdAt))
    pdf.text(invoice.order?.reference??invoice.booking?.reference??'').moveDown()
    for(const line of invoice.order?.items??[]) pdf.text(line.quantity+' x '+line.name+'    '+price(line.total))
    if(invoice.booking) pdf.text(invoice.booking.room.type.name+'   '+invoice.booking.arrival.toISOString().slice(0,10)+' to '+invoice.booking.departure.toISOString().slice(0,10))
    pdf.moveDown().text('Net amount   '+price(invoice.net)).text('GST   '+price(invoice.tax))
    if(invoice.discount) pdf.text('Discount applied   '+price(invoice.discount))
    pdf.moveDown().font('Helvetica-Bold').fontSize(14).text('Total   '+price(invoice.total))
    pdf.end()
    return res.type('application/pdf').header('Content-Disposition','attachment; filename="'+invoice.reference+'.pdf"').send(await result)
  }
}

export const wifiFields=publicFields
