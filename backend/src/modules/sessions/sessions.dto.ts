/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serializes an explicit Session allowlist without credential or internal authorization state.
 */
export interface SessionDTO {
  id: string;
  name: string | null;
  browser: string;
  os: string;
  createdAt: string;
  lastActiveAt: string;
}
export interface SessionListDTO {
  limit: number;
  activeCount: number;
  currentSessionId: string;
  managementAllowedAt: string;
  canManageOtherSessions: boolean;
  sessions: SessionDTO[];
}
export function toSessionDTO(row: {
  _id: { toHexString(): string };
  name: string | null;
  browser: string;
  os: string;
  createdAt: Date;
  lastActiveAt: Date;
}): SessionDTO {
  return {
    id: row._id.toHexString(),
    name: row.name,
    browser: row.browser,
    os: row.os,
    createdAt: row.createdAt.toISOString(),
    lastActiveAt: row.lastActiveAt.toISOString(),
  };
}
