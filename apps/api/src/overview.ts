import { Prisma } from '@prisma/client'
import { db } from '../../../packages/database/client'
import { indiaToday } from './bookings'

const dayMs = 86400000
const placed = { notIn: ['EXPIRED', 'CANCELLED', 'HELD'] }
const reserved = { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] }
export const recentActivitySelection = { id: true, action: true, createdAt: true } as const

export async function activityTrend(branchId?: string) {
  const today = new Date(indiaToday() + 'T00:00:00+05:30')
  const start = new Date(today.getTime() - 6 * dayMs)
  const end = new Date(today.getTime() + dayMs)
  const scope = branchId ? Prisma.sql`AND "branchId" = ${branchId}::uuid` : Prisma.empty
  const rows = await db.$queryRaw<{ day: string; orders: bigint; bookings: bigint; invoiced: bigint }[]>`
    SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
      sum(orders)::bigint AS orders, sum(bookings)::bigint AS bookings, sum(invoiced)::bigint AS invoiced
    FROM (
      SELECT "createdAt", 1 AS orders, 0 AS bookings, 0 AS invoiced FROM "Order"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
        AND status NOT IN ('EXPIRED','CANCELLED','HELD') ${scope}
      UNION ALL
      SELECT "createdAt", 0, 1, 0 FROM "Booking"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
        AND status IN ('CONFIRMED','CHECKED_IN','CHECKED_OUT') ${scope}
      UNION ALL
      SELECT "createdAt", 0, 0, total FROM "Invoice"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end} ${scope}
    ) AS activity
    GROUP BY day
    ORDER BY day
  `
  const byDay = new Map(rows.map(row => [row.day, row]))
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start.getTime() + index * dayMs + 330 * 60000).toISOString().slice(0, 10)
    const row = byDay.get(day)
    return { day, orders: Number(row?.orders ?? 0), bookings: Number(row?.bookings ?? 0), invoiced: Number(row?.invoiced ?? 0) }
  })
}

export async function branchOverview(branchId: string) {
  const today = new Date(indiaToday() + 'T00:00:00+05:30')
  const tomorrow = new Date(today.getTime() + dayMs)
  const orderScope = { branchId, status: placed }
  const bookingScope = { branchId, status: reserved }
  const [
    orders, bookings, invoices, contacts, reviews, rooms, occupied,
    channels, recentOrders, recentBookings, topItems, trend,
  ] = await Promise.all([
    db.order.count({ where: orderScope }),
    db.booking.count({ where: bookingScope }),
    db.invoice.aggregate({ where: { branchId }, _sum: { total: true } }),
    db.crmContact.count({ where: { branchId } }),
    db.review.aggregate({ where: { branchId, published: true }, _avg: { rating: true }, _count: true }),
    db.room.count({ where: { branchId, inService: true } }),
    db.room.count({ where: { branchId, inService: true, bookings: { some: { status: 'CHECKED_IN' } } } }),
    db.order.groupBy({ by: ['mode'], where: { ...orderScope, createdAt: { gte: today, lt: tomorrow } }, _count: true }),
    db.order.findMany({
      where: orderScope, orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, reference: true, status: true, mode: true, total: true, createdAt: true },
    }),
    db.booking.findMany({
      where: bookingScope, orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, reference: true, status: true, arrival: true, total: true, room: { select: { type: { select: { name: true } } } } },
    }),
    db.orderItem.groupBy({
      by: ['name'], where: { branchId, order: { status: 'COMPLETED' } },
      orderBy: { _sum: { quantity: 'desc' } }, _sum: { quantity: true }, take: 5,
    }),
    activityTrend(branchId),
  ])
  return {
    orders, bookings, invoiced: invoices._sum.total ?? 0, contacts, rating: reviews._avg.rating, reviews: reviews._count,
    rooms, occupied,
    channels: channels.map(row => ({ mode: row.mode, count: row._count })),
    recentOrders, recentBookings, topItems: topItems.map(row => ({ name: row.name, quantity: row._sum.quantity ?? 0 })), trend,
  }
}
