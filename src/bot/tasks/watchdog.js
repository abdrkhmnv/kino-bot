import { resumeStuck } from '../lib/admin/broadcast.js';

// Har 5 daqiqada: uzilib qolgan broadcast davom ettiriladi
export default async function () {
  await resumeStuck();
}
