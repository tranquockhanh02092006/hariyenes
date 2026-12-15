const path = require('path');

const isPostgres = Boolean(process.env.DATABASE_URL);
let pool = null;
let sqliteDb = null;

function toPgSql(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

async function queryAll(sql, params = []) {
  if (isPostgres) {
    const res = await pool.query(toPgSql(sql), params);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...params);
}

async function queryGet(sql, params = []) {
  if (isPostgres) {
    const res = await pool.query(toPgSql(sql), params);
    return res.rows[0] || undefined;
  }
  return sqliteDb.prepare(sql).get(...params);
}

async function queryRun(sql, params = []) {
  if (isPostgres) {
    let pgSql = toPgSql(sql);
    const isInsert =
      /^\s*INSERT\s+/i.test(pgSql) &&
      !/RETURNING\s+/i.test(pgSql) &&
      !/INTO\s+(task_tokens|monthly_payouts)\b/i.test(pgSql);
    if (isInsert) pgSql += ' RETURNING id';
    const res = await pool.query(pgSql, params);
    return {
      lastInsertRowid: res.rows[0]?.id,
      changes: res.rowCount,
    };
  }
  return sqliteDb.prepare(sql).run(...params);
}

async function initDb() {
  if (isPostgres) {
    const { Pool } = require('pg');
    const useSsl = process.env.DATABASE_URL.includes('render.com') || process.env.DATABASE_URL.includes('sslmode=require');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        device_id TEXT,
        ip_address TEXT,
        balance INTEGER DEFAULT 0,
        total_earned INTEGER DEFAULT 0,
        telegram_linked INTEGER DEFAULT 0,
        referral_code TEXT UNIQUE,
        referred_by INTEGER,
        last_checkin TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        provider TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        reward INTEGER NOT NULL,
        source_revenue INTEGER NOT NULL DEFAULT 0,
        target_url TEXT NOT NULL,
        daily_limit INTEGER DEFAULT 10,
        category TEXT DEFAULT 'shortlink'
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        platform_fee INTEGER DEFAULT 0,
        description TEXT,
        status TEXT DEFAULT 'completed',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS withdrawals (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        amount INTEGER NOT NULL,
        method TEXT NOT NULL,
        account_info TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS monthly_payouts (
        month TEXT PRIMARY KEY,
        paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS task_tokens (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        task_id INTEGER NOT NULL REFERENCES tasks(id),
        used INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ip_address TEXT;`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_locked INTEGER DEFAULT 0;`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_rewarded INTEGER DEFAULT 0;`);
    await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS is_active INTEGER DEFAULT 1;`);
  } else {
    const { DatabaseSync } = require('node:sqlite');
    sqliteDb = new DatabaseSync(path.join(__dirname, 'minitask.db'));

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        device_id TEXT,
        ip_address TEXT,
        balance INTEGER DEFAULT 0,
        total_earned INTEGER DEFAULT 0,
        telegram_linked INTEGER DEFAULT 0,
        referral_code TEXT UNIQUE,
        referred_by INTEGER,
        last_checkin TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        reward INTEGER NOT NULL,
        source_revenue INTEGER NOT NULL DEFAULT 0,
        target_url TEXT NOT NULL,
        daily_limit INTEGER DEFAULT 10,
        category TEXT DEFAULT 'shortlink'
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        platform_fee INTEGER DEFAULT 0,
        description TEXT,
        status TEXT DEFAULT 'completed',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS withdrawals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        method TEXT NOT NULL,
        account_info TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS monthly_payouts (
        month TEXT PRIMARY KEY,
        paid_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS task_tokens (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        task_id INTEGER NOT NULL,
        used INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );
    `);
  }

  const row = await queryGet('SELECT COUNT(*) as count FROM tasks');
  if (Number(row.count) === 0) {
    const seedTasks = [
      ['LayMa', 'Vượt link LayMa.net', 'Nguồn trả thưởng cao hàng đầu VN · Duyệt tự động', 320, 800, 'https://layma.net', 15, 'shortlink'],
      ['LinkTop', 'Vượt link LinkTop.vn', 'Ổn định 24/7, tốc độ tải nhanh', 300, 750, 'https://linktop.vn', 15, 'shortlink'],
      ['OnTop', 'Vượt link OnTop.vn', 'Nguồn Traffic User uy tín tại Việt Nam', 280, 700, 'https://ontop.vn', 20, 'shortlink'],
      ['TrafficVN', 'Vượt link TrafficVN', 'Thưởng cao, dễ vượt trên mọi thiết bị', 260, 650, 'https://trafficvn.net', 15, 'shortlink'],
      ['AzLink', 'Vượt link AzLink', 'Nhiệm vụ ngắn gọn, cộng tiền tức thì', 240, 600, 'https://azlink.pro', 20, 'shortlink'],
    ];
    for (const t of seedTasks) {
      await queryRun(
        'INSERT INTO tasks (provider, title, description, reward, source_revenue, target_url, daily_limit, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        t
      );
    }
  }
}

module.exports = {
  isPostgres,
  initDb,
  all: queryAll,
  get: queryGet,
  run: queryRun,
};
