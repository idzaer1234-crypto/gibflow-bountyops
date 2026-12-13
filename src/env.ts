import { existsSync, readFileSync } from "node:fs";

function parseValue(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  return value;
}

/**
 * Load KEY=value pairs from a local .env file into an environment object.
 * Existing variables are never overridden. A missing file is not an error.
 */
export function loadEnvFile(path = ".env", env: NodeJS.ProcessEnv = process.env): void {
  if (!existsSync(path)) return;

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;

    const [, name, rawValue] = match;
    if (env[name] !== undefined) continue;
    env[name] = parseValue(rawValue);
  }
}
