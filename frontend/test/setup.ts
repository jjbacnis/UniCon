/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Cleans the component DOM between tests without global test APIs.
 */

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);
