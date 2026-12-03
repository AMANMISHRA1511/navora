import { defaultBrand } from '../../shared/config/brand'
import { db } from './client'
import { hashPassword, token } from '../auth'

const listings = [
  {slug:'ember-and-olive',name:'Ember & Olive',city:'Mumbai',locality:'Bandra West',address:'Bandra West, Mumbai',category:'Modern Indian',
    description:'A neighbourhood dining room built around an open fire, thoughtful Indian cooking, and long evenings with friends.',
    image:'/images/ember.jpg',type:'RESTAURANT',featured:true,sortOrder:1},
  {slug:'the-wildfern-house',name:'The Wildfern House',city:'Lonavala',locality:'Lonavala Hills',address:'Lonavala, Maharashtra',category:'Boutique retreat',
    description:'A quiet hillside stay with leafy views, slow mornings, and spacious rooms for short escapes.',
    image:'/images/wildfern.jpg',type:'HOTEL',featured:true,sortOrder:2},
  {slug:'banyan-social',name:'Banyan Social',city:'Mumbai',locality:'Colaba',address:'Colaba, Mumbai',category:'Seasonal café',
    description:'A sunny café for generous seasonal plates, good coffee, and unhurried catch-ups.',
    image:'/images/banyan.jpg',type:'RESTAURANT',featured:true,sortOrder:3},
  {slug:'the-shoreline',name:'The Shoreline',city:'Goa',locality:'Candolim',address:'Candolim, Goa',category:'Coastal resort',
    description:'An intimate coastal hideaway with poolside afternoons and garden-view rooms.',
    image:'/images/shore.jpg',type:'HOTEL',featured:true,sortOrder:4},
  {slug:'the-spice-table',name:'The Spice Table',city:'Pune',locality:'Koregaon Park',address:'Koregaon Park, Pune',category:'Regional Indian',
    description:'Regional Indian dishes and imaginative small plates in a softly lit dining room.',
    image:'/images/table.jpg',type:'RESTAURANT',featured:false,sortOrder:5},
  {slug:'lakewood-lodge',name:'Lakewood Lodge',city:'Nashik',locality:'Gangapur',address:'Gangapur, Nashik',category:'Lakeside stay',
    description:'A small lakeside lodge with open-air terraces and simple, comfortable rooms.',
    image:'/images/lake.jpg',type:'HOTEL',featured:false,sortOrder:6},
]
const dishes={
  'ember-and-olive': [['Starters','Charred paneer','Green chutney, peppers, and smoked yogurt.',34000],['Mains','Wok-fried rice','Seasonal vegetables, spring onion, and a hot wok.',29000],['Mains','Ember-grilled chicken','Slow-marinated chicken, whole spices, and lime.',56000],['Desserts','Baked cardamom cheesecake','Cardamom custard, toasted pistachio, and cream.',31000]],
  'banyan-social':[['All day','Avocado toast','Sourdough, avocado, pickled onions, and greens.',39000],['All day','Garden bowl','Millets, greens, and a lemon tahini dressing.',42000],['Coffee','Cold brew','Single-origin coffee, steeped overnight.',22000]],
  'the-spice-table':[['Starters','Tandoori mushroom','Wild mushrooms and spiced yogurt.',35000],['Mains','Malabar vegetable curry','Coconut curry, roasted vegetables, and rice.',48000],['Desserts','Coconut panna cotta','Fresh coconut and jaggery syrup.',31000]],
} as const
async function seed() {
  if (process.env.AUREVIA_ALLOW_SEED!=='true' || process.env.NODE_ENV==='production') throw new Error('Development seed is disabled.')
  const password=process.env.DEV_PASSWORD ?? 'AureviaLocal!2026'
  const passwordHash=await hashPassword(password)
  const users={}
  const demoUsers=[['guest','Avery Guest',null],['manager','Morgan Rao',null],['waiter','Shiv Patil',null],['chef','Anita Shah',null],
    ['reception','Riya Jain',null],['admin','Navora Administrator','ADMIN'],['developer','Navora Developer','DEVELOPER']] as const
  for (const [handle,name,platformRole] of demoUsers) {
    const email=handle+'@aurevia.example'
    Object.assign(users,{[handle]:await db.user.upsert({where:{email},create:{email,name,passwordHash,platformRole},update:{}})})
  }
  const staff=users as Record<string,{id:string}>
  await db.branding.upsert({where:{key:'primary'},create:{key:'primary',...defaultBrand},update:{}})
  for (const listing of listings) {
    let branch=await db.branch.findUnique({where:{slug:listing.slug}})
    if (!branch) {
      branch=await db.branch.create({data:{...listing,published:true,reservationsEnabled:listing.type==='RESTAURANT',business:{create:{name:listing.name}}}})
      await db.membership.create({data:{userId:staff.manager.id,businessId:branch.businessId,role:'OWNER'}})
      if (listing.type==='RESTAURANT') {
        await db.membership.createMany({data:[{userId:staff.waiter.id,businessId:branch.businessId,branchId:branch.id,role:'WAITER'},
          {userId:staff.chef.id,businessId:branch.businessId,branchId:branch.id,role:'CHEF'}]})
        const menu=dishes[listing.slug as keyof typeof dishes]
        await db.menuItem.createMany({data:menu.map(([category,name,description,price])=>({branchId:branch!.id,category,name,description,price,stock:32}))})
        await db.diningTable.createMany({data:[{branchId:branch.id,label:'T-08',seats:4,qrCode:token(),waiterId:staff.waiter.id},
          {branchId:branch.id,label:'T-12',seats:6,qrCode:token(),waiterId:staff.waiter.id}]})
        await db.voucher.create({data:{branchId:branch.id,code:'WELCOME',amount:10000,remaining:50}})
      } else {
        await db.membership.create({data:{userId:staff.reception.id,businessId:branch.businessId,branchId:branch.id,role:'RECEPTION'}})
      }
    }
    if (listing.type==='HOTEL' && !await db.roomType.count({where:{branchId:branch.id}})) {
      await db.$transaction([db.roomType.create({data:{branchId:branch.id,name:'Deluxe AC',description:'King bed, private bathroom, and air conditioning.',
          image:listing.image,rate:listing.slug==='the-wildfern-house'?680000:840000,maxGuests:2,airConditioned:true,
          rooms:{create:{number:'201'}}}}),
        db.roomType.create({data:{branchId:branch.id,name:'Garden Room',description:'Queen bed, garden outlook, private bathroom, and fan.',
          image:listing.image,rate:420000,maxGuests:3,airConditioned:false,rooms:{create:[{number:'101'},{number:'102'}]}}})])
    }
  }
  console.log('Development marketplace and accounts seeded.')
}
seed().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>db.$disconnect())
