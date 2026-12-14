/** A setting of the environment, or a clear stop: the secrets come from the workflow only. */
export function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Réglage manquant : ${name}.`);
    process.exit(1);
  }
  return value;
}
