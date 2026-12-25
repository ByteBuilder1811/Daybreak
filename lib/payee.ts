/** "amazon@apl" -> "Amazon", "chai point" -> "Chai Point", "apollo.pharmacy@ybl" -> "Apollo Pharmacy". Phone-number UPI IDs and normal names are left alone. */
export function payee(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s) return null;
  const id = /^([a-z0-9][a-z0-9._-]*)@[a-z0-9.]+$/i.exec(s)?.[1];
  if (!id && !s.includes("@") && s === s.toLowerCase()) return s.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
  if (!id || !/[a-z]{3}/i.test(id)) return s;
  const words = id.split(/[._-]+/).filter((w) => /[a-z]/i.test(w));
  return words.length ? words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ") : s;
}
