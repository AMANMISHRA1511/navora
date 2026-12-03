import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { minute } from '../../../packages/config'
import { db } from '../../../packages/database/client'
import { atomic, idempotent, lock, reference, reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { id, queryId } from '../../../packages/validation'
import { openForReservation } from './service-windows'
import { indiaToday } from './bookings'
import { actor, branchAccess, header, optionalBranch, parse, throttle, type Request } from './security'

const active = ['CONFIRMED', 'SEATED']
const slotLength = 90 * minute
const cancelWindow = 120 * minute
const startTimes = ['12:00', '13:30', '15:00', '16:30', '18:00', '19:30', '21:00'] as const
const day = z.iso.date()
const dateAndParty = z.object({ date: day, partySize: z.coerce.number().int().min(1).max(40) })
const reservationInput = z.object({ branchId: id, date: day, partySize: z.number().int().min(1).max(40), time: z.enum(startTimes) })
const customerFields = {
  id: true, reference: true, startsAt: true, endsAt: true, partySize: true, status: true,
  branch: { select: { id: true, name: true, slug: true } },
} as const

const timeOn = (date: string, time: string) => new Date(date + 'T' + time + ':00+05:30')
const slotEnd = (start: Date) => new Date(start.getTime() + slotLength)
function bookableDay(date: string) {
  const ahead = (Date.parse(date) - Date.parse(indiaToday())) / 86400000
  if (ahead < 0 || ahead > 30) reject(400, 'Choose a date within the next 30 days.')
}
function bookableTime(start: Date) {
  return start.getTime() >= Date.now() + 30 * minute
}

@ApiTags('Dining reservations')
@Controller()
export class ReservationsController {
  @Get('reservations/:branch/slots')
  async slots(@Param('branch') raw: string, @Query() query: unknown) {
    const branchId = parse(id, raw)
    const { date, partySize } = parse(dateAndParty, query)
    bookableDay(date)
    const branch = await db.branch.findFirst({
      where: { id: branchId, type: 'RESTAURANT', published: true, reservationsEnabled: true },
      select: { serviceHours: { select: { weekly:true } }, tables: {
        where: { seats: { gte: partySize } },
        select: {
          sessions: { where: { closedAt: null }, select: { id: true } },
          reservations: {
            where: { status: { in: active }, startsAt: { lt: slotEnd(timeOn(date, '21:00')) }, endsAt: { gt: timeOn(date, '12:00') } },
            select: { startsAt: true, endsAt: true },
          },
        },
      } },
    })
    if (!branch) reject(404, 'This restaurant is unavailable for reservations.')
    return startTimes.filter(time => {
      const start = timeOn(date, time)
      if (!bookableTime(start) || !openForReservation(branch.serviceHours?.weekly,start,slotEnd(start))) return false
      const end = slotEnd(start)
      return branch.tables.some(table =>
        (!table.sessions.length || start.getTime() >= Date.now() + slotLength) &&
        !table.reservations.some(row => row.startsAt < end && row.endsAt > start),
      )
    })
  }

  @Post('reservations')
  async reserve(@Req() req: Request, @Body() body: unknown) {
    const user = await actor(req)
    if (!user.email) reject(403, 'Sign in with an email account to reserve a table.')
    throttle('reservation:' + user.id, 20)
    const input = parse(reservationInput, body)
    const key = parse(queryId, header(req, 'idempotency-key'))
    const { branchId, partySize, date, time } = input
    const startsAt = timeOn(date, time)
    const endsAt = slotEnd(startsAt)
    return atomic(tx => idempotent(tx, user.id + ':reservation:' + key, input, async () => {
      await lock(tx, 'branch:' + branchId)
      bookableDay(date)
      if (!bookableTime(startsAt)) reject(409, 'Choose a time at least 30 minutes ahead.')
      const hours=await tx.restaurantHours.findUnique({where:{branchId},select:{weekly:true}})
      if(!openForReservation(hours?.weekly,startsAt,endsAt)) reject(409,'This slot is outside the restaurant hours.')
      if (await tx.diningReservation.findFirst({
        where: { userId: user.id, branchId, status: { in: active }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { id: true },
      })) reject(409, 'You already have a reservation for this time.')
      const table = await tx.diningTable.findFirst({
        where: {
          branchId, branch: { type: 'RESTAURANT', published: true, reservationsEnabled: true },
          seats: { gte: partySize },
          sessions: startsAt.getTime() < Date.now() + slotLength ? { none: { closedAt: null } } : undefined,
          reservations: { none: { status: { in: active }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } },
        },
        orderBy: [{ seats: 'asc' }, { label: 'asc' }],
      })
      if (!table) reject(409, 'This time is no longer available. Choose another time.')
      const row = await tx.diningReservation.create({
        data: { branchId, tableId: table.id, userId: user.id, reference: reference('TABLE'), partySize, startsAt, endsAt },
        select: customerFields,
      })
      await audit(tx, 'reservation.created', user.id, branchId, row.id)
      await emit(tx, branchId, 'reservation.changed', row.id, 'OPERATIONS', user.id)
      await emit(tx, branchId, 'reservation.availability', branchId, 'PUBLIC')
      return row
    }))
  }

  @Get('me/reservations')
  async mine(@Req() req: Request,@Query('branchId') branch:unknown) {
    const user = await actor(req)
    return db.diningReservation.findMany({
      where: { userId: user.id, branchId:optionalBranch(branch) }, select: customerFields, orderBy: { startsAt: 'desc' }, take: 100,
    })
  }

  @Post('me/reservations/:id/cancel')
  async cancel(@Req() req: Request, @Param('id') raw: string,@Query('branchId') branch:unknown) {
    const user = await actor(req)
    const reservationId = parse(id, raw)
    const existing = await db.diningReservation.findFirst({ where: { id: reservationId, userId: user.id, branchId:optionalBranch(branch) }, select: { branchId: true } })
    if (!existing) reject(404, 'Reservation not found.')
    return atomic(async tx => {
      await lock(tx, 'branch:' + existing.branchId)
      const row = await tx.diningReservation.findUniqueOrThrow({ where: { id: reservationId } })
      if (row.status === 'CANCELLED') return { status: row.status }
      if (row.status !== 'CONFIRMED' || row.startsAt.getTime() - Date.now() < cancelWindow) {
        reject(409, 'Online cancellation closes two hours before your reservation.')
      }
      await tx.diningReservation.update({ where: { id: reservationId }, data: { status: 'CANCELLED' } })
      await audit(tx, 'reservation.cancelled', user.id, row.branchId, row.id)
      await emit(tx, row.branchId, 'reservation.changed', row.id, 'OPERATIONS', user.id)
      await emit(tx, row.branchId, 'reservation.availability', row.branchId, 'PUBLIC')
      return { status: 'CANCELLED' }
    })
  }

  @Get('ops/:branch/reservations')
  async roster(@Req() req: Request, @Param('branch') raw: string, @Query('date') value?: string) {
    const branch = await branchAccess(await actor(req), parse(id, raw), 'manage')
    if (branch.type !== 'RESTAURANT') reject(409, 'Table reservations belong to restaurants.')
    const date = value === undefined ? indiaToday() : parse(day, value)
    const start = timeOn(date, '00:00')
    const rows = await db.diningReservation.findMany({
      where: { branchId: branch.id, startsAt: { gte: start, lt: new Date(start.getTime() + 86400000) } },
      select: { ...customerFields, user: { select: { name: true } }, table: { select: { label: true } } },
      orderBy: { startsAt: 'asc' },
    })
    return { enabled: branch.reservationsEnabled, rows }
  }

  @Post('ops/:branch/reservations/settings')
  async settings(@Req() req: Request, @Param('branch') raw: string, @Body() body: unknown) {
    const user = await actor(req)
    const branch = await branchAccess(user, parse(id, raw), 'manage')
    if (branch.type !== 'RESTAURANT') reject(409, 'Table reservations belong to restaurants.')
    const { enabled } = parse(z.object({ enabled: z.boolean() }), body)
    return atomic(async tx => {
      await lock(tx, 'branch:' + branch.id)
      if (enabled && !await tx.diningTable.count({ where: { branchId: branch.id } })) reject(409, 'Add a dining table before accepting reservations.')
      await tx.branch.update({ where: { id: branch.id }, data: { reservationsEnabled: enabled } })
      await audit(tx, 'reservation.settings', user.id, branch.id, branch.id, { enabled })
      await emit(tx, branch.id, 'reservation.availability', branch.id, 'PUBLIC')
      return { enabled }
    })
  }

  @Post('ops/:branch/reservations/:id')
  async update(@Req() req: Request, @Param('branch') raw: string, @Param('id') value: string, @Body() body: unknown) {
    const user = await actor(req)
    const branch = await branchAccess(user, parse(id, raw), 'manage')
    const reservationId = parse(id, value)
    const { status } = parse(z.object({ status: z.enum(['SEATED', 'CANCELLED', 'NO_SHOW']) }), body)
    return atomic(async tx => {
      await lock(tx, 'branch:' + branch.id)
      const row = await tx.diningReservation.findFirst({ where: { id: reservationId, branchId: branch.id } })
      if (!row) reject(404, 'Reservation not found.')
      if (row.status === status) return { status }
      if (row.status !== 'CONFIRMED') reject(409, 'Only confirmed reservations can move to this status.')
      const now = Date.now()
      let sessionId: string | undefined
      if (status === 'SEATED') {
        if (now < row.startsAt.getTime() - 15 * minute || now >= row.endsAt.getTime()) reject(409, 'Seat this party during its reservation window or up to 15 minutes early.')
        if (await tx.diningSession.findFirst({ where: { tableId: row.tableId, closedAt: null } })) reject(409, 'Close the previous dining session before seating this party.')
        const session = await tx.diningSession.create({ data: { tableId: row.tableId } })
        sessionId = session.id
        await emit(tx, branch.id, 'table.changed', row.tableId, 'PUBLIC')
      }
      if (status === 'NO_SHOW' && now < row.startsAt.getTime() + 15 * minute) reject(409, 'Wait until 15 minutes after the reservation time to mark a no-show.')
      await tx.diningReservation.update({ where: { id: reservationId }, data: { status, sessionId } })
      await audit(tx, 'reservation.status', user.id, branch.id, row.id, { status })
      await emit(tx, branch.id, 'reservation.changed', row.id, 'OPERATIONS', row.userId)
      await emit(tx, branch.id, 'reservation.availability', branch.id, 'PUBLIC')
      return { status }
    })
  }
}
