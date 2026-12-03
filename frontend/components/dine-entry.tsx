'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { ArrowRight, QrCode } from 'lucide-react'

export function DineEntry() {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  function openTable(event: FormEvent) {
    event.preventDefault()
    const value = code.trim()
    const token = /^[\w-]{43}$/.test(value) ? value : value.match(/\/table\/([\w-]{43})\/?(?:[?#].*)?$/)?.[1]
    if (!token) {
      setError('Enter the table link or code printed at your venue.')
      return
    }
    router.push('/table/' + token)
  }
  return <div className="dine-entry-page"><section className="shell simple">
    <div className="panel dine-entry-card">
      <QrCode size={42} /><h1>QR Dine</h1>
      <p>Scan the QR code at your table with your phone camera, or enter the link below to join.</p>
      <form className="fields" onSubmit={openTable}>
        <label className="field">Table link or code<input value={code} onChange={e => { setCode(e.target.value); setError('') }} required maxLength={360} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button">Open table <ArrowRight size={17} /></button>
      </form>
    </div>
  </section></div>
}
