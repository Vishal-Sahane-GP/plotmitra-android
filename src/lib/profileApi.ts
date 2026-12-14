import { api } from './api';

/**
 * Optional profile details on the server (backend: /api/v1/users/profile, table user_profiles).
 *   GET → { email, profession, company }   (all null when the user never saved any)
 *   PUT ← { email, profession, company }   (empty = null; all empty removes the row)
 * Separate from /auth/me: the users table's email is not changed by this.
 */
export type ServerProfile = { email: string | null; profession: string | null; company: string | null };

export const getProfile = () => api<ServerProfile>('/users/profile', { timeoutMs: 10000 });

export const putProfile = (d: { email: string; profession: string; company: string }) =>
  api<ServerProfile>('/users/profile', {
    method: 'PUT',
    body: { email: d.email || null, profession: d.profession || null, company: d.company || null },
    timeoutMs: 10000,
  });
