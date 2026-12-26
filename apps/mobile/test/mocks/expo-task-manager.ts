const tasks = new Map<string, unknown>();

export function defineTask(name: string, executor: unknown): void {
  tasks.set(name, executor);
}

export function isTaskDefined(name: string): boolean {
  return tasks.has(name);
}

export async function isTaskRegisteredAsync(name: string): Promise<boolean> {
  return tasks.has(name);
}

export async function isAvailableAsync(): Promise<boolean> {
  return true;
}

export function __getTaskExecutor(name: string): unknown {
  return tasks.get(name) ?? null;
}
