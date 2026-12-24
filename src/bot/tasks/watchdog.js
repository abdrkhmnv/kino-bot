import { resumeStuck } from '../lib/admin/broadcast.js';
import { resumeImports } from '../lib/admin/importer.js';
import { flushStaleInboxes } from '../lib/admin/media.js';

// Har 5 daqiqada: uzilib qolgan broadcast davom ettiriladi, Tugatish bosilmay qolgan qismlar joylanadi
export default async function () {
  await resumeStuck();
  await flushStaleInboxes();
  await resumeImports();
}
