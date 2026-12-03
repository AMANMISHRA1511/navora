import type { Prisma } from '@prisma/client'

export async function emit(tx: Prisma.TransactionClient, branchId: string, kind: string, entityId: string,
  audience = 'OPERATIONS', userId?: string, assigneeId?: string | null) {
  if(audience==='PUBLIC' && !await tx.branch.findFirst({where:{id:branchId,published:true},select:{id:true}})) return
  // Assign event offsets in commit order so a reconnect can safely resume after an offset.
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(701921)`
  return tx.outboxEvent.create({data:{branchId, kind, entityId, audience, userId, assigneeId}})
}
