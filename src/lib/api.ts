/**
 * Resolves API paths for both same-origin deployments and a separately hosted
 * static frontend. Set VITE_API_BASE_URL to the origin of the Node API service
 * when the frontend is deployed as a Render Static Site.
 */
const rawApiBase = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
  ?.VITE_API_BASE_URL || '';

export const API_BASE_URL = rawApiBase.trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}
