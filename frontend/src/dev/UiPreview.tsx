/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shows isolated component states using synthetic content and no feature adapters.
 */

import { useState } from 'react';
import { ArrowRight, Check, Mail, X } from 'lucide-react';
import logo from '../assets/branding/logo.svg';
import brandIcon from '../assets/branding/icon.svg';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Avatar } from '../components/ui/Avatar';
import { Dialog } from '../components/ui/Dialog';
import { IconButton } from '../components/ui/IconButton';
import './UiPreview.css';

const colors = [
  ['Primary', '#15418A', 'var(--color-primary)'],
  ['Inactive button', 'Primary / 45%', 'var(--color-button-inactive)'],
  ['Border', '#C4CFE2', 'var(--color-border)'],
  ['Background', '#FFFFFF', 'var(--color-background)'],
  ['Text', '#1E1E1E', 'var(--color-text)'],
  ['Secondary text', 'Text / 50%', 'var(--color-text-secondary)'],
  ['Error', '#AE3535', 'var(--color-error)'],
];

export function UiPreview() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [email, setEmail] = useState('');
  const [actionCount, setActionCount] = useState(0);

  return (
    <div className="unicon-preview container">
      <header className="unicon-preview__header d-flex align-items-center justify-content-between gap-3">
        <img src={logo} width="128" height="41" alt="Unicon" />
        <span className="unicon-preview__eyebrow">FE-02 · UI Preview · Development only</span>
      </header>
      <main className="unicon-stack">
        <section className="unicon-preview__intro row align-items-center gy-4">
          <div className="col-md-9 unicon-stack">
            <p className="unicon-preview__eyebrow">Design system / 01</p>
            <h1>Built for what happens next.</h1>
            <p>
              Shared foundations for Unicon. Owner-approved colors, local Inter Variable and
              purposeful components.
            </p>
            <p className="unicon-preview__note">
              Typography and unconfirmed dimensions are provisional. This gallery is not a product
              screen.
            </p>
          </div>
          <div className="col-md-3 d-flex justify-content-md-end">
            <img src={brandIcon} width="112" height="109" alt="" />
          </div>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="palette-title">
          <div className="unicon-preview__section-heading">
            <span>01</span>
            <h2 id="palette-title">Brand palette</h2>
          </div>
          <div className="unicon-preview__palette">
            {colors.map(([name, value, color]) => (
              <div key={name} className="unicon-preview__swatch">
                <div className="unicon-preview__color" style={{ background: color }} />
                <strong>{name}</strong>
                <span>{value}</span>
              </div>
            ))}
          </div>
          <p className="unicon-preview__note">
            Secondary text is 3.25:1 on white; border is 1.57:1. Neither is used as small enabled
            helper text. Primary text and errors remain readable.
          </p>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="type-title">
          <div className="unicon-preview__section-heading">
            <span>02</span>
            <h2 id="type-title">Inter, throughout</h2>
          </div>
          <div className="row gy-4">
            <div className="col-md-6 unicon-stack">
              <h1>Be part of what happens next</h1>
              <p>Body / 16px · 24px line height</p>
              <p className="unicon-preview__note">Heading / 32px · 1.2 line height · provisional</p>
            </div>
            <div className="col-md-6 unicon-preview__weights">
              {[400, 500, 600, 700].map((weight) => (
                <p key={weight} style={{ fontWeight: weight }}>
                  Inter Variable <span>{weight}</span>
                </p>
              ))}
            </div>
          </div>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="buttons-title">
          <div className="unicon-preview__section-heading">
            <span>03</span>
            <h2 id="buttons-title">Actions & feedback</h2>
          </div>
          <div className="row gy-4">
            <div className="col-lg-4 unicon-stack">
              <h3>Primary · 60px / 24px radius</h3>
              <Button onClick={() => setActionCount((count) => count + 1)}>Continue</Button>
              <p role="status">Preview actions: {actionCount}</p>
            </div>
            <div className="col-lg-4 unicon-stack">
              <h3>Disabled</h3>
              <Button disabled>Continue</Button>
              <Button variant="text" disabled>
                Unavailable action
              </Button>
            </div>
            <div className="col-lg-4 unicon-stack">
              <h3>Loading</h3>
              <Button loading>Continue</Button>
              <p className="unicon-preview__note">
                Pending actions are disabled; label width is retained.
              </p>
            </div>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-3">
            <Button variant="text" onClick={() => setDialogOpen(true)}>
              Open dialog <ArrowRight className="unicon-icon" aria-hidden="true" />
            </Button>
            <IconButton label="Preview close icon">
              <X className="unicon-icon" aria-hidden="true" />
            </IconButton>
            <IconButton label="Unavailable close action" disabled>
              <X className="unicon-icon" aria-hidden="true" />
            </IconButton>
            <Mail className="unicon-icon" aria-label="Email" role="img" />
            <Check className="unicon-icon" aria-label="Complete" role="img" />
          </div>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="fields-title">
          <div className="unicon-preview__section-heading">
            <span>04</span>
            <h2 id="fields-title">Fields with a clear purpose</h2>
          </div>
          <div className="row gy-4">
            <div className="col-md-6 unicon-stack">
              <Input
                label="Student email"
                type="email"
                placeholder="student@example.test"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                hint="Underline treatment from the Welcome reference."
              />
              <Input
                label="Invalid email example"
                type="email"
                defaultValue="student"
                error="Enter a valid email address."
              />
            </div>
            <div className="col-md-6 unicon-stack">
              <Input
                label="Display name"
                variant="outlined"
                placeholder="Your first name"
                hint="Outlined treatment for dialog and profile forms."
              />
              <Input
                label="Disabled field"
                variant="outlined"
                defaultValue="Unavailable"
                disabled
              />
            </div>
          </div>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="avatar-title">
          <div className="unicon-preview__section-heading">
            <span>05</span>
            <h2 id="avatar-title">Anonymous by default</h2>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-4">
            <Avatar alt="Small anonymous avatar" size="small" />
            <Avatar alt="Medium anonymous avatar" />
            <Avatar alt="Large anonymous avatar" size="large" />
            <span>32 / 48 / 80px · provisional</span>
          </div>
          <p className="unicon-preview__note">
            Original local SVG. No photographs or personal data from design mockups.
          </p>
        </section>
        <section className="unicon-preview__section unicon-stack" aria-labelledby="dialog-title">
          <div className="unicon-preview__section-heading">
            <span>06</span>
            <h2 id="dialog-title">A focused conversation</h2>
          </div>
          <div>
            <Button onClick={() => setDialogOpen(true)}>Preview dialog</Button>
          </div>
          <p role="status">
            {saved
              ? 'Preview changes confirmed.'
              : 'Try Tab, Shift+Tab and Escape. Closing returns focus to the opener.'}
          </p>
        </section>
      </main>
      <footer className="unicon-preview__footer">
        Unicon · Component review · No authentication or API connection
      </footer>
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="A little more about you"
      >
        <div className="unicon-stack">
          <p>This is an isolated dialog example. No account is created and no data is sent.</p>
          <Input label="Preview first name" autoComplete="off" placeholder="Your first name" />
          <Button
            onClick={() => {
              setSaved(true);
              setDialogOpen(false);
            }}
          >
            Confirm preview
          </Button>
          <Button variant="text" onClick={() => setDialogOpen(false)}>
            Cancel
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
