let token = localStorage.getItem('hariyenes_token_v2') || '';
let deviceId = localStorage.getItem('hariyenes_device_id');
if (!deviceId) {
  deviceId = (crypto.randomUUID ? crypto.randomUUID() : `dev_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  localStorage.setItem('hariyenes_device_id', deviceId);
}
let isRegisterMode = false;

const fmtVND = (n) => `${Number(n || 0).toLocaleString('vi-VN')} đ`;
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3000);
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Có lỗi xảy ra');
  return data;
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach((el) => el.classList.remove('active'));
  const target = document.getElementById(`tab-${tabName}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-pill, .menu-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tabName);
  });

  if (tabName === 'tasks') loadTasks();
  if (tabName === 'stats') loadTransactions();
  if (tabName === 'leaderboard') loadLeaderboard('day');
}

document.querySelectorAll('[data-tab]').forEach((el) => {
  el.addEventListener('click', () => switchTab(el.dataset.tab));
});

// Auth handling
function openAuthModal() {
  document.getElementById('authOverlay').classList.remove('hidden');
}

function updateAuthUI() {
  const overlay = document.getElementById('authOverlay');
  const loginBtn = document.getElementById('loginBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  overlay.classList.add('hidden');
  if (!token) {
    loginBtn.classList.remove('hidden');
    logoutBtn.classList.add('hidden');
    document.getElementById('topUsername').textContent = 'Khách';
    document.getElementById('welcomeUser').textContent = 'bạn';
  } else {
    loginBtn.classList.add('hidden');
    logoutBtn.classList.remove('hidden');
    loadDashboard();
  }
}

document.getElementById('loginBtn').addEventListener('click', openAuthModal);
document.getElementById('closeAuthBtn').addEventListener('click', () => {
  document.getElementById('authOverlay').classList.add('hidden');
});

document.getElementById('authSwitchLink').addEventListener('click', (e) => {
  e.preventDefault();
  isRegisterMode = !isRegisterMode;
  document.getElementById('authTitle').textContent = isRegisterMode ? 'Đăng ký tài khoản mới' : 'Đăng nhập tài khoản';
  document.getElementById('authSubmitBtn').textContent = isRegisterMode ? 'Đăng ký' : 'Đăng nhập';
  document.getElementById('authSwitchText').textContent = isRegisterMode ? 'Đã có tài khoản?' : 'Chưa có tài khoản?';
  document.getElementById('authSwitchLink').textContent = isRegisterMode ? 'Đăng nhập ngay' : 'Đăng ký ngay';
  document.getElementById('authEmailGroup').classList.toggle('hidden', !isRegisterMode);
  document.getElementById('authEmail').required = isRegisterMode;
  document.getElementById('authRefGroup').classList.toggle('hidden', !isRegisterMode);
  document.getElementById('authError').classList.add('hidden');
});

document.getElementById('togglePasswordBtn').addEventListener('click', () => {
  const pwInput = document.getElementById('authPassword');
  const btn = document.getElementById('togglePasswordBtn');
  if (pwInput.type === 'password') {
    pwInput.type = 'text';
    btn.textContent = '🙈';
  } else {
    pwInput.type = 'password';
    btn.textContent = '👁️';
  }
});

document.getElementById('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('authUsername').value;
  const email = document.getElementById('authEmail').value;
  const password = document.getElementById('authPassword').value;
  const referral_code = document.getElementById('authReferral').value;
  const errEl = document.getElementById('authError');
  errEl.classList.add('hidden');

  try {
    const endpoint = isRegisterMode ? '/api/auth/register' : '/api/auth/login';
    const body = isRegisterMode ? { username, email, password, referral_code, device_id: deviceId } : { username, password };
    const data = await api(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    token = data.token;
    localStorage.setItem('hariyenes_token_v2', token);
    // Leaderboard
async function loadLeaderboard(period = 'day') {
  const dayBtn = document.getElementById('lbDayBtn');
  const weekBtn = document.getElementById('lbWeekBtn');
  const monthBtn = document.getElementById('lbMonthBtn');
  dayBtn.className = period === 'day' ? 'btn-primary' : 'btn-outline';
  weekBtn.className = period === 'week' ? 'btn-primary' : 'btn-outline';
  monthBtn.className = period === 'month' ? 'btn-primary' : 'btn-outline';

  const { leaders } = await api(`/api/leaderboard?period=${period}`);
  const tbody = document.getElementById('leaderboardBody');
  if (!leaders.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b">Chưa có dữ liệu xếp hạng</td></tr>';
    return;
  }
  const monthPrizes = ['+30.000đ', '+20.000đ', '+10.000đ'];
  tbody.innerHTML = leaders
    .map(
      (u, idx) => `
    <tr>
      <td><strong>#${idx + 1}</strong> ${period === 'month' && monthPrizes[idx] ? `<span style="font-size:11px;background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:6px;margin-left:4px;">Thưởng ${monthPrizes[idx]}</span>` : ''}</td>
      <td>${esc(u.username)}</td>
      <td>${u.tasks_done}</td>
      <td style="font-weight:700; color:#d97706;">${fmtVND(u.earned)}</td>
    </tr>
  `
    )
    .join('');
}

document.getElementById('lbDayBtn').addEventListener('click', () => loadLeaderboard('day'));
document.getElementById('lbWeekBtn').addEventListener('click', () => loadLeaderboard('week'));
document.getElementById('lbMonthBtn').addEventListener('click', () => loadLeaderboard('month'));

// Copy Referral Code
document.getElementById('copyRefBtn').addEventListener('click', () => {
  const input = document.getElementById('myReferralCode');
  navigator.clipboard?.writeText(input.value);
  showToast(`Đã sao chép mã: ${input.value}`);
});

// Daily Check-in
async function doCheckin() {
  if (!token) {
    showToast('Vui lòng đăng nhập để điểm danh!');
    return openAuthModal();
  }
  try {
    const res = await api('/api/checkin', { method: 'POST' });
    showToast(res.message);
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
}
document.getElementById('bannerCheckinBtn').addEventListener('click', doCheckin);
document.getElementById('quickCheckinBtn').addEventListener('click', doCheckin);

// Falling Gold Sparkles / Snowfall Ambient Effect
(function initParticles() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('bgParticles');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const count = 45;
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 3 + 1.5,
    speedY: Math.random() * 1.1 + 0.4,
    speedX: (Math.random() - 0.5) * 0.6,
    alpha: Math.random() * 0.5 + 0.25,
    isGold: Math.random() > 0.35,
  }));

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.isGold
        ? `rgba(245, 158, 11, ${p.alpha})`
        : `rgba(255, 255, 255, ${p.alpha + 0.2})`;
      ctx.fill();

      p.y += p.speedY;
      p.x += p.speedX;

      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

// Kiểm tra kết quả vượt link từ /verify
(function checkVerifyResult() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('verified') === '1') {
    const reward = params.get('reward') || 0;
    showToast(`🎉 Vượt link thành công! +${fmtVND(reward)}`);
    window.history.replaceState({}, document.title, '/');
  } else if (params.get('verified') === '0') {
    const msg =
      params.get('reason') === 'too_fast'
        ? '⏳ Bạn vượt link quá nhanh (dưới 5 giây), vui lòng làm lại!'
        : '❌ Mã xác nhận không hợp lệ hoặc đã được sử dụng!';
    showToast(msg);
    window.history.replaceState({}, document.title, '/');
  }
})();

updateAuthUI();
    showToast(`Chào mừng ${data.username}!`);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  token = '';
  localStorage.removeItem('hariyenes_token_v2');
  // Leaderboard
async function loadLeaderboard(period = 'day') {
  const dayBtn = document.getElementById('lbDayBtn');
  const weekBtn = document.getElementById('lbWeekBtn');
  const monthBtn = document.getElementById('lbMonthBtn');
  dayBtn.className = period === 'day' ? 'btn-primary' : 'btn-outline';
  weekBtn.className = period === 'week' ? 'btn-primary' : 'btn-outline';
  monthBtn.className = period === 'month' ? 'btn-primary' : 'btn-outline';

  const { leaders } = await api(`/api/leaderboard?period=${period}`);
  const tbody = document.getElementById('leaderboardBody');
  if (!leaders.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b">Chưa có dữ liệu xếp hạng</td></tr>';
    return;
  }
  const monthPrizes = ['+30.000đ', '+20.000đ', '+10.000đ'];
  tbody.innerHTML = leaders
    .map(
      (u, idx) => `
    <tr>
      <td><strong>#${idx + 1}</strong> ${period === 'month' && monthPrizes[idx] ? `<span style="font-size:11px;background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:6px;margin-left:4px;">Thưởng ${monthPrizes[idx]}</span>` : ''}</td>
      <td>${esc(u.username)}</td>
      <td>${u.tasks_done}</td>
      <td style="font-weight:700; color:#d97706;">${fmtVND(u.earned)}</td>
    </tr>
  `
    )
    .join('');
}

document.getElementById('lbDayBtn').addEventListener('click', () => loadLeaderboard('day'));
document.getElementById('lbWeekBtn').addEventListener('click', () => loadLeaderboard('week'));
document.getElementById('lbMonthBtn').addEventListener('click', () => loadLeaderboard('month'));

// Copy Referral Code
document.getElementById('copyRefBtn').addEventListener('click', () => {
  const input = document.getElementById('myReferralCode');
  navigator.clipboard?.writeText(input.value);
  showToast(`Đã sao chép mã: ${input.value}`);
});

// Daily Check-in
async function doCheckin() {
  if (!token) {
    showToast('Vui lòng đăng nhập để điểm danh!');
    return openAuthModal();
  }
  try {
    const res = await api('/api/checkin', { method: 'POST' });
    showToast(res.message);
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
}
document.getElementById('bannerCheckinBtn').addEventListener('click', doCheckin);
document.getElementById('quickCheckinBtn').addEventListener('click', doCheckin);

// Falling Gold Sparkles / Snowfall Ambient Effect
(function initParticles() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('bgParticles');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const count = 45;
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 3 + 1.5,
    speedY: Math.random() * 1.1 + 0.4,
    speedX: (Math.random() - 0.5) * 0.6,
    alpha: Math.random() * 0.5 + 0.25,
    isGold: Math.random() > 0.35,
  }));

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.isGold
        ? `rgba(245, 158, 11, ${p.alpha})`
        : `rgba(255, 255, 255, ${p.alpha + 0.2})`;
      ctx.fill();

      p.y += p.speedY;
      p.x += p.speedX;

      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

