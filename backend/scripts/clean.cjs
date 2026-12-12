/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Removes only this backend package's generated build output before compilation.
 */

const { rmSync } = require('node:fs');
const { resolve } = require('node:path');

// Anchor cleanup to the script location rather than the caller's working directory.
rmSync(resolve(__dirname, '..', 'dist'), { recursive: true, force: true });
