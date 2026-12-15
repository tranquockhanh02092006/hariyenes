const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 3000;
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://hariyenes.vn';
const JWT_SECRET = process.env.JWT_SECRET || 'hariyenes-dev-secret-key-2026';

app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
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

// Chống spam theo IP (in-memory rate limit)
const registerRateLimit = new Map();
const loginRateLimit = new Map();
const withdrawRateLimit = new Map();

function checkRateLimit(map, ip, maxAttempts, windowMs) {
  const now = Date.now();
  const attempts = (map.get(ip) || []).filter((t) => now - t < windowMs);
  if (attempts.length >= maxAttempts) return false;
  attempts.push(now);
  map.set(ip, attempts);
  return true;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (fwd ? fwd.split(',')[0] : req.socket?.remoteAddress || '').trim();
}

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(registerRateLimit, clientIp, 3, 10 * 60 * 1000)) {
      return res.status(429).json({ error: 'Thao tác quá nhanh, vui lòng thử lại sau 10 phút!' });
    }

    const { username, email, password, referral_code, device_id } = req.body || {};
    if (!username || !email || !password || !/^[a-zA-Z0-9_.-]{3,24}$/.test(username.trim()) || password.length < 4) {
      return res.status(400).json({ error: 'Tên đăng nhập chỉ gồm chữ, số, _ . - (3-24 ký tự), Gmail và mật khẩu (>=4 ký tự)' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.endsWith('@gmail.com')) {
      return res.status(400).json({ error: 'Vui lòng sử dụng địa chỉ @gmail.com hợp lệ' });
    }

    if (device_id) {
      const deviceUsed = await db.get('SELECT id FROM users WHERE device_id = ?', [device_id]);
      if (deviceUsed) {
        return res.status(403).json({ error: 'Thiết bị này đã tạo tài khoản rồi. Mỗi thiết bị chỉ được tạo 1 tài khoản!' });
      }
    }

    if (clientIp) {
      const ipUsed = await db.get('SELECT id FROM users WHERE ip_address = ?', [clientIp]);
      if (ipUsed) {
        return res.status(403).json({ error: 'Mạng/IP này đã tạo tài khoản rồi. Mỗi người chỉ được tạo 1 tài khoản!' });
      }
    }

    const existing = await db.get('SELECT id FROM users WHERE username = ? OR email = ?', [username.trim(), cleanEmail]);
    if (existing) {
      return res.status(409).json({ error: 'Tên đăng nhập hoặc Gmail đã tồn tại' });
    }

    let referredBy = null;
    if (referral_code && referral_code.trim()) {
      const inviter = await db.get('SELECT id, ip_address, device_id FROM users WHERE referral_code = ?', [
        referral_code.trim().toUpperCase(),
      ]);
      if (!inviter) {
        return res.status(400).json({ error: 'Mã giới thiệu không tồn tại, vui lòng kiểm tra lại!' });
      }
      if ((clientIp && inviter.ip_address === clientIp) || (device_id && inviter.device_id === device_id)) {
        return res.status(403).json({ error: 'Không thể tự nhập mã giới thiệu trên cùng thiết bị hoặc mạng!' });
      }
      referredBy = inviter.id;
    }

    const hash = bcrypt.hashSync(password, 10);
    const myRefCode = `HY${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const info = await db.run(
      'INSERT INTO users (username, email, password_hash, device_id, ip_address, referral_code, referred_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [username.trim(), cleanEmail, hash, device_id || null, clientIp || null, myRefCode, referredBy]
    );

    const token = jwt.sign({ id: info.lastInsertRowid, username: username.trim() }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username: username.trim() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng ký' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(loginRateLimit, clientIp, 10, 5 * 60 * 1000)) {
      return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 5 phút!' });
    }
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin' });
    }
    const user = await db.get('SELECT * FROM users WHERE username = ?', [username.trim()]);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
    }
    if (user.is_locked) {
      return res.status(403).json({ error: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ CSKH!' });
    }
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username: user.username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng nhập' });
  }
});

// Get current user & dashboard stats
app.get('/api/me', authMiddleware, async (req, res) => {
  try {
    const user = await db.get(
      'SELECT id, username, balance, total_earned, referral_code, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!user) return res.status(404).json({ error: 'Không tìm thấy người dùng' });

    const txRow = await db.get('SELECT COUNT(*) as count FROM transactions WHERE user_id = ?', [user.id]);
    const todayFilter = db.isPostgres ? 'DATE(created_at) = CURRENT_DATE' : "date(created_at) = date('now')";
    const shortlinkRow = await db.get(
      `SELECT COUNT(*) as count FROM transactions WHERE user_id = ? AND type = 'shortlink' AND ${todayFilter}`,
      [user.id]
    );
    const refRow = await db.get('SELECT COUNT(*) as count FROM users WHERE referred_by = ?', [user.id]);

    res.json({
      user,
      stats: {
        txCount: Number(txRow.count),
        shortlinkToday: Number(shortlinkRow.count),
        referralCount: Number(refRow.count),
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi tải thông tin tài khoản' });
  }
});

// Leaderboard (day / week / month) - public for guests
app.get('/api/leaderboard', async (req, res) => {
  try {
    const period = ['week', 'month'].includes(req.query.period) ? req.query.period : 'day';
    let dateFilter;
    if (db.isPostgres) {
      dateFilter = 'DATE(t.created_at) = CURRENT_DATE';
      if (period === 'week') dateFilter = "t.created_at >= NOW() - INTERVAL '7 days'";
      if (period === 'month') dateFilter = "DATE_TRUNC('month', t.created_at) = DATE_TRUNC('month', CURRENT_DATE)";
    } else {
      dateFilter = "date(t.created_at) = date('now')";
      if (period === 'week') dateFilter = "t.created_at >= datetime('now', '-7 days')";
      if (period === 'month') dateFilter = "strftime('%Y-%m', t.created_at) = strftime('%Y-%m', 'now')";
    }

    const leaders = await db.all(
      `SELECT u.username, COALESCE(SUM(t.amount), 0) as earned, COUNT(t.id) as tasks_done
       FROM users u
       JOIN transactions t ON u.id = t.user_id
       WHERE t.amount > 0 AND ${dateFilter}
       GROUP BY u.id, u.username
       ORDER BY earned DESC
       LIMIT 10`
    );

    res.json({ period, leaders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi tải bảng xếp hạng' });
  }
});

// List tasks - public for guests (ẩn source_revenue nội bộ)
app.get('/api/tasks', async (req, res) => {
  const tasks = await db.all(
    'SELECT id, provider, title, description, reward, daily_limit, category FROM tasks WHERE COALESCE(is_active, 1) = 1 ORDER BY category, id'
  );
  res.json({ tasks });
});

// Start task: tạo token 1 lần & gọi API rút gọn link nếu có API Key
const SHORTLINK_APIS = {
  LayMa: { key: process.env.LAYMA_API || '', endpoint: 'https://api.layma.net/quicklink' },
  LinkTop: { key: process.env.LINKTOP_API || '', endpoint: 'https://linktop.vn/api' },
  OnTop: { key: process.env.ONTOP_API || '', endpoint: 'https://ontop.vn/api' },
  TrafficVN: { key: process.env.TRAFFICVN_API || '', endpoint: 'https://trafficvn.net/api' },
  AzLink: { key: process.env.AZLINK_API || '', endpoint: 'https://azlink.pro/api' },
};

app.post('/api/tasks/:id/start', authMiddleware, async (req, res) => {
  const task = await db.get('SELECT * FROM tasks WHERE id = ? AND COALESCE(is_active, 1) = 1', [req.params.id]);
  if (!task) return res.status(404).json({ error: 'Nhiệm vụ không tồn tại hoặc đang tạm khóa' });

  const todayFilter = db.isPostgres ? 'DATE(created_at) = CURRENT_DATE' : "date(created_at) = date('now')";
  const doneToday = await db.get(
    `SELECT COUNT(*) as count FROM transactions WHERE user_id = ? AND type = 'shortlink' AND description LIKE ? AND ${todayFilter}`,
    [req.user.id, `%${task.provider}%`]
  );
  if (Number(doneToday.count) >= (task.daily_limit || 15)) {
    return res.status(429).json({ error: `Bạn đã đạt giới hạn ${task.daily_limit || 15} lượt hôm nay cho nguồn ${task.provider}!` });
  }

  const token = crypto.randomBytes(16).toString('hex');
  await db.run('INSERT INTO task_tokens (token, user_id, task_id) VALUES (?, ?, ?)', [token, req.user.id, task.id]);

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const callbackUrl = `${baseUrl}/verify?token=${token}`;
  let shortUrl = callbackUrl;

  const cfg = SHORTLINK_APIS[task.provider];
  if (cfg && cfg.key) {
    if (task.provider === 'LayMa') {
      // Dùng chuyển hướng trực tiếp qua trình duyệt người dùng để tránh Cloudflare chặn IP server Render
      shortUrl = `${cfg.endpoint}?tokenUser=${encodeURIComponent(cfg.key)}&url=${encodeURIComponent(callbackUrl)}`;
    } else {
      try {
        const apiUrl = `${cfg.endpoint}?api=${encodeURIComponent(cfg.key)}&url=${encodeURIComponent(callbackUrl)}`;
        const r = await fetch(apiUrl);
        const raw = await r.text();
        if (raw.trim().startsWith('http')) {
          shortUrl = raw.trim();
        } else {
          const d = JSON.parse(raw);
          if (d && (d.shortenedUrl || d.url || d.html || d.link)) {
            shortUrl = d.shortenedUrl || d.url || d.html || d.link;
          }
        }
      } catch (err) {
        console.error(`Shortlink API error (${task.provider}):`, err.message);
      }
    }
  }

  res.json({ shortUrl });
});

// Verify callback khi người dùng vượt link xong
app.get('/verify', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.redirect('/?verified=0');

  const record = await db.get('SELECT * FROM task_tokens WHERE token = ? AND used = 0', [token]);
  if (!record) return res.redirect('/?verified=0');

  const elapsedMs = Date.now() - new Date(record.created_at).getTime();
  if (elapsedMs < 5000) {
    return res.redirect('/?verified=0&reason=too_fast');
  }

  const task = await db.get('SELECT * FROM tasks WHERE id = ?', [record.task_id]);
  if (!task) return res.redirect('/?verified=0');

  await db.run('UPDATE task_tokens SET used = 1 WHERE token = ?', [token]);

  const sourceRevenue = task.source_revenue || task.reward * 2;
  const userReward = Math.floor(sourceRevenue * 0.6); // Khách hàng nhận 60%, chủ web giữ 40%
  const platformFee = sourceRevenue - userReward;

  await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?', [
    userReward,
    userReward,
    record.user_id,
  ]);
  await db.run('INSERT INTO transactions (user_id, type, amount, platform_fee, description) VALUES (?, ?, ?, ?, ?)', [
    record.user_id,
    task.category,
    userReward,
    platformFee,
    `Hoàn thành ${task.title} (${task.provider})`,
  ]);

  // Chỉ cộng thưởng giới thiệu +1.000đ cho CẢ người mời & người được mời khi vượt >= 3 link thật
  const invitedUser = await db.get('SELECT username, referred_by, COALESCE(ref_rewarded, 0) as ref_rewarded FROM users WHERE id = ?', [
    record.user_id,
  ]);
  if (invitedUser && invitedUser.referred_by && !invitedUser.ref_rewarded) {
    const doneRow = await db.get("SELECT COUNT(*) as count FROM transactions WHERE user_id = ? AND type = 'shortlink'", [
      record.user_id,
    ]);
    if (Number(doneRow.count) >= 3) {
      const refBonus = 1000;
      await db.run('UPDATE users SET ref_rewarded = 1 WHERE id = ?', [record.user_id]);
      // Cộng cho người mời
      await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?', [
        refBonus,
        refBonus,
        invitedUser.referred_by,
      ]);
      await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
        invitedUser.referred_by,
        'referral',
        refBonus,
        `Thưởng giới thiệu thành viên (${invitedUser.username} đã vượt 3 link)`,
      ]);
      // Cộng cho người được mời
      await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?', [
        refBonus,
        refBonus,
        record.user_id,
      ]);
      await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
        record.user_id,
        'referral',
        refBonus,
        'Thưởng tân thủ nhập mã giới thiệu (đã vượt 3 link)',
      ]);
    }
  }

  res.redirect(`/?verified=1&reward=${userReward}`);
});

// Complete task (chia tỷ lệ 5/5: user nhận 50%, nền tảng giữ 50%)
app.post('/api/tasks/:id/complete', authMiddleware, async (req, res) => {
  const task = await db.get('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
  if (!task) return res.status(404).json({ error: 'Nhiệm vụ không tồn tại' });

  const sourceRevenue = task.source_revenue || task.reward * 2;
  const userReward = Math.floor(sourceRevenue * 0.6); // Khách hàng nhận 60%, chủ web giữ 40%
  const platformFee = sourceRevenue - userReward;

  await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?', [
    userReward,
    userReward,
    req.user.id,
  ]);
  await db.run('INSERT INTO transactions (user_id, type, amount, platform_fee, description) VALUES (?, ?, ?, ?, ?)', [
    req.user.id,
    task.category,
    userReward,
    platformFee,
    `Hoàn thành ${task.title} (${task.provider})`,
  ]);

  const updated = await db.get('SELECT balance, total_earned FROM users WHERE id = ?', [req.user.id]);
  res.json({
    message: `Nhận thành công +${userReward}đ từ ${task.provider}!`,
    ...updated,
  });
});

// Daily check-in (+100đ/ngày)
app.post('/api/checkin', authMiddleware, async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const user = await db.get('SELECT last_checkin FROM users WHERE id = ?', [req.user.id]);
  if (user.last_checkin === today) {
    return res.status(400).json({ error: 'Hôm nay bạn đã điểm danh rồi!' });
  }
  const reward = 100;
  await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ?, last_checkin = ? WHERE id = ?', [
    reward,
    reward,
    today,
    req.user.id,
  ]);
  await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
    req.user.id,
    'checkin',
    reward,
    'Điểm danh hàng ngày',
  ]);
  res.json({ message: `Điểm danh thành công! +${reward}đ` });
});

// Donate from wallet balance
app.post('/api/donate', authMiddleware, async (req, res) => {
  const numAmount = Number((req.body || {}).amount);
  if (!numAmount || numAmount < 1000) {
    return res.status(400).json({ error: 'Số tiền ủng hộ tối thiểu là 1.000đ' });
  }
  const user = await db.get('SELECT username, balance FROM users WHERE id = ?', [req.user.id]);
  if (user.balance < numAmount) {
    return res.status(400).json({ error: 'Số dư ví không đủ' });
  }
  const deduct = await db.run('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?', [
    numAmount,
    req.user.id,
    numAmount,
  ]);
  if (!deduct.changes) {
    return res.status(400).json({ error: 'Số dư khả dụng không đủ' });
  }
  await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
    req.user.id,
    'donate',
    -numAmount,
    'Ủng hộ duy trì website Hariyenes',
  ]);
  res.json({ message: `Cảm ơn bạn đã ủng hộ ${numAmount.toLocaleString('vi-VN')}đ duy trì Hariyenes!` });
});

// Withdraw
app.post('/api/withdraw', authMiddleware, async (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkRateLimit(withdrawRateLimit, clientIp, 5, 5 * 60 * 1000)) {
    return res.status(429).json({ error: 'Gửi yêu cầu rút tiền quá nhanh, vui lòng đợi 5 phút!' });
  }
  const { amount, method, account_info, bank_name, account_name } = req.body || {};
  const numAmount = Number(amount);
  if (!numAmount || numAmount < 70000) {
    return res.status(400).json({ error: 'Số tiền rút tối thiểu là 70.000đ' });
  }
  const cleanAcc = (account_info || '').trim();
  if (!method || !cleanAcc) {
    return res.status(400).json({ error: 'Vui lòng nhập phương thức và thông tin nhận tiền' });
  }

  let formattedAccount = cleanAcc;
  if (method === 'Momo' || method === 'TheCao') {
    if (!/^0[35789]\d{8}$/.test(cleanAcc)) {
      return res.status(400).json({ error: 'Số điện thoại không hợp lệ (phải gồm 10 chữ số, bắt đầu bằng 03/05/07/08/09)' });
    }
  } else if (method === 'Bank') {
    if (!/^\d{6,20}$/.test(cleanAcc)) {
      return res.status(400).json({ error: 'Số tài khoản ngân hàng không hợp lệ (chỉ gồm 6–20 chữ số)' });
    }
    if (!bank_name || !account_name || account_name.trim().length < 2) {
      return res.status(400).json({ error: 'Vui lòng chọn Ngân hàng và nhập Tên chủ tài khoản' });
    }
    formattedAccount = `${bank_name} - ${cleanAcc} - ${account_name.trim().toUpperCase()}`;
  }

  const user = await db.get('SELECT username, balance FROM users WHERE id = ?', [req.user.id]);
  if (user.balance < numAmount) {
    return res.status(400).json({ error: 'Số dư khả dụng không đủ' });
  }

  const deduct = await db.run('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?', [
    numAmount,
    req.user.id,
    numAmount,
  ]);
  if (!deduct.changes) {
    return res.status(400).json({ error: 'Số dư khả dụng không đủ' });
  }
  await db.run('INSERT INTO withdrawals (user_id, amount, method, account_info) VALUES (?, ?, ?, ?)', [
    req.user.id,
    numAmount,
    method,
    formattedAccount,
  ]);
  await db.run('INSERT INTO transactions (user_id, type, amount, description, status) VALUES (?, ?, ?, ?, ?)', [
    req.user.id,
    'withdraw',
    -numAmount,
    `Rút tiền qua ${method} (${formattedAccount})`,
    'pending',
  ]);

  notifyTelegram(
    `🔔 YÊU CẦU RÚT TIỀN MỚI\n👤 Thành viên: ${user.username}\n💰 Số tiền: ${numAmount.toLocaleString('vi-VN')}đ\n💳 Phương thức: ${method}\n📌 Tài khoản: ${formattedAccount}`
  );

  res.json({ message: `Đã gửi yêu cầu rút ${numAmount.toLocaleString('vi-VN')}đ thành công!` });
});

// Transactions & Withdrawals
app.get('/api/transactions', authMiddleware, async (req, res) => {
  const transactions = await db.all('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50', [req.user.id]);
  res.json({ transactions });
});

// JSON 404 cho mọi /api/* không tồn tại
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API không tồn tại' });
});

const ADMIN_KEY = process.env.ADMIN_KEY || 'hariyenes2026';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

async function notifyTelegram(text) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text }),
    });
  } catch (err) {
    console.error('Telegram notify error:', err.message);
  }
}

function adminMiddleware(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (!key || key !== ADMIN_KEY) {
    return res.status(401).json({ error: 'Sai mật khẩu Admin' });
  }
  next();
}

// Admin: Overview & Withdrawals
app.get('/api/admin/overview', adminMiddleware, async (req, res) => {
  try {
    const usersRow = await db.get('SELECT COUNT(*) as count FROM users');
    const revRow = await db.get('SELECT COALESCE(SUM(platform_fee), 0) as total FROM transactions');
    const withdrawals = await db.all(
      `SELECT w.*, u.username, u.email
       FROM withdrawals w
       JOIN users u ON w.user_id = u.id
       ORDER BY CASE WHEN w.status = 'pending' THEN 0 ELSE 1 END, w.id DESC
       LIMIT 100`
    );
    res.json({
      totalUsers: Number(usersRow.count),
      platformRevenue: Number(revRow.total),
      withdrawals,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Lỗi tải dữ liệu Admin' });
  }
});

// Admin: Approve withdrawal
app.post('/api/admin/withdrawals/:id/approve', adminMiddleware, async (req, res) => {
  const w = await db.get('SELECT * FROM withdrawals WHERE id = ?', [req.params.id]);
  if (!w || w.status !== 'pending') {
    return res.status(400).json({ error: 'Yêu cầu không hợp lệ hoặc đã xử lý' });
  }
  await db.run("UPDATE withdrawals SET status = 'completed' WHERE id = ?", [w.id]);
  res.json({ message: 'Đã duyệt yêu cầu rút tiền!' });
});

// Admin: Reject withdrawal & refund
app.post('/api/admin/withdrawals/:id/reject', adminMiddleware, async (req, res) => {
  const w = await db.get('SELECT * FROM withdrawals WHERE id = ?', [req.params.id]);
  if (!w || w.status !== 'pending') {
    return res.status(400).json({ error: 'Yêu cầu không hợp lệ hoặc đã xử lý' });
  }
  await db.run("UPDATE withdrawals SET status = 'rejected' WHERE id = ?", [w.id]);
  await db.run('UPDATE users SET balance = balance + ? WHERE id = ?', [w.amount, w.user_id]);
  await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
    w.user_id,
    'refund',
    w.amount,
    `Hoàn tiền yêu cầu rút #${w.id} bị từ chối`,
  ]);
  res.json({ message: 'Đã từ chối và hoàn tiền về ví người dùng!' });
});