// Kiểm tra kết quả vượt link từ /verify
(function checkVerifyResult() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('verified') === '1') {
    const reward = params.get('reward') || 0;
    showToast(`🎉 Vượt link thành công! +${fmtVND(reward)}`);
    window.history.replaceState({}, document.title, '/');
  } else if (params.get('verified') === '0') {
    const msg =
      params.get('reason') === 'too_fast'
        ? '⏳ Bạn vượt link quá nhanh (dưới 5 giây), vui lòng làm lại!'
        : '❌ Mã xác nhận không hợp lệ hoặc đã được sử dụng!';
    showToast(msg);
    window.history.replaceState({}, document.title, '/');
  }
})();

updateAuthUI();
});

// Dashboard data
async function loadDashboard() {
  try {
    const { user, stats } = await api('/api/me');
    document.getElementById('topUsername').textContent = user.username;
    document.getElementById('sideUsername').textContent = user.username;
    document.getElementById('welcomeUser').textContent = user.username;

    const balStr = fmtVND(user.balance);
    const totalStr = fmtVND(user.total_earned);
    document.getElementById('topBalance').textContent = balStr;
    document.getElementById('sideBalance').textContent = balStr;
    document.getElementById('heroBalance').textContent = balStr;
    document.getElementById('cardBalance').textContent = balStr;

    document.getElementById('heroTotalEarned').textContent = totalStr;
    document.getElementById('cardTotalEarned').textContent = totalStr;
    document.getElementById('heroTxCount').textContent = stats.txCount;
    document.getElementById('cardTxCount').textContent = stats.txCount;

    document.getElementById('statShortlink').textContent = stats.shortlinkToday;
    document.getElementById('myReferralCode').value = user.referral_code || '';
    document.getElementById('referralCount').textContent = stats.referralCount || 0;
  } catch {
    token = '';
    localStorage.removeItem('hariyenes_token_v2');
    // Leaderboard
async function loadLeaderboard(period = 'day') {
  const dayBtn = document.getElementById('lbDayBtn');
  const weekBtn = document.getElementById('lbWeekBtn');
  const monthBtn = document.getElementById('lbMonthBtn');
  dayBtn.className = period === 'day' ? 'btn-primary' : 'btn-outline';
  weekBtn.className = period === 'week' ? 'btn-primary' : 'btn-outline';
  monthBtn.className = period === 'month' ? 'btn-primary' : 'btn-outline';

  const { leaders } = await api(`/api/leaderboard?period=${period}`);
  const tbody = document.getElementById('leaderboardBody');
  if (!leaders.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b">Chưa có dữ liệu xếp hạng</td></tr>';
    return;
  }
  const monthPrizes = ['+30.000đ', '+20.000đ', '+10.000đ'];
  tbody.innerHTML = leaders
    .map(
      (u, idx) => `
    <tr>
      <td><strong>#${idx + 1}</strong> ${period === 'month' && monthPrizes[idx] ? `<span style="font-size:11px;background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:6px;margin-left:4px;">Thưởng ${monthPrizes[idx]}</span>` : ''}</td>
      <td>${esc(u.username)}</td>
      <td>${u.tasks_done}</td>
      <td style="font-weight:700; color:#d97706;">${fmtVND(u.earned)}</td>
    </tr>
  `
    )
    .join('');
}

document.getElementById('lbDayBtn').addEventListener('click', () => loadLeaderboard('day'));
document.getElementById('lbWeekBtn').addEventListener('click', () => loadLeaderboard('week'));
document.getElementById('lbMonthBtn').addEventListener('click', () => loadLeaderboard('month'));

// Copy Referral Code
document.getElementById('copyRefBtn').addEventListener('click', () => {
  const input = document.getElementById('myReferralCode');
  navigator.clipboard?.writeText(input.value);
  showToast(`Đã sao chép mã: ${input.value}`);
});

// Daily Check-in
async function doCheckin() {
  if (!token) {
    showToast('Vui lòng đăng nhập để điểm danh!');
    return openAuthModal();
  }
  try {
    const res = await api('/api/checkin', { method: 'POST' });
    showToast(res.message);
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
}
document.getElementById('bannerCheckinBtn').addEventListener('click', doCheckin);
document.getElementById('quickCheckinBtn').addEventListener('click', doCheckin);

// Falling Gold Sparkles / Snowfall Ambient Effect
(function initParticles() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('bgParticles');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const count = 45;
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 3 + 1.5,
    speedY: Math.random() * 1.1 + 0.4,
    speedX: (Math.random() - 0.5) * 0.6,
    alpha: Math.random() * 0.5 + 0.25,
    isGold: Math.random() > 0.35,
  }));

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.isGold
        ? `rgba(245, 158, 11, ${p.alpha})`
        : `rgba(255, 255, 255, ${p.alpha + 0.2})`;
      ctx.fill();

      p.y += p.speedY;
      p.x += p.speedX;

      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

// Kiểm tra kết quả vượt link từ /verify
(function checkVerifyResult() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('verified') === '1') {
    const reward = params.get('reward') || 0;
    showToast(`🎉 Vượt link thành công! +${fmtVND(reward)}`);
    window.history.replaceState({}, document.title, '/');
  } else if (params.get('verified') === '0') {
    const msg =
      params.get('reason') === 'too_fast'
        ? '⏳ Bạn vượt link quá nhanh (dưới 5 giây), vui lòng làm lại!'
        : '❌ Mã xác nhận không hợp lệ hoặc đã được sử dụng!';
    showToast(msg);
    window.history.replaceState({}, document.title, '/');
  }
})();

