import type { Prisma } from '@prisma/client'
export function audit(tx: Prisma.TransactionClient, action: string, userId?: string, branchId?: string, entityId?: string, detail?: Prisma.InputJsonValue) {
  return tx.auditEvent.create({data:{action,userId,branchId,entityId,detail}})
}
