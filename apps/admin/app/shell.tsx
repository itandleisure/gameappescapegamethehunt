'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ADMIN_LANGUAGES, ADMIN_LANGUAGE_NAMES, isAdminLanguage, tKey } from '@/lib/i18n';
import { LanguageProvider, useLanguage, useT } from '@/lib/language';
import { installAdminErrorReporting } from '@/lib/report-errors';
import { supabase } from '@/lib/supabase';

/** Pagina's onder het menu Instellingen (Toegang, met het tabblad Accounts, heeft een eigen knop). */
const SETTINGS_PATHS = ['/instellingen/bedrijf', '/instellingen/tickets', '/instellingen/spellen', '/instellingen/fotoboek'];
const isActive = (href: string, path: string) =>
  href === '/instellingen'
    ? path === href || SETTINGS_PATHS.some((p) => path.startsWith(p))
    : href === '/instellingen/leden'
      ? path.startsWith(href) || path.startsWith('/instellingen/accounts') || path.startsWith('/instellingen/partners')
      : path.startsWith(href);

const NAV: { href: string; label: string; platformAdmin?: boolean; noInstructor?: boolean }[] = [
  { href: '/dashboard', label: tKey('Dashboard'), noInstructor: true },
  { href: '/sessies', label: tKey('Tickets') },
  { href: '/spellen', label: tKey('Spellen') },
  { href: '/partners', label: tKey('Partners'), platformAdmin: true },
  { href: '/templates', label: tKey('Templates') },
  { href: '/puzzels', label: tKey('Puzzels') },
  { href: '/logging', label: tKey('Logging') },
  { href: '/bestellingen', label: tKey('Bestellingen'), noInstructor: true },
  { href: '/facturatie', label: tKey('Facturatie'), platformAdmin: true },
  { href: '/instellingen', label: tKey('Instellingen') },
  { href: '/instellingen/leden', label: tKey('Toegang') },
];

/** Taalkeuze van de beheerapp; wordt per gebruiker onthouden. */
export function LanguagePicker() {
  const { lang, setLang } = useLanguage();
  const t = useT();
  return (
    <select
      className="langpick"
      aria-label={t('Taal')}
      title={t('Taal')}
      value={lang}
      onChange={(e) => {
        if (isAdminLanguage(e.target.value)) setLang(e.target.value);
      }}
    >
      {ADMIN_LANGUAGES.map((l) => (
        <option key={l} value={l}>
          {ADMIN_LANGUAGE_NAMES[l]}
        </option>
      ))}
    </select>
  );
}

/** Aantal nieuwe bestellingen van partners, voor het platform (ververst elke minuut). */
function useNewOrders(enabled: boolean, path: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const load = async () => {
      const { count: n } = await supabase().from('shop_orders').select('id', { count: 'exact', head: true }).eq('status', 'new');
      if (!stop) setCount(n ?? 0);
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [enabled, path]);
  return enabled ? count : 0;
}

function Header() {
  const { user, org } = useAuth();
  const path = usePathname();
  const t = useT();
  const platformAdmin = !!org && org.platform && ['owner', 'admin'].includes(org.role);
  const newOrders = useNewOrders(platformAdmin, path);
  if (!user || !org) return null;
  return (
    <header className="top">
      <span className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-dark.png" alt="" className="logo only-light" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-light.png" alt="" className="logo only-dark" />
        Escape Game The Hunt
      </span>
      <nav>
        {NAV.filter((n) => (!n.platformAdmin || platformAdmin) && (!n.noInstructor || org.role !== 'instructor')).map((n) => (
          <Link key={n.href} href={n.href} className={isActive(n.href, path) ? 'active' : ''}>
            {t(n.label)}
            {n.href === '/bestellingen' && newOrders > 0 ? (
              <span className="navcount" title={t('{n} nieuwe bestellingen', { n: newOrders })}>
                {newOrders}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      <span className="who">
        <span className="email">
          {org.name} · {user.email}
        </span>
        <LanguagePicker />
        <button className="link" onClick={() => void supabase().auth.signOut()}>
          {t('Uitloggen')}
        </button>
      </span>
    </header>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { loading } = useAuth();
  const t = useT();
  if (loading) return <main className="muted">{t('Laden…')}</main>;
  return <main>{children}</main>;
}

export function Shell({ children }: { children: ReactNode }) {
  // Fouten in het beheer zelf komen ook in het logboek.
  useEffect(() => installAdminErrorReporting(), []);
  return (
    <LanguageProvider>
      <AuthProvider>
        <Header />
        <Gate>{children}</Gate>
      </AuthProvider>
    </LanguageProvider>
  );
}
