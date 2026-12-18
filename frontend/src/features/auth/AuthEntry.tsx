/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Dialog } from '../../components/ui/Dialog';
import { AuthFlow } from './AuthFlow';
import type { AuthAdapter, VerifiedIdentity } from './auth.types';
import './Auth.css';
const EntryContext = createContext<(() => void) | undefined>(undefined);
export function useAuthEntry() {
  return useContext(EntryContext);
}
export function AuthEntry({
  children,
  adapter,
  onComplete,
}: {
  children: ReactNode;
  adapter: AuthAdapter | undefined;
  onComplete: (identity: VerifiedIdentity, modal: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);
  return (
    <EntryContext.Provider value={() => setOpen(true)}>
      {children}
      {open && (
        <div className="unicon-auth-modal">
          <Dialog open onClose={() => setOpen(false)} title="Join Unicon">
            <AuthFlow
              adapter={adapter}
              modal
              onComplete={(identity) => {
                setOpen(false);
                onComplete(identity, true);
              }}
            />
          </Dialog>
        </div>
      )}
    </EntryContext.Provider>
  );
}
