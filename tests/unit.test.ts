import assert from 'node:assert/strict'
import test from 'node:test'
import { checkout, dates, roomRequest, taxLine } from '../packages/validation'

test('GST-inclusive and GST-exclusive prices reconcile in integer paise',()=>{
  assert.deepEqual(taxLine(10000,3,500,false),{net:30000,tax:1500,total:31500})
  assert.deepEqual(taxLine(10500,3,500,true),{net:30000,tax:1500,total:31500})
  assert.deepEqual(taxLine(10500,1,500,true,500),{net:9524,tax:476,total:10000})
  assert.deepEqual(taxLine(55000,1,1800,false,55000),{net:0,tax:0,total:0})
})
test('rejects invalid dates, quantities, delivery addresses and unowned session shapes',()=>{
  const branchId='00000000-0000-4000-8000-000000000010'
  assert.equal(dates.safeParse({arrival:'2026-11-29',departure:'2026-12-01'}).success,true)
  assert.equal(dates.safeParse({arrival:'2026-02-29',departure:'2026-03-01'}).success,false)
  assert.equal(dates.safeParse({arrival:'2026-11-30',departure:'2026-11-29'}).success,false)
  assert.equal(roomRequest.safeParse({branchId,typeId:branchId,arrival:'2026-11-30',departure:'2026-12-31',email:'guest@example.net',guests:2}).success,false)
  assert.equal(checkout.safeParse({branchId,mode:'DINE_IN',items:[{itemId:branchId,quantity:1}]}).success,false)
  assert.equal(checkout.safeParse({branchId,mode:'DELIVERY',items:[{itemId:branchId,quantity:1}]}).success,false)
  assert.equal(checkout.safeParse({branchId,mode:'TAKEAWAY',items:[{itemId:branchId,quantity:0}]}).success,false)
})
