export function formatDistanceKm(meters: number | null): string {
  if (meters === null) return 'sin distancia';
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatEtaMinutes(seconds: number | null): string {
  if (seconds === null) return 'sin tiempo';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

export function formatDateLabel(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function shortAddress(address: string): string {
  const first = address.split(',')[0]?.trim() ?? address;
  return first.length > 52 ? `${first.slice(0, 49)}…` : first;
}
