/**
 * Reserved handles: protects the founders' artist identities (ISM, NO FM,
 * Bezalel Collective) and platform/staff names from impersonation, including
 * look-alike spellings such as "1SM", "N0_FM" or "bezal3l".
 */
const LOOKALIKE: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i',
};

export function normalizeHandle(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[0134 57@$!]/g, c => LOOKALIKE[c] ?? '')
    .replace(/[^a-z]/g, '');
}

const EXACT = ['ism', 'mhc', 'nofm', 'admin', 'root', 'staff', 'system', 'mod', 'owner', 'ceo'];
const CONTAINS = ['nofm', 'bezalel', 'sovereign', 'mhcstreaming', 'mhcofficial', 'ismofficial', 'officialism'];
const STARTS = ['admin', 'support', 'official', 'moderator', 'staff', 'helpdesk'];

export function isReservedHandle(raw: string): boolean {
  const n = normalizeHandle(raw);
  if (!n) return false;
  return EXACT.includes(n) || CONTAINS.some(t => n.includes(t)) || STARTS.some(t => n.startsWith(t));
}

/**
 * Emails allowed to register reserved handles (the founders), set via
 * RESERVED_HANDLE_ALLOWED_EMAILS=a@x.com,b@y.com.
 */
export function canUseReservedHandle(email: string): boolean {
  const allowed = (process.env.RESERVED_HANDLE_ALLOWED_EMAILS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}
