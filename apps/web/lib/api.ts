import type { eventKinds, hotelServiceKinds } from '../../../packages/types/hospitality'

export type Brand={name:string,accent:string}
export type Listing={id:string;slug:string;name:string;type:'RESTAURANT'|'HOTEL';city:string;locality:string;address:string;
  category:string;description:string;image:string;featured:boolean;openForOrders:boolean;reservationsEnabled:boolean;roomTypes?:{rate:number}[]}
export type Dish={id:string;name:string;category:string;description:string;price:number;prepMinutes:number;taxBps:number;inclusive:boolean;available:boolean;stock?:number;reserved?:number;active?:boolean}
export type RoomType={id:string;name:string;description:string;rate:number;maxGuests:number;airConditioned:boolean;_count?:{rooms:number};rooms?:{id:string;number:string}[]}
export type Review={id:string;rating:number;body:string;createdAt:string;user:{name:string}}
export type Venue=Omit<Listing,'roomTypes'>&{menuItems:Dish[];roomTypes:RoomType[];reviews:Review[];property?:{amenities:string[];roomCount?:number;checkIn?:string;checkOut?:string;website?:string}|null}
export type User={id:string;name:string;email:string|null;username?:string;mustChangePassword?:boolean;canRegisterVenues?:boolean;platformRole:string|null;memberships:{businessId:string;business:string;branchId:string|null;role:string}[]}
export type Branch={id:string;businessId:string;name:string;slug:string;type:Listing['type'];city:string;published:boolean;isOwner?:boolean;permissions:string[]}
export type Invoice={id:string;reference:string;net:number;tax:number;discount:number;total:number;createdAt:string}
export type Payment={provider:string;status:string;amount:number}
export type Order={id:string;reference:string;branchId:string;status:string;total:number;net:number;tax:number;discount:number;mode:string;address?:string;prepMinutes?:number;
  branch:{name:string;slug:string};tableGuest?:{name:string;dining:{table:{label:string}}};tableGuestId?:string;parentId?:string;createdAt:string;invoice?:Invoice;
  items:{id:string;name:string;notes?:string;quantity:number;total:number;prepMinutes?:number}[];payments:Payment[]}
export type Booking={id:string;reference:string;branchId:string;status:string;createdAt:string;arrival:string;departure:string;guests:number;total:number;net:number;tax:number;
  branch:{name:string;slug:string};room:{number:string;type:RoomType};user?:{name:string};guestCode?:string;invoice?:Invoice;payments:Payment[]}
export type Ticket={id:string;reference:string;subject:string;body:string;status:string;branch?:{name:string};user?:{name:string};messages:{id:string;body:string}[]}
export type WaitRequest={id:string;kind:string;status:string;guest?:{name:string;dining:{table:{label:string}};orders:Order[]}}
export type DiningReservation={id:string;reference:string;startsAt:string;endsAt:string;partySize:number;status:string;
  branch:{id:string;name:string;slug:string}}
export type EventInquiry={id:string;reference:string;kind:typeof eventKinds[number];eventDate:string;partySize:number;
  lead:{status:string;branch:{name:string;slug:string}}}
export type HotelServiceRequest={id:string;kind:typeof hotelServiceKinds[number];status:string;createdAt:string}
export const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:value%100?2:0}).format(value/100)
export const label=(value:string)=>value.toLowerCase().split('_').map(word=>word.charAt(0).toUpperCase()+word.slice(1)).join(' ')
export const today=(offset=0)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+offset*86400000))
export const paid=(payments:Payment[])=>payments?.filter(p=>p.status==='CAPTURED').reduce((a,p)=>a+p.amount,0)??0
export class ApiError extends Error {
  constructor(public status:number,message:string) {super(message)}
}
export async function read<T>(path:string,body?:unknown,key?:string):Promise<T> {
  const response=await fetch('/backend/'+path,{method:body===undefined?'GET':'POST',
    headers:body===undefined?undefined:{'Content-Type':'application/json','X-Aurevia-Client':'1',...(key?{'Idempotency-Key':key}:{})},
    body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'})
  const result=await response.json().catch(()=>null)
  if(!response.ok) throw new ApiError(response.status,result?.message??'This action is temporarily unavailable.')
  return result as T
}
export async function serverRead<T>(path:string):Promise<T> {
  const result=await fetch((process.env.API_INTERNAL_URL??'http://127.0.0.1:4000')+'/'+path,{cache:'no-store',signal:AbortSignal.timeout(5000)})
  if(!result.ok)throw new ApiError(result.status,'This page could not be loaded.')
  return result.json()
}
