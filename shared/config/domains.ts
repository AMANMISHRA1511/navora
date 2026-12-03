import { domainToASCII } from 'node:url'

const dnsLabel=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
export function domainName(input:string) {
  const clean=input.trim().replace(/\.$/,'').toLowerCase()
  if(!clean||/[\s:/@\\?#%\[\]]/.test(clean)) return null
  const host=domainToASCII(clean)
  const labels=host.split('.')
  const tld=labels.at(-1)??''
  if(host.length>247||labels.length<2||!labels.every(label=>dnsLabel.test(label))||
     !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)||
     ['local','localhost','internal','test','example','invalid','onion'].includes(tld)) return null
  return host
}

export function configuredHost(value:string|undefined) {
  try { return value?new URL(value).hostname.toLowerCase():null }
  catch { return null }
}
