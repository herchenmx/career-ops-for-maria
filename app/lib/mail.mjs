// Job emails, forwarded by the owner to their own mailbox (by hand, or by
// personal/gmail-forward.gs) and read from there over IMAP.
import path from 'node:path';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { matchJob } from './mail-match.mjs';
import { readJson, writeJson } from './state.mjs';
import { readTracker } from './tracker.mjs';

const ORIGINAL = 'original.eml';

/** New messages in the inbox and the spam folder, and where to start next time. */
export async function readMailbox({ user, password }, seen = {}) {
  const client = new ImapFlow({ host: 'imap.gmx.net', port: 993, secure: true, auth: { user, pass: password }, logger: false, socketTimeout: 60_000 });
  client.on('error', () => {}); // the failed call below reports it
  const messages = [];
  const folders = { ...seen };
  await client.connect();
  try {
    const junk = (await client.list()).find((f) => f.specialUse === '\\Junk')?.path;
    for (const folder of ['INBOX', ...(junk ? [junk] : [])]) {
      const lock = await client.getMailboxLock(folder);
      try {
        const validity = String(client.mailbox.uidValidity);
        const last = folders[folder]?.validity === validity ? folders[folder].uid : 0;
        let uid = last;
        if (client.mailbox.exists) {
          for await (const m of client.fetch(`${last + 1}:*`, { uid: true, source: true }, { uid: true })) {
            if (m.uid <= last) continue; // "n:*" always includes the newest message
            messages.push(m.source);
            uid = Math.max(uid, m.uid);
          }
        }
        folders[folder] = { validity, uid };
      } finally { lock.release(); }
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return { messages, folders };
}

// The sender named in the quoted header of a forward ("From:" or German "Von:").
const quotedSender = (text) => text.match(/^[>\s]*\*?(?:From|Von):\*?\s*(.+)$/m)?.[1].replace(/\*/g, '').trim() || '';

/**
 * The job email inside a message: the attached original if there is one, else the
 * forwarded text itself. Null for anything not sent by one of the owner's own
 * addresses (`senders`, lower case).
 */
export async function jobEmail(source, senders) {
  const outer = await simpleParser(source);
  if (!senders.includes(outer.from?.value?.[0]?.address?.toLowerCase())) return null;
  const attached = outer.attachments.find((a) => a.filename === ORIGINAL || a.contentType === 'message/rfc822');
  const mail = attached ? await simpleParser(attached.content) : outer;
  const text = String(mail.text || '');
  const subject = mail.subject || '';
  return {
    id: mail.messageId || `${mail.date?.toISOString()} ${mail.subject}`,
    from: attached ? mail.from?.text || '' : quotedSender(text),
    subject: attached ? subject : subject.replace(/^(?:\s*(?:fwd?|wg):)+\s*/i, ''),
    date: (mail.date || new Date()).toISOString(),
    text: text.slice(0, 20_000),
  };
}

export function createMail(root, { user, password, senders = [], read = readMailbox } = {}) {
  const allowed = senders.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  const ready = Boolean(user && password && allowed.length);
  const file = path.join(root, 'data', 'app-emails.json');
  const load = () => readJson(file, { folders: {}, emails: [] }, (v) => Array.isArray(v?.emails));
  let problem = '';
  let running = null;

  // An email with no job is matched again, so that a job added later is found.
  // Not one the owner set to "Which job?" by hand.
  function rematched() {
    const state = load();
    const open = state.emails.filter((e) => !e.job && !e.hidden && !e.chosen);
    if (!open.length) return state;
    const rows = readTracker(root).rows;
    let found = 0;
    for (const email of open) {
      email.job = matchJob(email, rows);
      if (email.job) found += 1;
    }
    if (found) writeJson(file, state);
    return state;
  }

  async function fetchNew() {
    const { messages, folders } = await read({ user, password }, load().folders);
    const found = [];
    for (const source of messages) {
      const mail = await jobEmail(source, allowed);
      if (mail) found.push(mail);
    }
    const state = load(); // read again: a person may have changed something meanwhile
    const known = new Set(state.emails.map((e) => e.id));
    const rows = readTracker(root).rows;
    let added = 0;
    for (const mail of found) {
      if (known.has(mail.id)) continue;
      known.add(mail.id);
      state.emails.push({ ...mail, job: matchJob(mail, rows) });
      added += 1;
    }
    if (added || JSON.stringify(folders) !== JSON.stringify(state.folders)) writeJson(file, { ...state, folders });
    return added;
  }

  return {
    ready,
    /** Look for new mail. Never throws: what went wrong is shown on the Emails screen. */
    check() {
      if (!ready) return Promise.resolve(0);
      running ||= fetchNew()
        .then((added) => { problem = ''; if (added) console.log(`app: mail: ${added} new`); return added; })
        .catch((e) => {
          problem = e.authenticationFailed ? 'The mailbox refused the address or password.' : 'The mailbox could not be reached.';
          console.error(`app: mail check failed: ${e.responseText || e.message}`);
          return 0;
        })
        .finally(() => { running = null; });
      return running;
    },
    list: () => ({ emails: rematched().emails.filter((e) => !e.hidden).sort((a, b) => b.date.localeCompare(a.date)), problem }),
    /** Set which job an email belongs to (null: none), or hide it for good. */
    change(id, { job, hidden }) {
      const state = load();
      const email = state.emails.find((e) => e.id === id);
      if (!email) return false;
      if (hidden) Object.assign(email, { hidden: true, text: '', job: null });
      else Object.assign(email, { job, chosen: true });
      writeJson(file, state);
      return true;
    },
  };
}
