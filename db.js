const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const db = new DatabaseSync(path.join(__dirname, 'minitask.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    device_id TEXT,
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
`);

// Seed default tasks if empty (chia tỷ lệ 4/6: người dùng nhận 40%, nền tảng Hariyenes giữ 60%)
const taskCount = db.prepare('SELECT COUNT(*) as count FROM tasks').get().count;
if (taskCount === 0) {
  const insertTask = db.prepare(
    'INSERT INTO tasks (provider, title, description, reward, source_revenue, target_url, daily_limit, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const seedTasks = [
    ['LayMa', 'Vượt link LayMa.net', 'Nguồn trả thưởng cao hàng đầu VN · Duyệt tự động', 320, 800, 'https://layma.net', 15, 'shortlink'],
    ['LinkTop', 'Vượt link LinkTop.vn', 'Ổn định 24/7, tốc độ tải nhanh', 300, 750, 'https://linktop.vn', 15, 'shortlink'],
    ['OnTop', 'Vượt link OnTop.vn', 'Nguồn Traffic User uy tín tại Việt Nam', 280, 700, 'https://ontop.vn', 20, 'shortlink'],
    ['TrafficVN', 'Vượt link TrafficVN', 'Thưởng cao, dễ vượt trên mọi thiết bị', 260, 650, 'https://trafficvn.net', 15, 'shortlink'],
    ['AzLink', 'Vượt link AzLink', 'Nhiệm vụ ngắn gọn, cộng tiền tức thì', 240, 600, 'https://azlink.pro', 20, 'shortlink'],
  ];
  for (const t of seedTasks) {
    insertTask.run(...t);
  }
}

module.exports = db;
