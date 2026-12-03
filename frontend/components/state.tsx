'use client'
import { useSelectedLayoutSegment } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { io } from 'socket.io-client'
import { read,type User } from '../lib/api'
import { create } from 'zustand'

export function MarketplaceOnly({children}:{children:ReactNode}) {
  const segment=useSelectedLayoutSegment()
  return segment==='site'?null:children
}

export function Providers({children,platform=true}:{children:ReactNode;platform?:boolean}) {
  const segment=useSelectedLayoutSegment()
  const marketplace=platform&&segment!=='site'
  const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false,staleTime:15000,refetchOnWindowFocus:true}}}))
  useEffect(()=>{
    if(marketplace&&process.env.NODE_ENV==='production'&&'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(()=>{})
    }
  },[marketplace])
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
export const useAccount=()=>useQuery({queryKey:['auth/me'],queryFn:()=>read<User|null>('auth/me')})
export function useData<T>(path:string|undefined,interval?:number) {
  return useQuery({queryKey:[path],enabled:Boolean(path),queryFn:()=>read<T>(path!),refetchInterval:interval})
}
export function useLive(branchId?:string,enabled=true) {
  const client=useQueryClient()
  useEffect(()=>{
    if(!enabled)return
    let done=false
    let offset='0'
    const socket=io({autoConnect:false,addTrailingSlash:false,tryAllTransports:true,transports:['websocket','polling']})
    const refreshLiveData=()=>void client.invalidateQueries({
      predicate:({queryKey})=>!['auth/me','brand','health'].includes(String(queryKey[0])),
    })
    const subscribe=()=>socket.emit('subscribe',{branchId,after:offset})
    socket.on('connect',subscribe)
    socket.on('events',(events:{id:string}[])=>{
      if(events.length) {offset=events.at(-1)!.id;refreshLiveData()}
    })
    read<{id:string}>('events/cursor').then(record=>{
      if(!done){offset=record.id;socket.connect();refreshLiveData()}
    }).catch(()=>{})
    return ()=>{done=true;socket.disconnect()}
  },[branchId,enabled,client])
}
type Line={itemId:string;quantity:number;notes?:string}
type Cart={branchId?:string;lines:Line[];set:(branch:string,item:string,quantity:number)=>void;note:(item:string,value:string)=>void;clear:()=>void}
export const useCart=create<Cart>(set=>({
  lines:[],set:(branchId,itemId,quantity)=>set(state=>{
    const lines=state.branchId===branchId?state.lines:[]
    if(quantity<=0) return {branchId,lines:lines.filter(line=>line.itemId!==itemId)}
    return {branchId,lines:lines.some(l=>l.itemId===itemId)?lines.map(l=>l.itemId===itemId?{...l,quantity}:l):[...lines,{itemId,quantity}]}
  }),note:(itemId,notes)=>set(state=>({lines:state.lines.map(line=>line.itemId===itemId?{...line,notes}:line)})),
  clear:()=>set({branchId:undefined,lines:[]}),
}))
export function useAction() {
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
  const client=useQueryClient()
  async function run(fn:()=>Promise<unknown>,success?:string) {
    if(busy)return
    setError('');setNotice('');setBusy(true)
    try { await fn();if(success)setNotice(success);void client.invalidateQueries() }
    catch(problem){setError(problem instanceof Error?problem.message:'Please try again.')}
    finally {setBusy(false)}
  }
  return {error,busy,notice,run}
}
export function Status({error,notice}:{error?:string;notice?:string}) {
  return <>{error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="form-notice" role="status">{notice}</p>}</>
}
