// Web push to the devices that asked for it. The signing keys are worked out from
// the app password, so no further secret has to be set or stored.
import { createECDH, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

export function createPush(root, password, send = webpush.sendNotification.bind(webpush)) {
  const ecdh = createECDH('prime256v1');
  const secret = scryptSync(password, 'jobs-push-v1', 32, { N: 2 ** 15, maxmem: 64 * 1024 * 1024 });
  ecdh.setPrivateKey(secret);
  const publicKey = ecdh.getPublicKey('base64url');
  const vapidDetails = { subject: process.env.RENDER_EXTERNAL_URL || 'https://example.com', publicKey, privateKey: secret.toString('base64url') };
  const file = path.join(root, 'data', 'app-push.json');
  const list = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);
  const save = (devices) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(devices, null, 1)}\n`);
  };
  return {
    publicKey,
    subscribe(device) {
      const { endpoint, keys } = device || {};
      if (!/^https:\/\//.test(endpoint || '') || !keys?.p256dh || !keys?.auth) return false;
      save([...list().filter((d) => d.endpoint !== endpoint), { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }].slice(-10));
      return true;
    },
    async notify(message) {
      const gone = [];
      await Promise.all(list().map((device) => send(device, JSON.stringify(message), { vapidDetails, TTL: 86_400 })
        .catch((e) => {
          if (e.statusCode === 404 || e.statusCode === 410) gone.push(device.endpoint);
          else console.error(`app: notification failed: ${e.message}`);
        })));
      if (gone.length) save(list().filter((d) => !gone.includes(d.endpoint)));
    },
  };
}
