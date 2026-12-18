/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Isolated memory-only demo authentication; no credentials or network requests.
 */

import type { DemoAuth, DemoScenario } from './demoAuthAdapter';
export function DemoAuthControls({ auth, onReset }: { auth: DemoAuth; onReset: () => void }) {
  return (
    <details className="unicon-demo-auth-controls">
      <summary>Demo authentication controls</summary>
      <p>
        Use any email at <strong>campus.example.test</strong>. Code: <strong>012345</strong>. No
        email is sent. Reload resets this demo session.
      </p>
      <label>
        Scenario{' '}
        <select
          defaultValue="new"
          onChange={(event) => {
            auth.select(event.target.value as DemoScenario);
            onReset();
          }}
        >
          <option value="new">New student</option>
          <option value="returning">Returning student</option>
          <option value="incomplete">Incomplete profile</option>
          <option value="inactive">Inactive account (after proof)</option>
          <option value="sessionLimit">Session limit (after proof)</option>
          <option value="unavailable">Service unavailable</option>
          <option value="rateLimit">Rate limit</option>
        </select>
      </label>
      <button onClick={() => auth.advance(60_000)}>Advance 60 seconds</button>
      <button onClick={() => auth.advance(300_000)}>Advance 5 minutes</button>
      <button onClick={() => auth.advance(600_000)}>Advance 10 minutes</button>
      <button
        onClick={() => {
          auth.reset();
          onReset();
        }}
      >
        Reset demo session
      </button>
    </details>
  );
}
