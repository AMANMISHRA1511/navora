import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, lock, reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { hotelServiceKinds } from '../../../packages/types/hospitality'
import { id } from '../../../packages/validation'
import { actor, branchAccess, parse, throttle, type Request } from './security'

const activeStatuses = ['NEW', 'ACKNOWLEDGED']
const codeSchema = z.string().regex(/^[\w-]{43}$/)
const requestFields = { id: true, kind: true, status: true, createdAt: true } as const

async function activeStay(req: Request, value: string) {
  const user = await actor(req)
  const code = parse(codeSchema, value)
  const where = { userId: user.id, guestCode: code, status: 'CHECKED_IN' }
  const booking = await db.booking.findFirst({ where, select: { id: true, branchId: true } })
  if (!booking) reject(404, 'Guest access has expired or is unavailable.')
  return { user, booking, where }
}

@ApiTags('Hotel guest service')
@Controller()
export class HotelServicesController {
  @Get('guest/:code/services')
  async myRequests(@Req() req: Request, @Param('code') value: string) {
    const { where } = await activeStay(req, value)
    return db.hotelServiceRequest.findMany({
      where: { booking: where },
      select: requestFields, orderBy: { createdAt: 'desc' }, take: 50,
    })
  }

  @Post('guest/:code/services')
  async create(@Req() req: Request, @Param('code') value: string, @Body() body: unknown) {
    const { user, booking, where } = await activeStay(req, value)
    const { kind } = parse(z.object({ kind: z.enum(hotelServiceKinds) }), body)
    throttle('hotel-service:' + user.id, 20)
    return atomic(async tx => {
      await lock(tx, 'branch:' + booking.branchId)
      if (!await tx.booking.findFirst({ where: { ...where, id: booking.id }, select: { id: true } })) {
        reject(404, 'Guest access has expired or is unavailable.')
      }
      const existing = await tx.hotelServiceRequest.findFirst({
        where: { bookingId: booking.id, kind, status: { in: activeStatuses } }, select: requestFields,
      })
      if (existing) return existing
      const row = await tx.hotelServiceRequest.create({ data: { bookingId: booking.id, kind }, select: requestFields })
      await audit(tx, 'hotel.service.requested', user.id, booking.branchId, row.id, { kind })
      await emit(tx, booking.branchId, 'hotel.service.changed', row.id, 'HOTEL', user.id)
      return row
    })
  }

  @Get('ops/:branch/guest-services')
  async queue(@Req() req: Request, @Param('branch') raw: string) {
    const branch = await branchAccess(await actor(req), parse(id, raw), 'hotel')
    if (branch.type !== 'HOTEL') reject(409, 'Guest services belong to hotels.')
    return db.hotelServiceRequest.findMany({
      where: { booking: { branchId: branch.id } },
      select: { ...requestFields, booking: { select: { reference: true, room: { select: { number: true } } } } },
      orderBy: { createdAt: 'desc' }, take: 150,
    })
  }

  @Post('ops/:branch/guest-services/:id')
  async change(@Req() req: Request, @Param('branch') raw: string, @Param('id') value: string, @Body() body: unknown) {
    const user = await actor(req)
    const branch = await branchAccess(user, parse(id, raw), 'hotel')
    const requestId = parse(id, value)
    const { status } = parse(z.object({ status: z.enum(['ACKNOWLEDGED', 'RESOLVED']) }), body)
    return atomic(async tx => {
      await lock(tx, 'branch:' + branch.id)
      const row = await tx.hotelServiceRequest.findFirst({
        where: { id: requestId, booking: { branchId: branch.id } },
        include: { booking: { select: { userId: true, status: true } } },
      })
      if (!row) reject(404, 'Guest service request not found.')
      if (row.status === status) return { status }
      const next = row.status === 'NEW' ? 'ACKNOWLEDGED' : row.status === 'ACKNOWLEDGED' ? 'RESOLVED' : undefined
      if (row.booking.status !== 'CHECKED_IN' || status !== next) reject(409, 'This request cannot move to that status.')
      await tx.hotelServiceRequest.update({ where: { id: requestId }, data: { status } })
      await audit(tx, 'hotel.service.status', user.id, branch.id, row.id, { status })
      await emit(tx, branch.id, 'hotel.service.changed', row.id, 'HOTEL', row.booking.userId)
      return { status }
    })
  }
}
