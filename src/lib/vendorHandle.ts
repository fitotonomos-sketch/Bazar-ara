export function normalizeVendorUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function isValidVendorUsername(raw: string): boolean {
  return /^[a-z0-9_-]{3,32}$/.test(raw);
}
