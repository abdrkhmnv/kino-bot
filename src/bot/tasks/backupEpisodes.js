import { backupEpisodes } from '../lib/admin/media.js';

// Yangi qismlarni zaxira kanalga 10 tadan koʻchiradi
export default async function (input) {
  await backupEpisodes(input);
}
