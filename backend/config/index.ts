export const minute = 60_000
export const checkoutDuration = 15 * minute
export const sessionDuration = 14 * 24 * 60 * minute
export const nowPlus = (ms: number) => new Date(Date.now() + ms)
