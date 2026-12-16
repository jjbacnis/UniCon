/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks the real adapter with existing FE-04 forms and StrictMode/Query composition.
 */
import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AuthFlow } from '../AuthFlow';
import { createRealAuthAdapter } from '../realAuthAdapter';
import { AppProviders, useAuthSnapshot } from '../../../app/AppProviders';
import { createQueryClient } from '../../../app/query-client';
import { createTransport } from '../../../api/transport';
import { AuthRuntime } from './auth-runtime';
import { accessFixture, mockCoordination, profileFixture, success } from './test-fixtures';
let runtime: AuthRuntime | undefined;
beforeEach(mockCoordination);
afterEach(() => {
  runtime?.dispose();
  runtime = undefined;
  vi.restoreAllMocks();
});
function makeRuntime(scope: 'full' | 'onboarding' = 'full', complete = true) {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation((url) =>
      Promise.resolve(
        typeof url === 'string' &&
          (url.endsWith('/auth/refresh') || url.endsWith('/complete-onboarding'))
          ? success(accessFixture(url.endsWith('/complete-onboarding') ? 'full' : scope))
          : success(profileFixture(complete)),
      ),
    );
  runtime = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  return { runtime, fetcher };
}
function Consumer() {
  const state = useAuthSnapshot();
  return <p>{state.status}</p>;
}
test('StrictMode effect replay shares one bootstrap; actual unmount disposes the runtime', async () => {
  const { runtime, fetcher } = makeRuntime();
  await runtime.initializeFreshContext();
  const dispose = vi.spyOn(runtime, 'dispose');
  const view = render(
    <StrictMode>
      <AppProviders runtime={runtime}>
        <Consumer />
      </AppProviders>
    </StrictMode>,
  );
  await screen.findByText('full');
  expect(
    fetcher.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(1);
  expect(dispose).not.toHaveBeenCalled();
  view.unmount();
  await waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
});
test('existing Setup form resumes completed profile in restricted Session and elevates with {}', async () => {
  const { runtime, fetcher } = makeRuntime('onboarding');
  await runtime.initializeFreshContext();
  await runtime.bootstrap();
  const done = vi.fn();
  render(<AuthFlow adapter={createRealAuthAdapter(runtime)} onComplete={done} />);
  expect(screen.getByLabelText<HTMLInputElement>('First name').value).toBe('Review');
  expect(screen.queryByLabelText('Student email')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Join Unicon' }));
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(
    fetcher.mock.calls.find(
      ([path]) => typeof path === 'string' && path.endsWith('/complete-onboarding'),
    )?.[1]?.body,
  ).toBe('{}');
  expect(runtime.getSnapshot().status).toBe('full');
});
test('adapter omits empty optional lastName and avatar from first completion', async () => {
  const { runtime, fetcher } = makeRuntime('onboarding', false);
  await runtime.initializeFreshContext();
  await runtime.bootstrap();
  let elevated = false;
  fetcher.mockImplementation((url) => {
    if (typeof url === 'string' && url.endsWith('/complete-onboarding')) {
      elevated = true;
      return Promise.resolve(success(accessFixture()));
    }
    return Promise.resolve(success(profileFixture(elevated)));
  });
  await createRealAuthAdapter(runtime).complete({
    firstName: ' Review ',
    lastName: '',
    avatar: new File(['synthetic'], 'preview.png', { type: 'image/png' }),
  });
  expect(
    fetcher.mock.calls.find(
      ([path]) => typeof path === 'string' && path.endsWith('/complete-onboarding'),
    )?.[1]?.body,
  ).toBe('{"firstName":"Review"}');
  expect(runtime.queries.getMutationCache().getAll()).toHaveLength(0);
});
test('closing the existing form during a real operation suppresses UI continuation but preserves committed runtime', async () => {
  const { runtime, fetcher } = makeRuntime('onboarding');
  await runtime.initializeFreshContext();
  await runtime.bootstrap();
  let finish: (response: Response) => void = () => {};
  fetcher.mockImplementation((url) =>
    typeof url === 'string' && url.endsWith('/complete-onboarding')
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(success(profileFixture())),
  );
  const done = vi.fn(),
    view = render(<AuthFlow adapter={createRealAuthAdapter(runtime)} onComplete={done} />);
  await userEvent.click(screen.getByRole('button', { name: 'Join Unicon' }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([path]) => typeof path === 'string' && path.endsWith('/complete-onboarding'),
      ),
    ).toBe(true),
  );
  view.unmount();
  await act(async () => {
    finish(success(accessFixture()));
    await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe('full'));
  });
  expect(done).not.toHaveBeenCalled();
});
