/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reports fixed configuration requirements without retaining raw parser input or causes.
 */

export class EnvironmentError extends Error {
  constructor(requirement: string) {
    super(`Invalid environment configuration: ${requirement}`);
    this.name = 'EnvironmentError';
  }
}
