export const DEFAULT_TITLE_TEMPLATE = '[{date}] Untitled - {random}';

export interface TemplateVariable {
  token: '{date}' | '{time}' | '{random}';
  label: string;
  example: string;
}

export const TEMPLATE_VARIABLES: TemplateVariable[] = [
  { token: '{date}', label: 'Current date (YYYY-MM-DD)', example: '2026-12-20' },
  { token: '{time}', label: 'Current time (HH:mm)', example: '18:30' },
  { token: '{random}', label: 'Random alphanumeric (5 chars)', example: 'k7m2x' },
];

const ALPHANUMERIC = 'abcdefghijklmnopqrstuvwxyz0123456789';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateYYYYMMDD(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

export function formatTimeHHmm(date: Date = new Date()): string {
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  return `${hours}:${minutes}`;
}

export function generateRandomToken(length = 5): string {
  const result: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      result.push(ALPHANUMERIC[bytes[i] % ALPHANUMERIC.length]);
    }
    return result.join('');
  }

  for (let i = 0; i < length; i++) {
    result.push(ALPHANUMERIC[Math.floor(Math.random() * ALPHANUMERIC.length)]);
  }
  return result.join('');
}

export function renderTitleTemplate(
  template: string,
  options?: { now?: Date; random?: string },
): string {
  const now = options?.now ?? new Date();
  const dateStr = formatDateYYYYMMDD(now);
  const timeStr = formatTimeHHmm(now);
  const randomStr = options?.random ?? generateRandomToken(5);

  return template
    .replaceAll('{date}', dateStr)
    .replaceAll('{time}', timeStr)
    .replaceAll('{random}', randomStr);
}

export function generateSlug(title: string, now: Date = new Date()): string {
  const normalized = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);

  if (normalized.length >= 2) {
    return normalized;
  }

  const compactDate = formatDateYYYYMMDD(now).replace(/-/g, '');
  return `post-${compactDate}-${generateRandomToken(5)}`;
}

export function formatUpdatedAt(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;

  return formatDateYYYYMMDD(date);
}
