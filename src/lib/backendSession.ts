// Holds the backend admin session token in memory only (never persisted in browser storage).

let token = '';
const listeners = new Set<() => void>();

export function getBackendToken(): string {
  return token;
}

export function setBackendToken(next: string): void {
  token = typeof next === 'string' ? next : '';
  listeners.forEach((listener) => listener());
}

export function subscribeBackendToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
