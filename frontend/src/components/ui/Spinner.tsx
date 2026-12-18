/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Displays a decorative progress indicator; the caller supplies accessible status text.
 */

import './Spinner.css';

export function Spinner() {
  return <span className="unicon-spinner" aria-hidden="true" />;
}
