import type { MetadataRoute } from 'next'
export default function robots():MetadataRoute.Robots {
  return {rules:{userAgent:'*',allow:'/',disallow:['/account','/dashboard','/admin','/developer','/backend','/table','/guest','/venue-access','/change-password']},
    sitemap:process.env.SITE_URL?process.env.SITE_URL+'/sitemap.xml':undefined}
}
