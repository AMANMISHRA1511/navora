import type { MetadataRoute } from 'next'
import { defaultBrand } from '../../../packages/config/brand'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: defaultBrand.name + ' Hospitality', short_name: defaultBrand.name, start_url: '/', display: 'standalone',
    background_color: '#190c23', theme_color: '#190c23',
    icons: [{ src: '/icon.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  }
}
