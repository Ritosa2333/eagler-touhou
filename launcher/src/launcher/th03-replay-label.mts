/** Auto-save paths are storage keys; user-edited and imported names stay intact. */
export function th03ReplayLabel(name: string, label: string, locale: string): string {
  const generated = /^native-(\d{13})-(?:[0-9a-f]{1,8}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.th03r$/i.exec(name);
  if (!generated) return name;
  const date = new Date(Number(generated[1]));
  return label + ' · ' + date.toLocaleString(locale, {year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});
}
