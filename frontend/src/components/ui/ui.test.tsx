/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks reusable control semantics; real native dialog focus is verified in Chromium.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { Button } from './Button';
import { Input } from './Input';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { IconButton } from './IconButton';

test('primary actions support keyboard activation and native disabled behavior', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(
    <>
      <Button onClick={action}>Continue</Button>
      <Button disabled onClick={action}>
        Disabled
      </Button>
    </>,
  );
  await user.tab();
  await user.keyboard('{Enter}');
  expect(action).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Disabled' }));
  expect(action).toHaveBeenCalledTimes(1);
});

test('loading preserves the accessible action name and prevents duplicate activation', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(
    <Button loading onClick={action}>
      Save changes
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Save changes' });
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(button.hasAttribute('disabled')).toBe(true);
  await user.click(button);
  expect(action).not.toHaveBeenCalled();
});

test('inputs connect labels, hints, caller descriptions and errors without ID collisions', async () => {
  const user = userEvent.setup();
  render(
    <>
      <p id="external-help">Example domain only.</p>
      <Input
        label="Email"
        hint="Use an email."
        error="Enter a valid address."
        aria-describedby="external-help"
      />
      <Input label="First name" />
    </>,
  );
  const email = screen.getByRole('textbox', { name: 'Email' });
  const firstName = screen.getByRole<HTMLInputElement>('textbox', { name: 'First name' });
  expect(email.id).not.toBe(firstName.id);
  expect(email.getAttribute('aria-invalid')).toBe('true');
  for (const id of email.getAttribute('aria-describedby')?.split(' ') ?? []) {
    expect(document.getElementById(id)?.textContent).toBeTruthy();
  }
  expect(email.getAttribute('aria-describedby')).toContain('external-help');
  await user.click(screen.getByText('First name', { selector: 'label' }));
  expect(document.activeElement).toBe(firstName);
  await user.type(firstName, 'Sample');
  expect(firstName.value).toBe('Sample');
});

test('avatar falls back locally on image failure and accepts a replacement source', () => {
  const { rerender } = render(<Avatar alt="Sample avatar" src="/first-image.png" />);
  const image = screen.getByRole('img', { name: 'Sample avatar' });
  fireEvent.error(image);
  expect(image.getAttribute('src')).toContain('avatar.svg');
  rerender(<Avatar alt="Sample avatar" src="/replacement.png" />);
  expect(image.getAttribute('src')).toBe('/replacement.png');
});

test('icon actions expose a name and skip disabled controls during keyboard traversal', async () => {
  const user = userEvent.setup();
  render(
    <>
      <IconButton label="Close" disabled>
        <span aria-hidden="true">×</span>
      </IconButton>
      <Button variant="text">Next</Button>
    </>,
  );
  expect(screen.getByRole('button', { name: 'Close' }).hasAttribute('disabled')).toBe(true);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
});

describe('controlled dialog lifecycle (native methods stubbed in jsdom)', () => {
  const originalShowModal = Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    'showModal',
  );
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');

  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    });
  });
  afterEach(() => {
    for (const [name, descriptor] of [
      ['showModal', originalShowModal],
      ['close', originalClose],
    ] as const) {
      if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
  });

  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open example</Button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Example dialog">
          <Input label="Example name" />
        </Dialog>
      </>
    );
  }

  test('close control dismisses the dialog and restores the opener', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const opener = screen.getByRole('button', { name: 'Open example' });
    await user.click(opener);
    expect(screen.getByRole('dialog', { name: 'Example dialog' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  test('native cancel requests controlled dismissal', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Open example' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
