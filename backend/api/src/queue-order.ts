type QueuedOrder={
  id:string
  createdAt:Date
  kitchen:{createdAt:Date}|null
}

export const queueOrderBy=[{kitchen:{createdAt:'asc' as const}},{id:'asc' as const}]

export function earlierInKitchen(target:QueuedOrder) {
  const queuedAt=target.kitchen?.createdAt??target.createdAt
  const before=(field:'id'|'orderId')=>[
    {createdAt:{lt:queuedAt}},
    {createdAt:queuedAt,[field]:{lt:target.id}},
  ]
  return {OR:[
    {kitchen:{is:{OR:before('orderId')}}},
    {kitchen:{is:null},OR:before('id')},
  ]}
}
