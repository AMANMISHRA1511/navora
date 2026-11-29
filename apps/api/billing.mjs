// Integer minor units; tax rate supplied by an authorized tax configuration.
export function calculateBill({subtotal,discount=0,taxBasisPoints=0,voucher=0}){
for(const n of [subtotal,discount,taxBasisPoints,voucher])if(!Number.isSafeInteger(n)||n<0)throw new RangeError('Invalid amount');
if(discount>subtotal||taxBasisPoints>10000)throw new RangeError('Invalid discount or tax rate');
const taxable=BigInt(subtotal-discount);
const tax=(taxable*BigInt(taxBasisPoints)+5000n)/10000n;
const total=taxable+tax;
if(total>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('Amount too large');
const applied=BigInt(voucher)>total?total:BigInt(voucher);
return {subtotal,discount,taxable:Number(taxable),tax:Number(tax),total:Number(total),voucher:Number(applied),payable:Number(total-applied)};
}
