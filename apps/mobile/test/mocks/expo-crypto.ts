let counter = 0;

export function randomUUID(): string {
  counter += 1;
  return `01950000-0000-7000-8000-${String(counter).padStart(12, '0')}`;
}
