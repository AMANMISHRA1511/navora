export const eventKinds = ['WEDDING', 'CORPORATE', 'PRIVATE_PARTY', 'CATERING', 'OTHER'] as const
export const eventLabels: Record<typeof eventKinds[number], string> = {
  WEDDING: 'Wedding', CORPORATE: 'Corporate event', PRIVATE_PARTY: 'Private party', CATERING: 'Catering', OTHER: 'Other event',
}

export const hotelServiceKinds = ['TOWELS', 'TOILETRIES', 'CLEANING', 'WATER', 'MAINTENANCE', 'RECEPTION', 'LATE_CHECKOUT'] as const
export const hotelServices: Record<typeof hotelServiceKinds[number], { label: string; department: string }> = {
  TOWELS: { label: 'Fresh towels', department: 'Housekeeping' },
  TOILETRIES: { label: 'Toiletries', department: 'Housekeeping' },
  CLEANING: { label: 'Room cleaning', department: 'Housekeeping' },
  WATER: { label: 'Drinking water', department: 'Housekeeping' },
  MAINTENANCE: { label: 'Maintenance assistance', department: 'Maintenance' },
  RECEPTION: { label: 'Call reception', department: 'Reception' },
  LATE_CHECKOUT: { label: 'Late checkout', department: 'Reception' },
}