updateAuthUI();
  }
}

async function loadTasks() {
  const { tasks } = await api('/api/tasks');
  const shortlinkEl = document.getElementById('shortlinkList');
  shortlinkEl.innerHTML = '';

  tasks
    .filter((t) => t.category !== 'offerwall')
    .forEach((t) => {
      const card = document.createElement('div');
      card.className = 'task-card';
      card.innerHTML = `
      <div>
        <div class="task-provider">${esc(t.provider)}</div>
        <div class="task-title">${esc(t.title)}</div>
        <div class="subtitle" style="margin-bottom:0">${esc(t.description || '')}</div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="task-reward">+${fmtVND(t.reward)}</span>
        <button class="btn-primary" onclick="completeTask(${t.id})">Làm nhiệm vụ</button>
      </div>
    `;
      shortlinkEl.appendChild(card);
    });
}

window.completeTask = async (id) => {
  if (!token) {
    showToast('Vui lòng đăng nhập để làm nhiệm vụ!');
    return openAuthModal();
  }
  try {
    const res = await api(`/api/tasks/${id}/start`, { method: 'POST' });
    window.location.href = res.shortUrl;
  } catch (err) {
    showToast(err.message);
  }
};

// Withdraw
const withdrawMethodEl = document.getElementById('withdrawMethod');
withdrawMethodEl.addEventListener('change', () => {
  const isBank = withdrawMethodEl.value === 'Bank';
  const isMomo = withdrawMethodEl.value === 'Momo';
  document.getElementById('bankSelectGroup').classList.toggle('hidden', !isBank);
  document.getElementById('accountNameGroup').classList.toggle('hidden', !isBank);
  document.getElementById('withdrawAccountName').required = isBank;
  document.getElementById('accountInfoLabel').textContent = isBank
    ? 'Số tài khoản ngân hàng (chỉ nhập số)'
    : isMomo
      ? 'Số điện thoại MoMo (10 số)'
      : 'Số điện thoại nhận thẻ cào (10 số)';
  document.getElementById('withdrawAccount').placeholder = isBank ? 'Nhập STK ngân hàng (6-20 chữ số)' : 'Nhập số điện thoại 10 chữ số';
});