// Admin: Users management
app.get('/api/admin/users', adminMiddleware, async (req, res) => {
  const users = await db.all(
    'SELECT id, username, email, balance, total_earned, COALESCE(is_locked, 0) as is_locked, created_at FROM users ORDER BY id DESC LIMIT 100'
  );
  res.json({ users });
});

app.post('/api/admin/users/:id/toggle-lock', adminMiddleware, async (req, res) => {
  const u = await db.get('SELECT id, COALESCE(is_locked, 0) as is_locked FROM users WHERE id = ?', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'Không tìm thấy user' });
  const next = u.is_locked ? 0 : 1;
  await db.run('UPDATE users SET is_locked = ? WHERE id = ?', [next, u.id]);
  res.json({ message: next ? 'Đã khóa tài khoản!' : 'Đã mở khóa tài khoản!' });
});

app.post('/api/admin/users/:id/credit', adminMiddleware, async (req, res) => {
  const amount = Number((req.body || {}).amount);
  if (!amount) return res.status(400).json({ error: 'Số tiền không hợp lệ' });
  await db.run('UPDATE users SET balance = balance + ? WHERE id = ?', [amount, req.params.id]);
  await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
    req.params.id,
    'admin_adjust',
    amount,
    `Admin điều chỉnh số dư (${amount > 0 ? '+' : ''}${amount}đ)`,
  ]);
  res.json({ message: 'Đã cập nhật số dư!' });
});

