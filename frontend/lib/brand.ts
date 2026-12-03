import { defaultBrand } from '../../shared/config/brand'
import { serverRead, type Brand } from './api'

export const readBrand = () => serverRead<Brand>('brand').catch(() => defaultBrand)
