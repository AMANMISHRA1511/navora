import 'reflect-metadata'
import { ArgumentsHost, Catch, HttpException, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { Prisma } from '@prisma/client'
import { DomainError } from '../../../packages/database/transactions'
import { PublicController } from './public.controller'
import { OperationsController, PlatformController } from './operations.controller'
import { EventsController, attachRealtime } from './realtime'
import { ReservationsController } from './reservations.controller'
import { EventInquiriesController } from './event-inquiries.controller'
import { HotelServicesController } from './hotel-services.controller'
import { storefrontHostHeader, storefrontTimeHeader, storefrontSignatureHeader, storefrontSecret, verifiedStorefront } from '../../../packages/config/storefront-signature'
import { origins } from './security'
import { StaffAccountsController } from './staff-accounts.controller'
import { VerificationController } from './verification.controller'
import { VenueGuestController } from './venue-guest.controller'
import { TimingController } from './timing'
import { DeliveryController } from './delivery.controller'
import { VenueSitesController } from './venue-sites.controller'

@Module({controllers:[PublicController,OperationsController,PlatformController,EventsController,ReservationsController,EventInquiriesController,HotelServicesController,StaffAccountsController,VerificationController,VenueGuestController,TimingController,DeliveryController,VenueSitesController]})
class AppModule {}

@Catch()
class Errors {
  catch(error: unknown, host: ArgumentsHost) {
    const reply=host.switchToHttp().getResponse()
    if(error instanceof DomainError) return reply.status(error.status).send({message:error.message})
    if(error instanceof HttpException) return reply.status(error.getStatus()).send({message:error.message})
    if(error instanceof Prisma.PrismaClientKnownRequestError) {
      if(error.code==='P2002') return reply.status(409).send({message:'This record already exists.'})
      if(error.code==='P2025') return reply.status(404).send({message:'Record not found.'})
    }
    const native=error as {statusCode?:number,code?:string}
    if(native?.statusCode && native.statusCode>=400&&native.statusCode<500)
      return reply.status(native.statusCode).send({message:'The request could not be processed.'})
    console.error('Request failed:',error instanceof Error?error.message:'Unknown error')
    return reply.status(500).send({message:'Something went wrong. Try again shortly.'})
  }
}

async function main() {
  const adapter=new FastifyAdapter({bodyLimit:720*1024,trustProxy:false})
  const app=await NestFactory.create<NestFastifyApplication>(AppModule,adapter,{rawBody:true,logger:['error','warn']})
  const fastify=adapter.getInstance()
  fastify.addHook('onRequest',async(request,reply)=>{
    reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff')
    const shop=request.headers[storefrontHostHeader]
    if(shop!==undefined) {
      const time=request.headers[storefrontTimeHeader],signature=request.headers[storefrontSignatureHeader],secret=storefrontSecret()
      if(!secret||typeof shop!=='string'||typeof time!=='string'||typeof signature!=='string'||
          !verifiedStorefront(secret,shop,time,request.method,request.url,signature)) {
        return reply.status(403).send({message:'The storefront context could not be verified.'})
      }
    }
    if(['GET','HEAD','OPTIONS'].includes(request.method)||request.url.split('?')[0]==='/webhooks/razorpay') return
    const origin=request.headers.origin
    if(request.headers['x-aurevia-client']!=='1'||(origin&&!origins().includes(origin))) {
      return reply.status(403).send({message:'The request origin could not be verified.'})
    }
  })
  fastify.addHook('preValidation',async(request,reply)=>{
    const raw=(request as typeof request&{rawBody?:Buffer}).rawBody
    if(raw&&raw.length>96*1024&&!/^\/ops\/[a-f0-9-]+\/verification-files(?:\?|$)/i.test(request.url)) {
      return reply.status(413).send({message:'The request is too large.'})
    }
  })
  app.enableCors({origin:origins(),credentials:true})
  app.useGlobalFilters(new Errors())
  if(process.env.API_DOCS!=='false') {
    const config=new DocumentBuilder().setTitle('Navora Hospitality API').setVersion('0.1.0')
      .addCookieAuth(process.env.SECURE_COOKIES==='true'?'__Host-aurevia':'aurevia_session').build()
    SwaggerModule.setup('docs',app,SwaggerModule.createDocument(app,config))
  }
  attachRealtime(app.getHttpServer())
  app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT??4000),'0.0.0.0')
  console.log('Navora API listening')
}
main().catch(error=>{console.error(error);process.exitCode=1})