document.getElementById('withdrawForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const method = withdrawMethodEl.value;
    const account_info = document.getElementById('withdrawAccount').value;
    const bank_name = document.getElementById('withdrawBank').value;
    const account_name = document.getElementById('withdrawAccountName').value;
    const amount = document.getElementById('withdrawAmount').value;
    const res = await api('/api/withdraw', {
      method: 'POST',
      body: JSON.stringify({ method, account_info, bank_name, account_name, amount }),
    });
    showToast(res.message);
    document.getElementById('withdrawForm').reset();
    withdrawMethodEl.dispatchEvent(new Event('change'));
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
});

// Transactions
async function loadTransactions() {
  if (!token) {
    document.getElementById('txTableBody').innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:#64748b">Vui lòng đăng nhập để xem lịch sử giao dịch</td></tr>';
    return;
  }
  const { transactions } = await api('/api/transactions');
  const tbody = document.getElementById('txTableBody');
  if (!transactions.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b">Chưa có giao dịch nào</td></tr>';
    return;
  }
  tbody.innerHTML = transactions
    .map(
      (tx) => `
    <tr>
      <td>${esc(tx.created_at)}</td>
      <td>${esc(tx.type)}</td>
      <td>${esc(tx.description)}</td>
      <td style="font-weight:700; color:${tx.amount >= 0 ? '#d97706' : '#b91c1c'}">
        ${tx.amount >= 0 ? '+' : ''}${fmtVND(tx.amount)}
      </td>
      <td>${esc(tx.status)}</td>
    </tr>
  `
    )
    .join('');
}

