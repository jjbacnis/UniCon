/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import logo from '../../assets/branding/logo.svg';
import icon from '../../assets/branding/icon.svg';
import { AuthFlow } from './AuthFlow';
import type { AuthAdapter, AuthStep, VerifiedIdentity } from './auth.types';
import './Auth.css';
export function AuthPage({
  basePath,
  adapter,
  onComplete,
}: {
  basePath: string;
  adapter: AuthAdapter | undefined;
  onComplete: (identity: VerifiedIdentity) => void;
}) {
  const [step, setStep] = useState<AuthStep>('email');
  const layout = useRef<HTMLElement>(null);
  const illustration = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const layoutElement = layout.current;
    const illustrationElement = illustration.current;
    if (!layoutElement || !illustrationElement || typeof ResizeObserver === 'undefined') return;
    function updateFrameHeight() {
      if (!layoutElement || !illustrationElement) return;
      layoutElement.style.setProperty(
        '--auth-icon-height',
        `${illustrationElement.getBoundingClientRect().height}px`,
      );
    }
    updateFrameHeight();
    const observer = new ResizeObserver(updateFrameHeight);
    observer.observe(illustrationElement);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="unicon-auth-page">
      <main ref={layout} className="unicon-auth-layout" id="main-content">
        <header className="unicon-auth-brand">
          <Link to={`${basePath}/feed`} aria-label="Unicon home">
            <img src={logo} alt="Unicon" />
          </Link>
        </header>
        <img ref={illustration} className="unicon-auth-illustration" src={icon} alt="" />
        <section className="unicon-auth-panel" data-step={step}>
          <AuthFlow
            adapter={adapter}
            onComplete={onComplete}
            onStepChange={setStep}
            guestPath={`${basePath}/feed`}
          />
        </section>
      </main>
      <footer>
        {['About', 'Privacy', 'Terms', 'Contact'].map((label) => (
          <Link key={label} to={`${basePath}/${label.toLowerCase()}`}>
            {label}
          </Link>
        ))}
      </footer>
    </div>
  );
}
