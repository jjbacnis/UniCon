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
  const [anchorHeight, setAnchorHeight] = useState<number>();
  const welcomeHeight = useRef<number>();
  const layout = useRef<HTMLElement>(null);
  const illustration = useRef<HTMLImageElement>(null);
  const section = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const layoutElement = layout.current;
    const illustrationElement = illustration.current;
    const sectionElement = section.current;
    if (
      !layoutElement ||
      !illustrationElement ||
      !sectionElement ||
      typeof ResizeObserver === 'undefined'
    )
      return;

    function updateAnchor() {
      if (!layoutElement || !illustrationElement || !sectionElement) return;
      if (step === 'email') {
        welcomeHeight.current = sectionElement.getBoundingClientRect().height;
        setAnchorHeight(undefined);
        return;
      }
      const referenceHeight = welcomeHeight.current;
      if (step !== 'verification' || referenceHeight === undefined || window.innerWidth < 992) {
        setAnchorHeight(undefined);
        return;
      }
      const imageBounds = illustrationElement.getBoundingClientRect();
      const layoutBounds = layoutElement.getBoundingClientRect();
      const bottomPadding = Number.parseFloat(getComputedStyle(layoutElement).paddingBottom);
      const targetTop = imageBounds.top + imageBounds.height / 2 - referenceHeight / 2;
      // Keep the Welcome anchor only while the real OTP content fits above the footer.
      // Larger text, errors and short viewports return to normal document flow.
      const fits = targetTop + sectionElement.scrollHeight <= layoutBounds.bottom - bottomPadding;
      setAnchorHeight(fits ? referenceHeight : undefined);
    }

    updateAnchor();
    const observer = new ResizeObserver(updateAnchor);
    observer.observe(layoutElement);
    observer.observe(sectionElement);
    const flowElement = sectionElement.querySelector('.unicon-auth-flow');
    if (flowElement) observer.observe(flowElement);
    observer.observe(illustrationElement);
    return () => observer.disconnect();
  }, [step]);

  return (
    <div className="unicon-auth-page">
      <header>
        <Link to={`${basePath}/feed`} aria-label="Unicon home">
          <img src={logo} alt="Unicon" />
        </Link>
      </header>
      <main ref={layout} className="unicon-auth-layout" id="main-content">
        <img ref={illustration} className="unicon-auth-illustration" src={icon} alt="" />
        <section
          ref={section}
          style={{ height: step === 'verification' ? anchorHeight : undefined }}
        >
          <AuthFlow adapter={adapter} onComplete={onComplete} onStepChange={setStep} />
          {step !== 'verification' && (
            <Link className="unicon-auth-guest" to={`${basePath}/feed`}>
              Continue as a guest
            </Link>
          )}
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