// Leaderboard
async function loadLeaderboard(period = 'day') {
  const dayBtn = document.getElementById('lbDayBtn');
  const weekBtn = document.getElementById('lbWeekBtn');
  const monthBtn = document.getElementById('lbMonthBtn');
  dayBtn.className = period === 'day' ? 'btn-primary' : 'btn-outline';
  weekBtn.className = period === 'week' ? 'btn-primary' : 'btn-outline';
  monthBtn.className = period === 'month' ? 'btn-primary' : 'btn-outline';

  const { leaders } = await api(`/api/leaderboard?period=${period}`);
  const tbody = document.getElementById('leaderboardBody');
  if (!leaders.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b">Chưa có dữ liệu xếp hạng</td></tr>';
    return;
  }
  const monthPrizes = ['+30.000đ', '+20.000đ', '+10.000đ'];
  tbody.innerHTML = leaders
    .map(
      (u, idx) => `
    <tr>
      <td><strong>#${idx + 1}</strong> ${period === 'month' && monthPrizes[idx] ? `<span style="font-size:11px;background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:6px;margin-left:4px;">Thưởng ${monthPrizes[idx]}</span>` : ''}</td>
      <td>${esc(u.username)}</td>
      <td>${u.tasks_done}</td>
      <td style="font-weight:700; color:#d97706;">${fmtVND(u.earned)}</td>
    </tr>
  `
    )
    .join('');
}

