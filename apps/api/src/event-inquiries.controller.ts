import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { db } from '../../../packages/database/client'
import { atomic, idempotent, lock, reference, reject } from '../../../packages/database/transactions'
import { emit } from '../../../packages/events'
import { audit } from '../../../packages/observability'
import { eventKinds, eventLabels } from '../../../packages/types/hospitality'
import { email, id, queryId } from '../../../packages/validation'
import { indiaToday } from './bookings'
import { actor, branchAccess, header, parse, throttle, type Request } from './security'

const inputSchema = z.object({
  branchId: id, kind: z.enum(eventKinds), eventDate: z.iso.date(),
  partySize: z.number().int().min(1).max(5000), email,
  details: z.string().trim().min(10).max(1500),
})
const customerFields = {
  id: true, reference: true, kind: true, eventDate: true, partySize: true,
  lead: { select: { status: true, branch: { select: { name: true, slug: true } } } },
} as const

@ApiTags('Event inquiries')
@Controller()
export class EventInquiriesController {
  @Post('me/event-inquiries')
  async create(@Req() req: Request, @Body() body: unknown) {
    const user = await actor(req)
    if (!user.email) reject(403, 'Sign in with an email account to submit an event inquiry.')
    throttle('event-inquiry:' + user.id, 12)
    const input = parse(inputSchema, body)
    const key = parse(queryId, header(req, 'idempotency-key'))
    const { branchId, kind, eventDate, ...contact } = input
    return atomic(tx => idempotent(tx, user.id + ':event-inquiry:' + key, input, async () => {
      await lock(tx, 'branch:' + branchId)
      const date = new Date(eventDate + 'T00:00:00Z')
      const days = (date.getTime() - Date.parse(indiaToday())) / 86400000
      if (days < 0 || days > 730) reject(400, 'Choose an event date within the next two years.')
      const branch = await tx.branch.findFirst({ where: { id: branchId, published: true }, select: { id: true } })
      if (!branch) reject(404, 'This venue is unavailable.')
      const lead = await tx.businessRecord.create({
        data: { branchId, kind: 'LEAD', title: eventLabels[kind] + ' inquiry', notes: contact.details, status: 'OPEN', dueAt: date },
      })
      const inquiry = await tx.eventInquiry.create({
        data: { ...contact, kind, eventDate: date, leadId: lead.id, userId: user.id, reference: reference('EVENT') },
        select: customerFields,
      })
      await audit(tx, 'event.inquiry.created', user.id, branchId, inquiry.id, { leadId: lead.id })
      await emit(tx, branchId, 'event.inquiry.changed', inquiry.id, 'OPERATIONS', user.id)
      return inquiry
    }))
  }

  @Get('me/event-inquiries')
  async mine(@Req() req: Request) {
    const user = await actor(req)
    return db.eventInquiry.findMany({
      where: { userId: user.id }, select: customerFields, orderBy: { createdAt: 'desc' }, take: 100,
    })
  }

  @Get('ops/:branch/event-inquiries')
  async inbox(@Req() req: Request, @Param('branch') raw: string) {
    const branch = await branchAccess(await actor(req), parse(id, raw), 'manage')
    return db.eventInquiry.findMany({
      where: { lead: { branchId: branch.id } },
      select: { ...customerFields, email: true, details: true, user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' }, take: 100,
    })
  }

  @Post('ops/:branch/event-inquiries/:id')
  async change(@Req() req: Request, @Param('branch') raw: string, @Param('id') value: string, @Body() body: unknown) {
    const user = await actor(req)
    const branch = await branchAccess(user, parse(id, raw), 'manage')
    const { status } = parse(z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'CLOSED']) }), body)
    const inquiryId = parse(id, value)
    return atomic(async tx => {
      await lock(tx, 'branch:' + branch.id)
      const inquiry = await tx.eventInquiry.findFirst({
        where: { id: inquiryId, lead: { branchId: branch.id } },
        include: { lead: { select: { status: true } } },
      })
      if (!inquiry) reject(404, 'Event inquiry not found.')
      if (inquiry.lead.status === status) return { status }
      await tx.businessRecord.update({ where: { id: inquiry.leadId }, data: { status } })
      await audit(tx, 'event.inquiry.status', user.id, branch.id, inquiry.id, { status })
      await emit(tx, branch.id, 'event.inquiry.changed', inquiry.id, 'OPERATIONS', inquiry.userId)
      return { status }
    })
  }
}