// Admin: Tasks management
app.get('/api/admin/tasks', adminMiddleware, async (req, res) => {
  const tasks = await db.all('SELECT * FROM tasks ORDER BY id');
  res.json({ tasks });
});

app.post('/api/admin/tasks/:id/toggle', adminMiddleware, async (req, res) => {
  const t = await db.get('SELECT id, COALESCE(is_active, 1) as is_active FROM tasks WHERE id = ?', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Không tìm thấy nhiệm vụ' });
  const next = t.is_active ? 0 : 1;
  await db.run('UPDATE tasks SET is_active = ? WHERE id = ?', [next, t.id]);
  res.json({ message: next ? 'Đã bật nhiệm vụ!' : 'Đã tắt nhiệm vụ!' });
});

// Tự động phát thưởng Top 1-3 tháng trước vào ngày mùng 1 hàng tháng
async function processMonthlyTopRewards() {
  try {
    const now = new Date();
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const alreadyPaid = await db.get('SELECT month FROM monthly_payouts WHERE month = ?', [prevMonth]);
    if (alreadyPaid) return;

    const monthFilter = db.isPostgres
      ? `TO_CHAR(t.created_at, 'YYYY-MM') = ?`
      : `strftime('%Y-%m', t.created_at) = ?`;

    const topUsers = await db.all(
      `SELECT u.id, u.username, COALESCE(SUM(t.amount), 0) as earned
       FROM users u
       JOIN transactions t ON u.id = t.user_id
       WHERE t.amount > 0 AND t.type != 'top_reward' AND ${monthFilter}
       GROUP BY u.id, u.username
       ORDER BY earned DESC
       LIMIT 3`,
      [prevMonth]
    );

    const prizes = [30000, 20000, 10000];
    for (let i = 0; i < topUsers.length; i++) {
      const reward = prizes[i];
      await db.run('UPDATE users SET balance = balance + ?, total_earned = total_earned + ? WHERE id = ?', [
        reward,
        reward,
        topUsers[i].id,
      ]);
      await db.run('INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)', [
        topUsers[i].id,
        'top_reward',
        reward,
        `Thưởng Đua Top #${i + 1} tháng ${prevMonth}`,
      ]);
    }

    await db.run('INSERT INTO monthly_payouts (month) VALUES (?)', [prevMonth]);
    if (topUsers.length > 0) {
      console.log(`Đã phát thưởng Top tháng ${prevMonth} cho ${topUsers.length} thành viên.`);
    }
  } catch (err) {
    console.error('Monthly top reward error:', err);
  }
}

db.initDb()
  .then(async () => {
    await processMonthlyTopRewards();
    setInterval(processMonthlyTopRewards, 60 * 60 * 1000);
    app.listen(PORT, () => {
      console.log(`Hariyenes server running at ${PUBLIC_URL} (local port ${PORT}, db: ${db.isPostgres ? 'PostgreSQL' : 'SQLite'})`);
    });
  })
  .catch((err) => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });
