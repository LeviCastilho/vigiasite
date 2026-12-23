type Level = "info" | "warn" | "error";

function write(level: Level, message: string, data?: Record<string, unknown>): void {
  const extra = data ? ` ${JSON.stringify(data)}` : "";
  console[level](`${new Date().toISOString()} ${level.toUpperCase()} ${message}${extra}`);
}

export const logger = {
  info: (message: string, data?: Record<string, unknown>) => write("info", message, data),
  warn: (message: string, data?: Record<string, unknown>) => write("warn", message, data),
  error: (message: string, data?: Record<string, unknown>) => write("error", message, data),
};

export type Logger = typeof logger;
