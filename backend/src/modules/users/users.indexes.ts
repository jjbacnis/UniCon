/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Describes approved mailbox uniqueness without importing or switching the current User model.
 */
export const userEmailIndex = { name: 'email_1', key: { email: 1 }, unique: true } as const;
