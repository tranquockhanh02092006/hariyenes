const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://hariyenes.vn';
const JWT_SECRET = process.env.JWT_SECRET || 'hariyenes-dev-secret-key-2026';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Vui lòng đăng nhập' });
  }
  try {
    const token = authHeader.slice(7);
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Phiên đăng nhập hết hạn' });
  }
}

// Register
app.post('/api/auth/register', (req, res) => {
  const { username, email, password, referral_code, device_id } = req.body || {};
  if (!username || !email || !password || username.length < 3 || password.length < 4) {
    return res.status(400).json({ error: 'Tên đăng nhập (>=3 ký tự), Gmail và mật khẩu (>=4 ký tự) là bắt buộc' });
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail.endsWith('@gmail.com')) {
    return res.status(400).json({ error: 'Vui lòng sử dụng địa chỉ @gmail.com hợp lệ' });
  }

  if (device_id) {
    const deviceUsed = db.prepare('SELECT id FROM users WHERE device_id = ?').get(device_id);
    if (deviceUsed) {
      return res.status(403).json({ error: 'Thiết bị này đã tạo tài khoản rồi. Mỗi thiết bị chỉ được tạo 1 tài khoản!' });
    }
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username.trim(), cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'Tên đăng nhập hoặc Gmail đã tồn tại' });
  }

  let referredBy = null;
  if (referral_code && referral_code.trim()) {
    const inviter = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(referral_code.trim().toUpperCase());
    if (inviter) referredBy = inviter.id;
  }

  const hash = bcrypt.hashSync(password, 10);
  const myRefCode = `HY${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  const info = db
    .prepare('INSERT INTO users (username, email, password_hash, device_id, referral_code, referred_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(username.trim(), cleanEmail, hash, device_id || null, myRefCode, referredBy);

  if (referredBy) {
    const refBonus = 1000;
    db.prepare('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?').run(
      refBonus,
      refBonus,
      referredBy
    );
    db.prepare('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)').run(
      referredBy,
      'referral',
      refBonus,
      `Thưởng giới thiệu thành viên mới (${username.trim()})`
    );
  }

  const token = jwt.sign({ id: info.lastInsertRowid, username: username.trim() }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, username: username.trim() });
});

// Login
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, username: user.username });
});

// Get current user & dashboard stats
app.get('/api/me', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, username, balance, total_earned, referral_code, created_at FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'Không tìm thấy người dùng' });

  const txCount = db.prepare('SELECT COUNT(*) as count FROM transactions WHERE user_id = ?').get(user.id).count;
  const shortlinkToday = db.prepare(
    "SELECT COUNT(*) as count FROM transactions WHERE user_id = ? AND type = 'shortlink' AND date(created_at) = date('now')"
  ).get(user.id).count;
  const referralCount = db.prepare('SELECT COUNT(*) as count FROM users WHERE referred_by = ?').get(user.id).count;

  res.json({
    user,
    stats: {
      txCount,
      shortlinkToday,
      referralCount,
    },
  });
});

// Leaderboard (day / week / month)
app.get('/api/leaderboard', authMiddleware, (req, res) => {
  const period = ['week', 'month'].includes(req.query.period) ? req.query.period : 'day';
  let dateFilter = "date(t.created_at) = date('now')";
  if (period === 'week') dateFilter = "t.created_at >= datetime('now', '-7 days')";
  if (period === 'month') dateFilter = "strftime('%Y-%m', t.created_at) = strftime('%Y-%m', 'now')";

  const leaders = db
    .prepare(
      `SELECT u.username, COALESCE(SUM(t.amount), 0) as earned, COUNT(t.id) as tasks_done
       FROM users u
       JOIN transactions t ON u.id = t.user_id
       WHERE t.amount > 0 AND ${dateFilter}
       GROUP BY u.id
       ORDER BY earned DESC
       LIMIT 10`
    )
    .all();

  res.json({ period, leaders });
});

// List tasks
app.get('/api/tasks', authMiddleware, (req, res) => {
  const tasks = db.prepare('SELECT * FROM tasks ORDER BY category, id').all();
  res.json({ tasks });
});

// Complete task (chia tỷ lệ 5/5: user nhận 50%, nền tảng giữ 50%)
app.post('/api/tasks/:id/complete', authMiddleware, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Nhiệm vụ không tồn tại' });

  const sourceRevenue = task.source_revenue || task.reward * 2;
  const userReward = Math.floor(sourceRevenue * 0.5);
  const platformFee = sourceRevenue - userReward; // 50% cho chủ web

  db.prepare('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?').run(
    userReward,
    userReward,
    req.user.id
  );
  db.prepare('INSERT INTO transactions (user_id, type, amount, platform_fee, description) VALUES (?, ?, ?, ?, ?)').run(
    req.user.id,
    task.category,
    userReward,
    platformFee,
    `Hoàn thành ${task.title} (${task.provider})`
  );

  const updated = db.prepare('SELECT balance, total_earned FROM users WHERE id = ?').get(req.user.id);
  res.json({
    message: `Nhận thành công +${userReward}đ từ ${task.provider}!`,
    ...updated,
  });
});

// Withdraw
app.post('/api/withdraw', authMiddleware, (req, res) => {
  const { amount, method, account_info } = req.body || {};
  const numAmount = Number(amount);
  if (!numAmount || numAmount < 70000) {
    return res.status(400).json({ error: 'Số tiền rút tối thiểu là 70.000đ' });
  }
  if (!method || !account_info) {
    return res.status(400).json({ error: 'Vui lòng nhập phương thức và thông tin nhận tiền' });
  }
  const user = db.prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
  if (user.balance < numAmount) {
    return res.status(400).json({ error: 'Số dư khả dụng không đủ' });
  }

  db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(numAmount, req.user.id);
  db.prepare('INSERT INTO withdrawals (user_id, amount, method, account_info) VALUES (?, ?, ?, ?)').run(
    req.user.id,
    numAmount,
    method,
    account_info
  );
  db.prepare('INSERT INTO transactions (user_id, type, amount, description, status) VALUES (?, ?, ?, ?, ?)').run(
    req.user.id,
    'withdraw',
    -numAmount,
    `Rút tiền qua ${method} (${account_info})`,
    'pending'
  );

  res.json({ message: `Đã gửi yêu cầu rút ${numAmount.toLocaleString('vi-VN')}đ thành công!` });
});

// Daily check-in (+100đ/ngày)
app.post('/api/checkin', authMiddleware, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const user = db.prepare('SELECT last_checkin FROM users WHERE id = ?').get(req.user.id);
  if (user.last_checkin === today) {
    return res.status(400).json({ error: 'Hôm nay bạn đã điểm danh rồi!' });
  }
  const reward = 100;
  db.prepare('UPDATE users SET balance = balance + ?, total_earned = total_earned + ?, last_checkin = ? WHERE id = ?').run(
    reward,
    reward,
    today,
    req.user.id
  );
  db.prepare('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)').run(
    req.user.id,
    'checkin',
    reward,
    'Điểm danh hàng ngày'
  );
  res.json({ message: `Điểm danh thành công! +${reward}đ` });
});

// Donate from wallet balance
app.post('/api/donate', authMiddleware, (req, res) => {
  const numAmount = Number((req.body || {}).amount);
  if (!numAmount || numAmount < 1000) {
    return res.status(400).json({ error: 'Số tiền ủng hộ tối thiểu là 1.000đ' });
  }
  const user = db.prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
  if (user.balance < numAmount) {
    return res.status(400).json({ error: 'Số dư ví không đủ' });
  }
  db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(numAmount, req.user.id);
  db.prepare('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)').run(
    req.user.id,
    'donate',
    -numAmount,
    'Ủng hộ duy trì website Hariyenes'
  );
  res.json({ message: `Cảm ơn bạn đã ủng hộ ${numAmount.toLocaleString('vi-VN')}đ duy trì Hariyenes!` });
});

// Transactions & Withdrawals
app.get('/api/transactions', authMiddleware, (req, res) => {
  const transactions = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id);
  res.json({ transactions });
});

app.listen(PORT, () => {
  console.log(`Hariyenes server running at ${PUBLIC_URL} (local port ${PORT})`);
});
