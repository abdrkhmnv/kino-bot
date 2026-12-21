import { table, integer, text, index, uniqueIndex, primaryKey } from 'sdk/db';

// Bu fayl oʻzgargach `npx tgcloud migrate` kerak (GitHub Actions buni oʻzi qiladi).
// Barcha vaqtlar: unix soniya. Media kodi alohida saqlanmaydi: kod = id + 100.

export const users = table('users', {
  tgId: integer('tg_id').primaryKey(),
  firstName: text('first_name'),
  username: text('username'),
  createdAt: integer('created_at').notNull(),
  lastActiveAt: integer('last_active_at').notNull(),
  botBlocked: integer('bot_blocked').notNull().default(0),
  blockedAt: integer('blocked_at'),
}, (t) => ({
  createdIdx: index('idx_users_created').on(t.createdAt),
  activeIdx: index('idx_users_active').on(t.lastActiveAt),
}));

// Kino, serial va multfilmlar. multi = 1 boʻlsa, fayllar episodes jadvalida.
export const titles = table('titles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  type: text('type').notNull(), // kino | serial | mult
  multi: integer('multi').notNull().default(0),
  name: text('name').notNull(),
  search: text('search').notNull(), // qidiruv uchun soddalashtirilgan nom
  info: text('info'), // "2024, drama"
  kind: text('kind'), // video | document
  fileId: text('file_id'),
  storageMsgId: integer('storage_msg_id'),
  views: integer('views').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  typeIdx: index('idx_titles_type').on(t.type),
}));

export const episodes = table('episodes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  titleId: integer('title_id').notNull(),
  season: integer('season').notNull().default(1),
  number: integer('number').notNull(),
  kind: text('kind').notNull(),
  fileId: text('file_id').notNull(),
  storageMsgId: integer('storage_msg_id'),
  srcMsgId: integer('src_msg_id').notNull().default(0), // admin chatidagi xabar tartibi
  auto: integer('auto').notNull().default(0), // 1 = raqamni bot qoʻygan
  batch: text('batch'),
}, (t) => ({
  uniq: uniqueIndex('uq_episode').on(t.titleId, t.season, t.number),
}));

export const favorites = table('favorites', {
  userId: integer('user_id').notNull(),
  titleId: integer('title_id').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({ pk: primaryKey({ columns: [t.userId, t.titleId] }) }));

// Har bir yuborilgan media (statistika va hafta topi uchun)
export const views = table('views', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  titleId: integer('title_id').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({ timeIdx: index('idx_views_time').on(t.createdAt) }));

// Foydalanuvchilar soʻragan, lekin topilmagan nomlar
export const requests = table('requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  text: text('text').notNull(),
  norm: text('norm').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({ uniq: uniqueIndex('uq_request').on(t.norm, t.userId) }));

// Majburiy obuna kanallari
export const channels = table('channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull().unique(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  active: integer('active').notNull().default(1),
  createdAt: integer('created_at').notNull(),
});

// Bot orqali kanalga kelganlar: avval aʼzo emas edi, keyin qoʻshildi (joined_at)
export const channelJoins = table('channel_joins', {
  chatId: integer('chat_id').notNull(),
  userId: integer('user_id').notNull(),
  seenAt: integer('seen_at').notNull(),
  joinedAt: integer('joined_at'),
}, (t) => ({ pk: primaryKey({ columns: [t.chatId, t.userId] }) }));

export const admins = table('admins', {
  tgId: integer('tg_id').primaryKey(),
  name: text('name'),
  createdAt: integer('created_at').notNull(),
});

export const emojis = table('emojis', {
  slot: text('slot').primaryKey(),
  customId: text('custom_id').notNull(),
});

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// Koʻp bosqichli amallar holati (kino qoʻshish, broadcast va hokazo)
export const sessions = table('sessions', {
  userId: integer('user_id').primaryKey(),
  step: text('step').notNull(),
  data: text('data').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const broadcasts = table('broadcasts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  adminId: integer('admin_id').notNull(),
  messageId: integer('message_id').notNull(),
  progressMsgId: integer('progress_msg_id'),
  status: text('status').notNull().default('running'), // running | done | stopped
  seq: integer('seq').notNull().default(0),
  lastTgId: integer('last_tg_id').notNull().default(0),
  retry: text('retry').notNull().default('[]'),
  total: integer('total').notNull().default(0),
  sent: integer('sent').notNull().default(0),
  blocked: integer('blocked').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});
