type OpeningWindow={day:number;opens:string;closes:string}
const minuteMs=60_000
const indiaClockOffset=330*minuteMs
const minutes=(hour:number,minute:number)=>hour*60+minute
const parseMinutes=(value:string)=>{
  const [hour,minute]=value.split(':').map(Number)
  return minutes(hour,minute)
}

export function openAt(weekly:unknown,when=new Date()) {
  if(weekly==null) return true
  const local=new Date(when.getTime()+indiaClockOffset)
  const day=local.getUTCDay(),current=minutes(local.getUTCHours(),local.getUTCMinutes())
  return (weekly as OpeningWindow[]).some(row=>{
    const from=parseMinutes(row.opens),to=parseMinutes(row.closes)
    if(from<to) return row.day===day&&current>=from&&current<to
    return (row.day===day&&current>=from)||((row.day+1)%7===day&&current<to)
  })
}

export function openForReservation(weekly:unknown,start:Date,end:Date) {
  if(weekly==null) return true
  for(let time=start.getTime();time<end.getTime();time+=minuteMs) {
    if(!openAt(weekly,new Date(time))) return false
  }
  return true
}
