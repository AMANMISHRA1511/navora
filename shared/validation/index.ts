import { z } from 'zod'
export const id = z.uuid()
export const email = z.email().trim().toLowerCase().max(254)
export const secret = z.string().min(12).max(128)
export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,47}$/, 'Use 3–48 letters, digits, periods, underscores or hyphens.')
export const name = z.string().trim().min(2).max(100)
export const line = z.object({itemId:id,quantity:z.number().int().min(1).max(25),notes:z.string().trim().max(240).optional()})
export const checkout = z.object({
  branchId:id, mode:z.enum(['TAKEAWAY','DINE_IN','DELIVERY']), address:z.string().trim().min(8).max(300).optional(),
  items:z.array(line).min(1).max(40), tableGuestId:id.optional(), parentId:id.optional(),
  voucher:z.string().trim().min(2).max(40).optional(), payment:z.enum(['AT_VENUE','ONLINE']).default('AT_VENUE'),
}).superRefine((v,c)=>{
  if (v.mode==='DELIVERY' && !v.address) c.addIssue({code:'custom',path:['address'],message:'Enter a delivery address.'})
  if (v.mode==='DINE_IN' && !v.tableGuestId) c.addIssue({code:'custom',path:['tableGuestId'],message:'Join a table first.'})
  if (v.mode!=='DINE_IN' && v.tableGuestId) c.addIssue({code:'custom',path:['tableGuestId'],message:'A table requires dine-in.'})
})
const date = z.iso.date()
export const dates = z.object({arrival:date, departure:date}).refine(v=>{
  const days=(Date.parse(v.departure)-Date.parse(v.arrival))/86400000
  return Number.isInteger(days) && days>=1 && days<=30
},'Select a stay of 1 to 30 nights.')
export const roomRequest = z.object({branchId:id,typeId:id,guests:z.number().int().min(1).max(12),email,
  payment:z.enum(['AT_VENUE','ONLINE']).default('AT_VENUE'), arrival:date, departure:date}).refine(v=>dates.safeParse(v).success,'Select a stay of 1 to 30 nights.')
export const menuInput = z.object({name,category:name,description:z.string().trim().max(600),price:z.number().int().min(0).max(100000000),
  taxBps:z.number().int().min(0).max(10000),stock:z.number().int().min(0).max(1000000),inclusive:z.boolean(),active:z.boolean(),
  prepMinutes:z.number().int().min(1).max(240).optional()})
export const queryId = z.string().min(12).max(100).regex(/^[A-Za-z0-9_-]+$/)
export function taxLine(price: number, quantity: number, taxBps: number, inclusive: boolean, discount = 0) {
  const base = price * quantity - discount
  const tax = Math.round(base * taxBps / (inclusive ? 10000 + taxBps : 10000))
  return {net:inclusive ? base-tax : base, tax, total:inclusive ? base : base+tax}
}

export function stayPrice(rate: number, nights: number) {
  return taxLine(rate, nights, rate <= 750000 ? 500 : 1800, false)
}
