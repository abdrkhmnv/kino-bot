import { kv } from 'sdk';
import { resumeStuck } from '../lib/admin/broadcast.js';
import { OWNER_ID } from '../lib/config.js';
import { resumeBrand } from '../lib/admin/brand.js';
import { runNewLook } from '../lib/admin/newLook.js';
import { resumeAi } from '../lib/admin/ai.js';
import { fillImdb } from '../lib/admin/imdb.js';
import { tickAutopost } from '../lib/admin/autopost.js';
import { resumeReady } from '../lib/admin/ready.js';
import { resumePosters } from '../lib/admin/poster.js';
import { resumeAlt } from '../lib/admin/altNames.js';
import { resumeImports } from '../lib/admin/importer.js';
import { flushStaleInboxes } from '../lib/admin/media.js';
import { fillReal } from '../lib/admin/edit.js';
import { resumeCopy } from '../lib/admin/copy.js';
import { checkLimit, weekly } from '../lib/admin/pulse.js';
import { answerRequests } from '../lib/notify.js';

// Har 5 daqiqada. Har bir ish alohida: bittasi xato bersa, qolganlari bajarilaveradi
const JOBS = {
  broadcast: resumeStuck, qismlar: flushStaleInboxes, yuklash: resumeImports, brend: resumeBrand, rasmlar: runNewLook, ai: () => resumeAi(OWNER_ID), nomlar: resumeAlt,
  imdb: fillImdb, avtopost: tickAutopost, tayyor: resumeReady, posterlar: resumePosters, koʻchirish: resumeCopy, qismlarsoni: fillReal,
  soʻrovlar: async () => { if (await kv.add('reqs:check', 1, { ttl: 1500 })) await answerRequests(); }, limit: checkLimit, haftalik: weekly,
};
export default async function () {
  for (const [name, job] of Object.entries(JOBS)) {
    try { await job(); } catch (e) { console.error('watchdog', name, e?.description || e?.stack || String(e)); }
  }
}
