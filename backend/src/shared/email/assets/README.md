# UniCon email logo v1

unicon-logo-v1.png is a PNG export of the owner-provided design/assets/branding/icon.svg. The source remains unchanged. Exported with macOS Quick Look at 480px; no external artwork or runtime rendering dependency was introduced. It preserves the blue/gold brand mark and supports email clients without SVG rendering.

Publish this versioned file on your controlled HTTPS asset host and configure EMAIL_LOGO_URL. Asset hosting is not implemented by the API. Preserve the URL/content for any live delivery retry window; change the filename/version for future artwork. No tracking query strings or recipient-specific URLs. Templates provide Unicon alt text and remain understandable with images disabled. npm run email:preview copies this PNG beside HTML and uses a relative image path for offline synthetic preview; production messages use the configured HTTPS URL, never a full-message image.
