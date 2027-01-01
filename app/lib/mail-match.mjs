// Which job an email is about, found by plain text matching. No AI is involved.
const LEGAL = new Set(['gmbh', 'mbh', 'ag', 'se', 'kg', 'co', 'inc', 'ltd', 'llc', 'bv', 'sa', 'ug', 'plc', 'the']);

const words = (text) => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const companyName = (name) => words(name).split(' ').filter((w) => !LEGAL.has(w)).join(' ');
const roleName = (role) => words(String(role || '').replace(/\([^)]*\)/g, ' '));
const holds = (text, part) => part.length >= 3 && ` ${text} `.includes(` ${part} `);

/** The one job the email clearly belongs to, or null when a person should decide. */
export function matchJob({ from = '', subject = '', text = '' }, rows) {
  // The sender and subject say most; the body is only read if they name no company.
  const head = words(`${from} ${subject}`);
  const body = words(text.slice(0, 5000));
  const named = (where) => rows.filter((row) => {
    const company = companyName(row.Company);
    // "Emil Group" also matches an address at emilgroup.example.
    return holds(where, company) || (company.includes(' ') && holds(where, company.replaceAll(' ', '')));
  });
  let found = named(head);
  if (!found.length) found = named(body);
  if (found.length > 1) {
    const all = `${head} ${body}`;
    const byRole = found.filter((row) => holds(all, roleName(row.Role)));
    // "Product Manager" is also inside "Senior Product Manager": keep the longest.
    const longest = Math.max(0, ...byRole.map((row) => roleName(row.Role).length));
    found = byRole.filter((row) => roleName(row.Role).length === longest);
  }
  return found.length === 1 ? found[0]['#'] : null;
}
