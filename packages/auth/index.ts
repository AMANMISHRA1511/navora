import { createHash, randomBytes } from 'node:crypto'
import { argon2id, hash, verify } from 'argon2'
export const token = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const hashPassword = (password: string) => hash(password, { type: argon2id })
export const checkPassword = (encoded: string, password: string) => verify(encoded, password)
export const permissions: Record<string, string[]> = {
  OWNER: ['manage','order','kitchen','waiter','cashier','hotel','support','reports'],
  MANAGER: ['manage','order','kitchen','waiter','cashier','hotel','support','reports'],
  CHEF: ['kitchen'],
  WAITER: ['waiter'],
  CASHIER: ['cashier','order'],
  RECEPTION: ['hotel'],
  SUPPORT: ['support'],
  ACCOUNTANT: ['reports'],
  DELIVERY_CAPTAIN: ['delivery-self'],
}
