export const orderTransitions: Record<string,string[]> = {
  PLACED:['ACCEPTED','CANCELLED'], ACCEPTED:['PREPARING','CANCELLED'],
  PREPARING:['READY'], READY:['SERVED','OUT_FOR_DELIVERY','COMPLETED'],
  OUT_FOR_DELIVERY:['COMPLETED'], SERVED:['COMPLETED'],
}
export const bookingTransitions: Record<string,string[]> = {
  CONFIRMED:['CHECKED_IN','CANCELLED'], CHECKED_IN:['CHECKED_OUT'],
}
export const recordKinds = ['SUPPLIER','PURCHASE_ORDER','EXPENSE','SHIFT','LEAD','HOUSEKEEPING','MAINTENANCE','INCIDENT'] as const
export const kindLabels: Record<typeof recordKinds[number],string> = {
  SUPPLIER:'Suppliers', PURCHASE_ORDER:'Purchase orders', EXPENSE:'Expenses', SHIFT:'Shifts',
  LEAD:'Sales leads', HOUSEKEEPING:'Housekeeping', MAINTENANCE:'Maintenance', INCIDENT:'Incidents',
}
