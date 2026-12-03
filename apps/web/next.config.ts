import type { NextConfig } from 'next'
const config: NextConfig={
  poweredByHeader:false,
  devIndicators:false,
  async rewrites() {
    const api=process.env.API_INTERNAL_URL??'http://127.0.0.1:4000'
    return [{source:'/socket.io/:path*',destination:api+'/socket.io/:path*'}]
  },
  async headers() {
    return [{source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'X-Frame-Options',value:'DENY'},
    ]}]
  },
}
export default config
