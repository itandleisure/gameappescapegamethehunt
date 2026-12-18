'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Accounts staat nu als tabblad op de pagina Toegang; oude links sturen daarheen door. */
export default function AccountsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/instellingen/leden?tab=accounts');
  }, [router]);
  return null;
}
