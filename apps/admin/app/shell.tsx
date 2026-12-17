'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ADMIN_LANGUAGES, ADMIN_LANGUAGE_NAMES, isAdminLanguage, tKey } from '@/lib/i18n';
import { LanguageProvider, useLanguage, useT } from '@/lib/language';
import { installAdminErrorReporting } from '@/lib/report-errors';
import { supabase } from '@/lib/supabase';

/** Pagina's onder het menu Instellingen (Toegang en Accounts hebben een eigen knop). */
const SETTINGS_PATHS = ['/instellingen/bedrijf', '/instellingen/tickets', '/instellingen/spellen', '/instellingen/fotoboek'];
const isActive = (href: string, path: string) =>
  href === '/instellingen' ? path === href || SETTINGS_PATHS.some((p) => path.startsWith(p)) : path.startsWith(href);

const NAV: { href: string; label: string; platformAdmin?: boolean }[] = [
  { href: '/sessies', label: tKey('Tickets') },
  { href: '/spellen', label: tKey('Spellen') },
  { href: '/partners', label: tKey('Partners'), platformAdmin: true },
  { href: '/templates', label: tKey('Templates') },
  { href: '/puzzels', label: tKey('Puzzels') },
  { href: '/logging', label: tKey('Logging') },
  { href: '/instellingen', label: tKey('Instellingen') },
  { href: '/instellingen/leden', label: tKey('Toegang') },
  { href: '/instellingen/accounts', label: tKey('Accounts'), platformAdmin: true },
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

function Header() {
  const { user, org } = useAuth();
  const path = usePathname();
  const t = useT();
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
        {NAV.filter((n) => !n.platformAdmin || (org.platform && ['owner', 'admin'].includes(org.role))).map((n) => (
          <Link key={n.href} href={n.href} className={isActive(n.href, path) ? 'active' : ''}>
            {t(n.label)}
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
