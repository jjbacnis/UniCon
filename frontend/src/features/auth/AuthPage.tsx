/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { Link } from 'react-router';
import logo from '../../assets/branding/logo.svg';
import icon from '../../assets/branding/icon.svg';
import { AuthFlow } from './AuthFlow';
import type { AuthAdapter, VerifiedIdentity } from './auth.types';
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
  return (
    <div className="unicon-auth-page">
      <header>
        <Link to={`${basePath}/feed`} aria-label="Unicon home">
          <img src={logo} alt="Unicon" />
        </Link>
      </header>
      <main className="unicon-auth-layout" id="main-content">
        <img className="unicon-auth-illustration" src={icon} alt="" />
        <section>
          <AuthFlow adapter={adapter} onComplete={onComplete} />
          <Link className="unicon-auth-guest" to={`${basePath}/feed`}>
            Continue as a guest
          </Link>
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
