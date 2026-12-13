/** Read a flag that requires a value. Returns undefined only when the flag is absent. */
export function readFlagValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;

  const value = argv[index + 1];
  if (value === undefined || value.trim() === "" || value.startsWith("--")) {
    throw new Error(name + " requires a value.");
  }
  return value;
}