document.getElementById('lbDayBtn').addEventListener('click', () => loadLeaderboard('day'));
document.getElementById('lbWeekBtn').addEventListener('click', () => loadLeaderboard('week'));
document.getElementById('lbMonthBtn').addEventListener('click', () => loadLeaderboard('month'));

// Copy Referral Code
document.getElementById('copyRefBtn').addEventListener('click', () => {
  const input = document.getElementById('myReferralCode');
  navigator.clipboard?.writeText(input.value);
  showToast(`Đã sao chép mã: ${input.value}`);
});

// Daily Check-in
async function doCheckin() {
  if (!token) {
    showToast('Vui lòng đăng nhập để điểm danh!');
    return openAuthModal();
  }
  try {
    const res = await api('/api/checkin', { method: 'POST' });
    showToast(res.message);
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
}
document.getElementById('bannerCheckinBtn').addEventListener('click', doCheckin);
document.getElementById('quickCheckinBtn').addEventListener('click', doCheckin);

// Falling Gold Sparkles / Snowfall Ambient Effect
(function initParticles() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('bgParticles');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const count = 45;
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 3 + 1.5,
    speedY: Math.random() * 1.1 + 0.4,
    speedX: (Math.random() - 0.5) * 0.6,
    alpha: Math.random() * 0.5 + 0.25,
    isGold: Math.random() > 0.35,
  }));

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.isGold
        ? `rgba(245, 158, 11, ${p.alpha})`
        : `rgba(255, 255, 255, ${p.alpha + 0.2})`;
      ctx.fill();

      p.y += p.speedY;
      p.x += p.speedX;

      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      if (p.x > w + 10) p.x = -10;
      if (p.x < -10) p.x = w + 10;
    }
    requestAnimationFrame(draw);
  }
  draw();
})();

// Kiểm tra kết quả vượt link từ /verify
(function checkVerifyResult() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('verified') === '1') {
    const reward = params.get('reward') || 0;
    showToast(`🎉 Vượt link thành công! +${fmtVND(reward)}`);
    window.history.replaceState({}, document.title, '/');
  } else if (params.get('verified') === '0') {
    const msg =
      params.get('reason') === 'too_fast'
        ? '⏳ Bạn vượt link quá nhanh (dưới 5 giây), vui lòng làm lại!'
        : '❌ Mã xác nhận không hợp lệ hoặc đã được sử dụng!';
    showToast(msg);
    window.history.replaceState({}, document.title, '/');
  }
})();

updateAuthUI();
