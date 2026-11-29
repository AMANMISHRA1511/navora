import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateBill} from '../apps/api/billing.mjs';
test('discount before tax and payment voucher',()=>assert.deepEqual(calculateBill({subtotal:50000,discount:5000,taxBasisPoints:500,voucher:5000}),{subtotal:50000,discount:5000,taxable:45000,tax:2250,total:47250,voucher:5000,payable:42250}));
test('voucher cannot create negative payable',()=>assert.equal(calculateBill({subtotal:100,voucher:200}).payable,0));
test('invalid discount rejected',()=>assert.throws(()=>calculateBill({subtotal:100,discount:101})));
