// Google Apps Script: forwards each email you label to the job tracker's mailbox,
// with the original attached. Paste it at https://script.google.com, fill in the
// two values, then run `setup` once and approve what Google asks for.
const LABEL = 'Jobs';                 // your Gmail label, exactly as written
const MAILBOX = 'someone@gmx.net';    // the GMX address. Keep it out of GitHub.

function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('forwardJobMails').timeBased().everyMinutes(10).create();
  forwardJobMails();
}

function forwardJobMails() {
  const label = GmailApp.getUserLabelByName(LABEL);
  if (!label) throw new Error('There is no Gmail label called ' + LABEL);
  const store = PropertiesService.getScriptProperties();
  const sent = JSON.parse(store.getProperty('sent') || '[]');
  const me = Session.getEffectiveUser().getEmail();
  label.getThreads(0, 50).forEach((thread) => {
    thread.getMessages().forEach((message) => {
      const id = message.getId();
      // Not again, and not your own replies in the same conversation.
      if (sent.indexOf(id) !== -1 || message.isDraft() || message.getFrom().indexOf(me) !== -1) return;
      const original = Utilities.newBlob(message.getRawContent(), 'application/octet-stream', 'original.eml');
      GmailApp.sendEmail(MAILBOX, 'Job mail: ' + message.getSubject(), message.getPlainBody(), { attachments: [original] });
      sent.push(id);
      store.setProperty('sent', JSON.stringify(sent.slice(-400)));
    });
  });
}
