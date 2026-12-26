import { resumeStuck } from '../lib/admin/broadcast.js';
import { OWNER_ID } from '../lib/config.js';
import { resumeBrand } from '../lib/admin/brand.js';
import { resumeAi } from '../lib/admin/ai.js';
import { fillImdb } from '../lib/admin/imdb.js';
import { tickAutopost } from '../lib/admin/autopost.js';
import { resumeReady } from '../lib/admin/ready.js';
import { resumeAlt } from '../lib/admin/altNames.js';
import { resumeImports } from '../lib/admin/importer.js';
import { flushStaleInboxes } from '../lib/admin/media.js';

// Har 5 daqiqada: uzilib qolgan broadcast davom ettiriladi, Tugatish bosilmay qolgan qismlar joylanadi
export default async function () {
  await resumeStuck();
  await flushStaleInboxes();
  await resumeImports();
  await resumeBrand();
  await resumeAi(OWNER_ID);
  await resumeAlt();
  await fillImdb();
  await tickAutopost();
  await resumeReady();
}
