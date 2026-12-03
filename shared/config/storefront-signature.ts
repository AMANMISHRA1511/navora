import { createHmac, timingSafeEqual } from 'node:crypto'

export const storefrontHostHeader='x-navora-shop-host'
export const storefrontTimeHeader='x-navora-shop-time'
export const storefrontSignatureHeader='x-navora-shop-signature'

export function storefrontSecret() {
  const secret=process.env.NAVORA_STOREFRONT_SECRET
  return process.env.NAVORA_CUSTOM_DOMAINS==='true'&&secret&&secret.length>=32?secret:null
}

export function storefrontSignature(secret:string,host:string,time:string,method:string,url:string) {
  return createHmac('sha256',secret).update([host,time,method,url].join('\n')).digest('hex')
}

export function verifiedStorefront(secret:string,host:string,time:string,method:string,url:string,signature:string) {
  if(!/^\d{10}$/.test(time)||Math.abs(Date.now()/1000-Number(time))>60||!/^\p{ASCII_Hex_Digit}{64}$/u.test(signature)) return false
  return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(storefrontSignature(secret,host,time,method,url),'hex'))
}
