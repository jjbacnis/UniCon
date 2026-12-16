/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Selects Guest/Student presentation scenarios without credentials or authentication state.
 */

import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { AppRoutes } from '../app/AppRoutes';
import './Demo.css';

function DemoComposition() {
  const location = useLocation();
  const student = location.pathname.startsWith('/student');
  return (
    <div className="unicon-demo">
      <header className="unicon-demo__banner">
        <div>
          <strong>Unicon Demo</strong>
          <p>Presentation only · no authentication or API connection</p>
        </div>
        <nav aria-label="Demo presentation">
          <Link to="/guest/feed" aria-current={!student ? 'page' : undefined}>
            Guest layout
          </Link>
          <Link to="/student/feed" aria-current={student ? 'page' : undefined}>
            Student layout
          </Link>
        </nav>
      </header>
      <Routes>
        <Route path="/guest/*" element={<AppRoutes variant="guest" basePath="/guest" />} />
        <Route path="/student/*" element={<AppRoutes variant="student" basePath="/student" />} />
        <Route path="*" element={<Navigate to="/guest/feed" replace />} />
      </Routes>
    </div>
  );
}

export function DemoApp() {
  return (
    <HashRouter>
      <DemoComposition />
    </HashRouter>
  );
}
