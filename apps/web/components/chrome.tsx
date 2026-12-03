'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { ArrowUpRight, BedDouble, BriefcaseBusiness, ChevronDown, Gift, Heart, House, MapPin, Menu, Moon, PartyPopper, QrCode, Sun, UserRound, Utensils, X } from 'lucide-react'
import { defaultBrand } from '../../../packages/config/brand'
import { useAccount } from './state'
import type { Brand } from '../lib/api'

export function Lotus() {
  return <img className="lotus" src="/brand-lotus.png" width={45} height={41} alt="" />
}

export function Mark({ name = defaultBrand.name }: { name?: string }) {
  return (
    <span className="brand">
      <Lotus />
      <span className="brand-wordmark">{name}<small>Eat · Stay · Experience</small></span>
    </span>
  )
}

const navigation = [
  { label: 'Home', href: '/', icon: House },
  { label: 'Restaurants', href: '/explore?type=RESTAURANT', icon: Utensils },
  { label: 'Hotels', href: '/explore?type=HOTEL', icon: BedDouble },
  { label: 'QR Dine', href: '/dine', icon: QrCode },
  { label: 'Events', href: '/events', icon: PartyPopper },
  { label: 'Rewards', href: '/account?tab=rewards', icon: Gift },
  { label: 'For Business', href: '/onboarding', icon: BriefcaseBusiness },
]

function useNavState() {
  const path = usePathname()
  const params = useSearchParams()
  const type = params.get('type')
  return {
    path,
    active(href: string) {
      if (href === navigation[1].href) return path.startsWith('/restaurants') || (path === '/explore' && type === 'RESTAURANT')
      if (href === navigation[2].href) return path.startsWith('/hotels') || (path === '/explore' && type === 'HOTEL')
      if (href === '/dine') return path === '/dine' || path.startsWith('/table') || (path.startsWith('/restaurants') && params.has('guest'))
      if (href === '/account?tab=rewards') return path === '/account' && params.get('tab') === 'rewards'
      return path === href
    },
  }
}

function DesktopNav({ open, close }: { open: boolean; close: () => void }) {
  const { active } = useNavState()
  return (
    <nav id="primary-navigation" className={open ? 'main-nav is-open' : 'main-nav'} aria-label="Primary">
      {navigation.map(({ label, href, icon: Icon }) =>
        <Link className={active(href) ? 'selected' : undefined} aria-current={active(href) ? 'page' : undefined} href={href} key={href} onClick={close}>
          <Icon size={17} />{label}
        </Link>
      )}
    </nav>
  )
}

export function Header({ brand }: { brand: Brand }) {
  const path = usePathname()
  const router = useRouter()
  const user = useAccount().data
  const [open, setOpen] = useState(false)
  const [city, setCity] = useState('Mumbai')
  const [lastPath, setLastPath] = useState(path)
  if (lastPath !== path) {
    setLastPath(path)
    setOpen(false)
  }

  useEffect(() => {
    const stored = sessionStorage.getItem('aurevia-city')
    if (stored !== null) setCity(stored)
  }, [])

  return (
    <header className="site-header">
      <div className="shell nav-shell">
        <button className="icon-button mobile-menu" aria-label={open ? 'Close navigation' : 'Open navigation'}
          aria-controls="primary-navigation" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        <Link href="/" aria-label={brand.name + ' home'}><Mark name={brand.name} /></Link>
        <Suspense fallback={null}><DesktopNav open={open} close={() => setOpen(false)} /></Suspense>
        <div className="nav-actions">
          <div className="nav-city">
            <MapPin size={16} />
            <select aria-label="Choose city" value={city} onChange={event => {
              const value = event.target.value
              setCity(value)
              sessionStorage.setItem('aurevia-city', value)
              const params = new URLSearchParams(path === '/explore' ? window.location.search : '')
              params.delete('page')
              if (value) params.set('city', value)
              else params.delete('city')
              router.push('/explore' + (params.size ? '?' + params.toString() : ''))
            }}>
              <option>Mumbai</option><option>Lonavala</option><option>Goa</option><option>Pune</option><option>Nashik</option><option value="">All cities</option>
            </select>
            <ChevronDown size={13} />
          </div>
          <Link className="icon-button nav-fav" href="/account?tab=saved" aria-label="Saved places"><Heart size={21} /></Link>
          <Link className="button nav-sign" href={user ? '/account' : '/sign-in'}>{user ? user.name.split(' ')[0] : 'Sign in'}</Link>
        </div>
      </div>
    </header>
  )
}

function DockLinks() {
  const { path, active } = useNavState()
  if (['/admin', '/developer', '/dashboard', '/kitchen', '/pos', '/staff'].some(route => path.startsWith(route))) return null
  const links = [...navigation.slice(0, 4), { label: 'Account', href: '/account', icon: UserRound }]
  return (
    <nav className="mobile-dock" aria-label="Quick navigation">
      {links.map(({ label, href, icon: Icon }) =>
        <Link key={href} href={href} className={active(href) ? 'active' : undefined} aria-current={active(href) ? 'page' : undefined}>
          <Icon size={21} /><span>{label}</span>
        </Link>
      )}
    </nav>
  )
}

export function MobileDock() {
  return <Suspense fallback={null}><DockLinks /></Suspense>
}

export function Footer({ brand }: { brand: Brand }) {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    if (localStorage.getItem('aurevia-theme') === 'dark') {
      document.documentElement.dataset.theme = 'dark'
      setDark(true)
    }
  }, [])
  function theme() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('aurevia-theme', next)
    setDark(!dark)
  }
  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <div><Link href="/"><Mark name={brand.name} /></Link><p>Find a table, order something good, or get away for a few days.</p></div>
        <div><h2>Explore</h2><Link href="/explore?type=RESTAURANT">Restaurants</Link><Link href="/explore?type=HOTEL">Hotels</Link><Link href="/reserve">Book a table</Link><Link href="/events">Events</Link><Link href="/dine">QR Dine</Link></div>
        <div><h2>For businesses</h2><Link href="/onboarding">List your venue <ArrowUpRight size={13} /></Link><Link href="/dashboard">Business workspace</Link></div>
        <div><h2>Your account</h2><Link href="/account">Orders and stays</Link><Link href="/account?tab=support">Help and support</Link>
          <button className="text-button" onClick={theme}>{dark ? <Sun size={15} /> : <Moon size={15} />} {dark ? 'Light appearance' : 'Dark appearance'}</button>
        </div>
      </div>
      <div className="shell footer-bottom"><span>© {new Date().getFullYear()} {brand.name} Hospitality</span><span>India · INR</span></div>
    </footer>
  )
}
