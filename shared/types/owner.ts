export const managedStaffRoles = ['MANAGER','CHEF','WAITER','CASHIER','RECEPTION','SUPPORT','ACCOUNTANT','DELIVERY_CAPTAIN'] as const

export const venueDocumentLabels = {
  BUSINESS_REGISTRATION: 'Business registration',
  OPERATING_LICENSE: 'Trade or hotel operating license',
  FOOD_SAFETY: 'FSSAI license',
  TAX_REGISTRATION: 'GST registration',
  FIRE_CLEARANCE: 'Fire safety clearance',
  TOURISM_REGISTRATION: 'Tourism registration',
  PROPERTY_AUTHORIZATION: 'Property ownership or authorization',
  INSURANCE: 'Insurance certificate',
} as const
export const requiredVenueDocuments = ['BUSINESS_REGISTRATION','OPERATING_LICENSE'] as const
export const captainDocumentLabels = { DRIVING_LICENSE:'Driving license', VEHICLE_REGISTRATION:'Vehicle registration' } as const
