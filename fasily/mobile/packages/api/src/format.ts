/** +9665XXXXXXXX → 05X XXX XXXX for display. */
export function displayPhone(p: string): string {
  const m = /^\+966(5\d)(\d{3})(\d{4})$/.exec(p);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p;
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  try {
    return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", ...(withTime ? { timeStyle: "short" } : {}), timeZone: "Asia/Riyadh" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
