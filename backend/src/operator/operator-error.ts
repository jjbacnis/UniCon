/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines safe CLI outcomes independently of HTTP errors; never retains raw causes or input.
 */
export class OperatorError extends Error {
  constructor(readonly code: 'OPERATOR_INVALID_INPUT' | 'OPERATOR_TARGET_DENIED') {
    super(code === 'OPERATOR_INVALID_INPUT' ? 'Invalid operator input' : 'Operator target denied');
    this.name = 'OperatorError';
  }
}
