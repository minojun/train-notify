'use strict';

const STORAGE_KEY = 'train-notifications-v1';

let notifications = [];
const timers = new Map();
let countdownInterval = null;

// --- Storage ---

function load() {
  try {
    notifications = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    notifications = [];
  }
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
}

// --- Timing helpers ---

function msUntil(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  const now = new Date();
  const t = new Date();
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t - now;
}

function isPassedToday(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  const now = new Date();
  const t = new Date();
  t.setHours(h, m, 0, 0);
  return t < now;
}

function formatUntil(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  if (h > 0) return `${h}時間${min}分後`;
  if (min > 0) return `${min}分後`;
  return `${sec}秒後`;
}

function formatTimeLabel(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  const ampm = h < 12 ? '午前' : '午後';
  const dispH = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${ampm} ${dispH}:${m.toString().padStart(2, '0')}`;
}

// --- Notifications ---

async function showNotification(notif) {
  if (Notification.permission !== 'granted') return;

  const body = notif.label || '乗り換え時間です';

  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('🚃 乗換通知', {
        body,
        icon: '/icon.svg',
        badge: '/icon.svg',
        vibrate: [200, 100, 200],
        tag: notif.id,
        renotify: true,
        requireInteraction: false,
      });
      return;
    } catch (e) {
      // fallback to Notification constructor
    }
  }

  new Notification('🚃 乗換通知', { body, icon: '/icon.svg' });
}

function scheduleOne(notif) {
  if (!notif.active) return;
  cancelTimer(notif.id);

  const ms = msUntil(notif.time);
  const timer = setTimeout(async () => {
    await showNotification(notif);

    if (notif.repeat) {
      scheduleOne(notif);
    } else {
      const n = notifications.find(x => x.id === notif.id);
      if (n) {
        n.active = false;
        save();
        render();
      }
    }
  }, ms);

  timers.set(notif.id, timer);
}

function cancelTimer(id) {
  if (timers.has(id)) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }
}

function rescheduleAll() {
  notifications.forEach(n => {
    cancelTimer(n.id);
    scheduleOne(n);
  });
}

// When app comes back to foreground, check for missed notifications and reschedule
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;

  const now = new Date();
  notifications.forEach(notif => {
    if (!notif.active) return;
    const [h, m] = notif.time.split(':').map(Number);
    const t = new Date();
    t.setHours(h, m, 0, 0);
    const diff = now - t;
    // If we missed by under 3 minutes, show it now
    if (diff >= 0 && diff < 3 * 60 * 1000) {
      showNotification(notif);
    }
  });

  rescheduleAll();
  render();
});

// --- Countdown ---

function nextActiveNotif() {
  const active = notifications.filter(n => n.active);
  if (active.length === 0) return null;
  return active.reduce((best, n) => {
    return msUntil(n.time) < msUntil(best.time) ? n : best;
  });
}

function updateCountdown() {
  const next = nextActiveNotif();
  const card = document.getElementById('countdown-card');

  if (!next) {
    card.style.display = 'none';
    return;
  }

  card.style.display = 'block';
  const ms = msUntil(next.time);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;

  let timeStr;
  if (h > 0) {
    timeStr = `${h}:${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  } else {
    timeStr = `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }

  document.getElementById('countdown-time').textContent = timeStr;
  document.getElementById('countdown-name').textContent = next.label || '乗り換え通知';
}

// --- Permission ---

async function requestPermission() {
  if (!('Notification' in window)) {
    showBanner('このブラウザは通知非対応です', 'error');
    return false;
  }
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') {
    showBanner('通知が拒否されています。設定から許可してください', 'error');
    return false;
  }
  const result = await Notification.requestPermission();
  if (result === 'granted') return true;
  showBanner('通知を許可してください', 'error');
  return false;
}

// --- Banner ---

function showBanner(msg, type) {
  const el = document.getElementById('notif-banner');
  el.textContent = msg;
  el.className = `notif-banner ${type}`;
  el.style.display = 'block';
  setTimeout(() => {
    el.style.display = 'none';
    el.textContent = '';
  }, 3500);
}

// --- Render ---

function render() {
  const list = document.getElementById('notif-list');
  const empty = document.getElementById('empty-msg');

  if (notifications.length === 0) {
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  list.innerHTML = notifications.map(n => {
    const untilMs = msUntil(n.time);
    const untilTxt = n.active ? formatUntil(untilMs) : '無効';
    const repeatTxt = n.repeat ? ' · 毎日' : '';

    return `
    <div class="notif-item ${n.active ? '' : 'inactive'}" id="item-${n.id}">
      <div class="notif-dot"></div>
      <div class="notif-info">
        <div class="notif-time-display">${formatTimeLabel(n.time)}</div>
        <div class="notif-item-label">${escapeHtml(n.label) || '乗り換え通知'}</div>
        <div class="notif-until">${untilTxt}${repeatTxt}</div>
      </div>
      <div class="notif-controls">
        <label class="notif-toggle">
          <input type="checkbox" ${n.active ? 'checked' : ''} onchange="toggleNotif('${n.id}', this.checked)">
          <span class="notif-toggle-slider"></span>
        </label>
        <button class="delete-btn" onclick="deleteNotif('${n.id}')" aria-label="削除">✕</button>
      </div>
    </div>`;
  }).join('');
}

function escapeHtml(str) {
  return (str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// --- Actions ---

window.toggleNotif = function(id, checked) {
  const n = notifications.find(x => x.id === id);
  if (!n) return;
  n.active = checked;
  if (checked) {
    scheduleOne(n);
    updateCountdown();
  } else {
    cancelTimer(id);
    updateCountdown();
  }
  save();
  render();
};

window.deleteNotif = function(id) {
  cancelTimer(id);
  notifications = notifications.filter(x => x.id !== id);
  save();
  render();
  updateCountdown();
};

async function addNotification() {
  const label = document.getElementById('notif-label').value.trim();
  const time = document.getElementById('notif-time').value;
  const repeat = document.getElementById('notif-repeat').checked;

  if (!time) {
    showBanner('時刻を入力してください', 'error');
    return;
  }

  const ok = await requestPermission();
  if (!ok) return;

  if (!repeat && isPassedToday(time)) {
    showBanner('この時刻はすでに過ぎています', 'error');
    return;
  }

  const notif = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    label: label || '乗り換え通知',
    time,
    repeat,
    active: true,
  };

  notifications.unshift(notif);
  save();
  scheduleOne(notif);
  render();
  updateCountdown();

  const ms = msUntil(time);
  const msg = repeat && isPassedToday(time)
    ? `明日 ${formatTimeLabel(time)} に通知します`
    : `${formatUntil(ms)} に通知します`;
  showBanner(msg, 'success');

  document.getElementById('notif-label').value = '';
  document.getElementById('notif-time').value = '';
  document.getElementById('notif-repeat').checked = false;
}

// --- Init ---

async function init() {
  // Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(e => console.warn('SW:', e));
  }

  // iOS スタンドアローン判定（ホーム画面に未追加）
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.navigator.standalone;
  if (isIOS && !isStandalone) {
    const dismissed = sessionStorage.getItem('install-dismissed');
    if (!dismissed) {
      document.getElementById('install-banner').style.display = 'flex';
    }
  }

  document.getElementById('install-close').addEventListener('click', () => {
    document.getElementById('install-banner').style.display = 'none';
    sessionStorage.setItem('install-dismissed', '1');
  });

  // 通知未許可状態の表示
  if ('Notification' in window && Notification.permission === 'denied') {
    showBanner('通知が拒否されています。設定→Safariから許可してください', 'error');
  }

  load();
  rescheduleAll();
  render();
  updateCountdown();

  // カウントダウン毎秒更新
  countdownInterval = setInterval(updateCountdown, 1000);

  document.getElementById('add-btn').addEventListener('click', addNotification);

  document.getElementById('test-btn').addEventListener('click', async () => {
    const ok = await requestPermission();
    if (!ok) return;
    await showNotification({ id: 'test', label: 'テスト：通知が届いています！' });
    showBanner('テスト通知を送りました', 'success');
  });

  // Enterキー対応
  document.getElementById('notif-time').addEventListener('keydown', e => {
    if (e.key === 'Enter') addNotification();
  });
  document.getElementById('notif-label').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('notif-time').focus();
  });
}

init();
