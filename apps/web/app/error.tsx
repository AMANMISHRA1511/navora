'use client'
export default function ErrorPage({reset}:{reset:()=>void}) {
  return <section className="shell simple"><h1>This page is temporarily unavailable.</h1><button type="button" className="button" onClick={()=>reset()}>Try again</button></section>
}
