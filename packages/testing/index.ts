export function appPorts() {
  return { api:process.env.TEST_API_URL ?? 'http://127.0.0.1:4000', web:process.env.TEST_WEB_URL ?? 'http://localhost:3000' }
}
