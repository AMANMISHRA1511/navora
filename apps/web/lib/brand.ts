import { defaultBrand } from '../../../packages/config/brand'
import { serverRead, type Brand } from './api'

export const readBrand = () => serverRead<Brand>('brand').catch(() => defaultBrand)
