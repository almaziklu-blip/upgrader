import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity, ArrowDownToLine, ArrowRight, BadgeCheck, BarChart3, Bell,
  BookOpen, Check, CheckCircle2, ChevronRight, CircleHelp, Coins, Crown,
  Gift, Grid2X2, Layers3, LayoutDashboard, LockKeyhole, RefreshCw, Search,
  Settings2, ShieldCheck, ShoppingBag, Sparkles, Star, Swords, Trophy,
  UserRound, Users, X, Zap,
} from 'lucide-react';

const tg = window.Telegram?.WebApp;
const DEV_AUTH = import.meta.env.VITE_DEV_AUTH === 'true';

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (tg?.initData) headers['X-Telegram-Init-Data'] = tg.initData;
  else if (DEV_AUTH) headers['X-Dev-Auth'] = 'local';
  const response = await fetch(`/api${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Ошибка запроса (${response.status})`);
  return data;
}

const money = (value) => new Intl.NumberFormat('ru-RU').format(value || 0);
const dateTime = (value) => new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const orderStatusLabel = (status) => ({ paid: 'Оплачен', refunded: 'Возврат', refunding: 'Возврат…', failed: 'Ошибка', rejected: 'Отклонён', accepted: 'Принят', pending: 'Ожидает' }[status] || status);
const modeInfo = {
  wheel: { title: 'Upgrade Wheel', subtitle: 'Проверь реакцию', icon: Zap, color: 'amber', description: 'Останови колесо точно в зелёной зоне.' },
  rocket: { title: 'Rocket', subtitle: 'Путь к орбите', icon: Activity, color: 'violet', description: 'Пройди десять этапов запуска ракеты.' },
  mines: { title: 'Mines', subtitle: 'Найди безопасные клетки', icon: Grid2X2, color: 'cyan', description: 'Открой шесть безопасных клеток на поле.' },
  chicken: { title: 'Chicken Road', subtitle: 'Переходи дорогу', icon: ArrowRight, color: 'pink', description: 'Выбирай полосу и пройди весь маршрут.' },
};

function GiftTile({ gift, quantity, compact = false }) {
  return (
    <div className={`gift-tile ${compact ? 'compact' : ''}`} style={{ '--gift-color': gift.color }}>
      <div className="gift-aura" />
      <span className="gift-emoji">{gift.emoji}</span>
      <div className="gift-meta">
        <strong>{gift.name}</strong>
        <span>Уровень {gift.tier}</span>
      </div>
      {quantity !== undefined && <span className="gift-quantity">×{quantity}</span>}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, detail, color = 'violet' }) {
  return (
    <div className={`stat-card ${color}`}>
      <div className="stat-icon"><Icon size={18} /></div>
      <div><span className="muted-label">{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }) {
  return <div className="section-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{action}</div>;
}

export default function App() {
  const [screen, setScreen] = useState('home');
  const [profile, setProfile] = useState(null);
  const [catalog, setCatalog] = useState({ gifts: [], products: [] });
  const [feed, setFeed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [activeMode, setActiveMode] = useState(null);
  const [selectedGift, setSelectedGift] = useState('spark');
  const [wheelRunning, setWheelRunning] = useState(false);
  const [wheelAngle, setWheelAngle] = useState(0);
  const [wheelResult, setWheelResult] = useState('');
  const [rocketProgress, setRocketProgress] = useState(0);
  const [mineCount, setMineCount] = useState(6);
  const [minesRevealed, setMinesRevealed] = useState([]);
  const [mineOver, setMineOver] = useState(false);
  const [chickenStep, setChickenStep] = useState(0);
  const [chickenStatus, setChickenStatus] = useState('ready');

  const [memory, setMemory] = useState(null);
  const [memoryRevealed, setMemoryRevealed] = useState({});
  const [memoryMatched, setMemoryMatched] = useState([]);
  const [memoryMoves, setMemoryMoves] = useState(0);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [quiz, setQuiz] = useState(null);
  const [quizFeedback, setQuizFeedback] = useState(null);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizNext, setQuizNext] = useState(null);
  const [adminData, setAdminData] = useState(null);
  const [adminQuery, setAdminQuery] = useState('');
  const [adminUsers, setAdminUsers] = useState([]);
  const [adminOrders, setAdminOrders] = useState([]);
  const [adminPayments, setAdminPayments] = useState([]);
  const [adminBusy, setAdminBusy] = useState(false);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryFilter, setInventoryFilter] = useState('all');
  const [inventorySort, setInventorySort] = useState('level-asc');

  useEffect(() => {
    if (!wheelRunning) return undefined;
    const timer = window.setInterval(() => {
      setWheelAngle((angle) => (angle + 6) % 360);
    }, 25);
    return () => window.clearInterval(timer);
  }, [wheelRunning]);

  const inventory = useMemo(() => {
    const map = new Map((profile?.inventory || []).map((item) => [item.gift_id, item.quantity]));
    return map;
  }, [profile]);
  const giftMap = useMemo(() => new Map(catalog.gifts.map((gift) => [gift.id, gift])), [catalog.gifts]);
  const totalItems = useMemo(() => [...inventory.values()].reduce((sum, quantity) => sum + quantity, 0), [inventory]);

  const inventoryItems = useMemo(() => {
    let items = catalog.gifts.filter((gift) => (inventory.get(gift.id) || 0) > 0);
    const query = inventorySearch.trim().toLocaleLowerCase('ru-RU');

    if (query) {
      items = items.filter((gift) =>
        `${gift.name} ${gift.id}`.toLocaleLowerCase('ru-RU').includes(query)
      );
    }
    if (inventoryFilter === 'basic') items = items.filter((gift) => gift.tier <= 3);
    if (inventoryFilter === 'high') items = items.filter((gift) => gift.tier >= 4);

    items.sort((a, b) => {
      if (inventorySort === 'level-desc') return b.tier - a.tier;
      if (inventorySort === 'quantity') return (inventory.get(b.id) || 0) - (inventory.get(a.id) || 0);
      return a.tier - b.tier;
    });
    return items;
  }, [catalog.gifts, inventory, inventorySearch, inventoryFilter, inventorySort]);
  const nextLevelXp = ((profile?.user?.level || 1) * 150);
  const progressXp = (profile?.user?.xp || 0) % 150;

  const showNotice = useCallback((message, type = 'success') => {
    setNotice({ message, type });
    window.clearTimeout(showNotice.timer);
    showNotice.timer = window.setTimeout(() => setNotice(null), 4200);
  }, []);

  const refreshProfile = useCallback(async () => {
    const data = await api('/me');
    setProfile(data);
    return data;
  }, []);

  const refreshFeed = useCallback(async () => {
    const data = await api('/feed?limit=35');
    setFeed(data.events || []);
  }, []);

  const loadAdmin = useCallback(async () => {
    if (!profile?.isAdmin) return;
    try {
      const [overview, orders, payments] = await Promise.all([api('/admin/overview'), api('/admin/orders'), api('/admin/payments')]);
      setAdminData(overview);
      setAdminOrders(orders.orders || []);
      setAdminPayments(payments.payments || []);
    } catch (error) {
      showNotice(error.message, 'error');
    }
  }, [profile?.isAdmin, showNotice]);

  useEffect(() => {
    tg?.ready?.();
    tg?.expand?.();
    tg?.setHeaderColor?.('#0a0c18');
    tg?.setBackgroundColor?.('#0a0c18');
    (async () => {
      try {
        const [me, items, events] = await Promise.all([api('/me'), api('/catalog'), api('/feed?limit=35')]);
        setProfile(me);
        setCatalog(items);
        setFeed(events.events || []);
        if (items.gifts?.length) setSelectedGift(items.gifts[0].id);
      } catch (error) {
        showNotice(error.message, 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [showNotice]);

  useEffect(() => {
    if (!profile) return undefined;
    const socket = io({
      transports: ['websocket', 'polling'],
      auth: { initData: tg?.initData || '', devAuth: !tg?.initData && DEV_AUTH ? 'local' : '' },
    });
    socket.on('feed:event', (event) => setFeed((previous) => [event, ...previous].slice(0, 40)));
    socket.on('account:refresh', () => { refreshProfile().catch(() => {}); refreshFeed().catch(() => {}); });
    socket.on('connect_error', (error) => console.warn('Live feed connection issue:', error.message));
    return () => socket.disconnect();
  }, [profile?.user?.id]);

  useEffect(() => {
    if (screen === 'admin') loadAdmin();
  }, [screen, loadAdmin]);

  const action = async (path, body, successMessage) => {
    setBusy(true);
    try {
      const result = await api(path, { method: 'POST', body: JSON.stringify(body) });
      await refreshProfile();
      await refreshFeed();
      if (successMessage) showNotice(successMessage);
      return result;
    } catch (error) {
      showNotice(error.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const runUpgrade = async () => {
    const result = await action('/games/upgrade', { giftId: selectedGift }, 'Подарок улучшен без случайного результата.');
    if (result) setSelectedGift(result.to.id);
  };

  const runMerge = async () => {
    const result = await action('/games/merge', { giftId: selectedGift }, 'Три подарка объединены в один.');
    if (result) setSelectedGift(result.to.id);
  };

  const startMemory = async () => {
    setMemoryBusy(true);
    setMemoryRevealed({});
    setMemoryMatched([]);
    setMemoryMoves(0);
    try {
      const data = await api('/games/memory/start', { method: 'POST', body: '{}' });
      setMemory(data);
    } catch (error) {
      showNotice(error.message, 'error');
    } finally {
      setMemoryBusy(false);
    }
  };

  const flipMemory = async (index) => {
    if (!memory || memoryBusy || memoryMatched.includes(index) || memoryRevealed[index]) return;
    setMemoryBusy(true);
    try {
      const data = await api('/games/memory/flip', { method: 'POST', body: JSON.stringify({ sessionId: memory.sessionId, index }) });
      setMemoryMoves(data.moves || 0);
      if (data.phase === 'first') {
        setMemoryRevealed((previous) => ({ ...previous, [index]: data.value }));
      } else {
        setMemoryRevealed((previous) => ({ ...previous, [data.firstIndex]: data.firstValue, [index]: data.value }));
        if (data.phase === 'match') {
          setMemoryMatched(data.matched || []);
          if (data.completed) {
            showNotice(`Все пары найдены! Награда: ${data.reward.coins} монет и ${data.reward.xp} XP.`);
            await refreshProfile();
            await refreshFeed();
          }
        } else {
          window.setTimeout(() => {
            setMemoryRevealed((previous) => {
              const next = { ...previous };
              delete next[data.firstIndex];
              delete next[index];
              return next;
            });
          }, data.hideAfterMs || 850);
        }
      }
    } catch (error) {
      if (!error.message.includes('Подожди')) showNotice(error.message, 'error');
    } finally {
      setMemoryBusy(false);
    }
  };

  const startQuiz = async () => {
    setQuizFeedback(null);
    setQuizBusy(false);
    setQuizNext(null);
    try {
      const data = await api('/games/quiz/start', { method: 'POST', body: '{}' });
      setQuiz({ ...data, step: 1 });
    } catch (error) {
      showNotice(error.message, 'error');
    }
  };

  const answerQuiz = async (answer) => {
    if (!quiz || quizFeedback || quizBusy) return;
    setQuizBusy(true);
    try {
      const result = await api('/games/quiz/answer', { method: 'POST', body: JSON.stringify({ sessionId: quiz.sessionId, answer, questionIndex: (quiz.step || 1) - 1 }) });
      setQuizFeedback(result);
      if (result.completed) {
        showNotice(`Викторина завершена: ${result.score}/${result.total}. +${result.reward.coins} монет.`);
        await refreshProfile();
        await refreshFeed();
      } else {
        setQuizNext(result.nextQuestion);
      }
    } catch (error) {
      showNotice(error.message, 'error');
    } finally {
      setQuizBusy(false);
    }
  };

  const purchase = async (product) => {
    if (!tg?.initData || !tg?.openInvoice) {
      showNotice('Оплата доступна только внутри Telegram Mini App. Локальный режим не создаёт платежи.', 'error');
      return;
    }
    try {
      setBusy(true);
      const checkout = await api('/store/checkout', { method: 'POST', body: JSON.stringify({ productId: product.id }) });
      tg.openInvoice(checkout.invoiceUrl, async (status) => {
        if (status === 'paid') {
          showNotice('Telegram сообщил об оплате. Ждём серверного подтверждения перед выдачей предметов.');
          await refreshProfile();
        } else if (status === 'cancelled') {
          showNotice('Оплата отменена. Списание и выдача не выполнены.', 'info');
        } else if (status === 'failed') {
          showNotice('Telegram не завершил оплату. Предметы не выданы.', 'error');
        } else if (status === 'pending') {
          showNotice('Платёж ещё обрабатывается Telegram. Предметы появятся после подтверждения сервера.', 'info');
        }
      });
    } catch (error) {
      showNotice(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const searchAdminUsers = async (event) => {
    event?.preventDefault();
    if (!adminQuery.trim()) { setAdminUsers([]); return; }
    setAdminBusy(true);
    try {
      const result = await api(`/admin/users?q=${encodeURIComponent(adminQuery.trim())}`);
      setAdminUsers(result.users || []);
    } catch (error) { showNotice(error.message, 'error'); }
    finally { setAdminBusy(false); }
  };

  const toggleBan = async (user) => {
    try {
      await api(`/admin/users/${user.id}/ban`, { method: 'POST', body: JSON.stringify({ banned: !user.is_banned }) });
      showNotice(user.is_banned ? 'Пользователь разблокирован.' : 'Пользователь заблокирован.');
      await searchAdminUsers();
      await loadAdmin();
    } catch (error) { showNotice(error.message, 'error'); }
  };

  const adjustCoins = async (user) => {
    const raw = window.prompt(`Изменение монет для ${user.first_name}. Введи целое число, например 100 или -50:`);
    if (raw === null) return;
    const delta = Number(raw);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) return showNotice('Нужно указать ненулевое целое число до 100 000.', 'error');
    const reason = window.prompt('Причина корректировки (будет записана в аудит):');
    if (!reason || reason.trim().length < 3) return showNotice('Укажи причину не короче трёх символов.', 'error');
    try {
      await api(`/admin/users/${user.id}/adjust`, { method: 'POST', body: JSON.stringify({ coinsDelta: delta, reason: reason.trim() }) });
      showNotice('Баланс скорректирован, действие записано в аудит.');
      await searchAdminUsers();
      await loadAdmin();
    } catch (error) { showNotice(error.message, 'error'); }
  };

  const retryRejectedRefund = async (payment) => {
    if (!window.confirm(`Повторно запросить у Telegram возврат ${payment.amount_stars} Stars по charge ID ${payment.telegram_payment_charge_id}?`)) return;
    try {
      await api(`/admin/payments/${encodeURIComponent(payment.telegram_payment_charge_id)}/refund`, { method: 'POST', body: '{}' });
      showNotice('Telegram подтвердил возврат отклонённого платежа.');
      await loadAdmin();
    } catch (error) { showNotice(error.message, 'error'); }
  };

  const refundOrder = async (order) => {
    if (!window.confirm(`Запросить у Telegram возврат ${order.amount_stars} Stars по заказу ${order.id}?`)) return;
    try {
      await api(`/admin/orders/${order.id}/refund`, { method: 'POST', body: '{}' });
      showNotice('Telegram подтвердил возврат Stars.');
      await loadAdmin();
      await refreshProfile();
    } catch (error) { showNotice(error.message, 'error'); }
  };

  const navItems = [
    { id: 'home', label: 'Главная', icon: LayoutDashboard },
    { id: 'games', label: 'Игры', icon: Swords },
    { id: 'collection', label: 'Инвентарь', icon: Gift },
    { id: 'shop', label: 'Магазин', icon: ShoppingBag },
    { id: 'activity', label: 'LIVE', icon: Activity },
    { id: 'profile', label: 'Профиль', icon: UserRound },
    ...(profile?.isAdmin ? [{ id: 'admin', label: 'Админка', icon: ShieldCheck }] : []),
  ];

  const selectScreen = (id) => { setScreen(id); };

  if (loading) {
    return <div className="loading-screen"><div className="brand-mark"><Sparkles size={25} /></div><div className="loading-orbit" /><strong>UPGRADER</strong><span>Загружаем твою коллекцию…</span></div>;
  }

  if (!profile?.user) {
    return <div className="auth-screen"><div className="brand-mark"><Sparkles size={25} /></div><h1>UPGRADER</h1><p>Чтобы войти, открой приложение через Telegram. Для локальной разработки включи DEV_AUTH_ENABLED в .env.</p></div>;
  }

  const renderFeed = (items = feed.slice(0, 8)) => (
    <div className="feed-list">
      {items.length ? items.map((event) => (
        <div className="feed-item" key={event.id}>
          <div className={`feed-symbol ${event.event_type || 'activity'}`}>
            {event.event_type === 'purchase' ? <ShoppingBag size={15} /> : event.event_type === 'upgrade' ? <Zap size={15} /> : event.event_type === 'merge' ? <Layers3 size={15} /> : <Sparkles size={15} />}
          </div>
          <div className="feed-copy"><strong>{event.display_name}</strong><span>{event.message}</span></div>
          <time>{dateTime(event.created_at)}</time>
        </div>
      )) : <div className="empty-state"><Activity size={21} /><span>Лента пока пуста. Первые события появятся после действий игроков.</span></div>}
    </div>
  );

  const renderHome = () => (
    <>
      <section className="welcome-row">
        <div><span className="eyebrow">ТВОЯ КОЛЛЕКЦИЯ · СЕЗОН 01</span><h1>С возвращением, {profile.user.first_name.split(' ')[0]}<span className="accent-dot">.</span></h1><p>Собирай подарки, улучшай их и открывай новые уровни.</p></div>
        <div className="level-pill"><div className="level-orb"><Crown size={18} /></div><div><span>УРОВЕНЬ</span><strong>{profile.user.level}</strong></div></div>
      </section>

      <section className="hero-panel">
        <div className="hero-copy"><span className="hero-kicker"><span className="pulse-dot" /> ПРОГРЕСС СОХРАНЯЕТСЯ</span><h2>Каждый шаг —<br /><em>часть коллекции.</em></h2><p>Все улучшения детерминированы. Никаких ставок, платных случайностей или NFT.</p><button className="primary-button" onClick={() => selectScreen('games')}>Продолжить путь <ArrowRight size={17} /></button></div>
        <div className="hero-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-core"><span>🌌</span></div><div className="float-gift float-one">💎</div><div className="float-gift float-two">👑</div><div className="float-gift float-three">✨</div><div className="hero-sparkle sparkle-a">✦</div><div className="hero-sparkle sparkle-b">✧</div></div>
        <div className="hero-glow" />
      </section>

      <section className="stats-grid">
        <StatCard icon={Coins} label="Монеты" value={money(profile.user.coins)} detail="Игровой баланс" color="amber" />
        <StatCard icon={Gift} label="Предметы" value={totalItems} detail={`${inventory.size} видов в инвентаре`} color="violet" />
        <StatCard icon={Trophy} label="Победы" value={money(profile.user.games_won)} detail={`${money(profile.user.games_played)} игровых сессий`} color="cyan" />
        <StatCard icon={Star} label="Опыт" value={money(profile.user.xp)} detail={`До уровня ${profile.user.level + 1}: ${150 - progressXp} XP`} color="pink" />
      </section>

      <section className="content-grid home-lower">
        <div className="panel xp-panel">
          <div className="panel-title-row"><div><span className="eyebrow">ПРОГРЕСС</span><h3>Следующий уровень</h3></div><span className="xp-level">LVL {profile.user.level}</span></div>
          <div className="xp-numbers"><strong>{progressXp} <span>/ 150 XP</span></strong><span>{Math.round(progressXp / 150 * 100)}%</span></div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${progressXp / 150 * 100}%` }} /></div>
          <p>Играй в режимы, чтобы получать опыт и повышать уровень профиля.</p>
        </div>
        <div className="panel feed-panel"><div className="panel-title-row"><div><span className="eyebrow">ПРЯМО СЕЙЧАС</span><h3>Живая лента</h3></div><button className="text-button" onClick={() => selectScreen('activity')}>Все события <ChevronRight size={15} /></button></div>{renderFeed(feed.slice(0, 4))}</div>
      </section>

      <section className="section-block"><SectionHeading eyebrow="ВЫБЕРИ РЕЖИМ" title="Четыре способа играть" action={<button className="text-button" onClick={() => selectScreen('games')}>Все режимы <ChevronRight size={15} /></button>} /><div className="mode-grid">{Object.entries(modeInfo).map(([id, mode]) => <button className={`mode-card ${mode.color}`} key={id} onClick={() => { setActiveMode(id); selectScreen('games'); }}><div className="mode-icon"><mode.icon size={21} /></div><span className="mode-subtitle">{mode.subtitle}</span><strong>{mode.title}</strong><p>{mode.description}</p><span className="mode-arrow"><ArrowRight size={16} /></span></button>)}</div></section>
    </>
  );

  const renderUpgradePanel = () => {
    const selected = giftMap.get(selectedGift);
    const next = selected ? catalog.gifts.find((gift) => gift.tier === selected.tier + 1) : null;
    const cost = selected ? selected.tier * 25 : 0;
    const quantity = inventory.get(selectedGift) || 0;
    return <div className="game-workspace"><div className="game-workspace-head"><div><span className="eyebrow">БЕЗ СЛУЧАЙНЫХ РЕЗУЛЬТАТОВ</span><h3>Улучшение подарка</h3><p>Один подарок + фиксированная стоимость = следующий уровень.</p></div><div className="guaranteed"><BadgeCheck size={16} /> 100% результат</div></div><div className="upgrade-flow"><div className="upgrade-slot">{selected ? <GiftTile gift={selected} quantity={quantity} /> : <div className="empty-slot">Выбери подарок</div>}<span>ТЕКУЩИЙ</span></div><div className="upgrade-arrow"><ArrowRight size={22} /><small>{cost} <Coins size={12} /></small></div><div className="upgrade-slot">{next ? <GiftTile gift={next} /> : <div className="empty-slot max-tier"><Crown size={25} /><span>Максимальный уровень</span></div>}<span>РЕЗУЛЬТАТ</span></div></div><label className="field-label">Подарок для улучшения</label><select className="dark-select" value={selectedGift} onChange={(event) => setSelectedGift(event.target.value)}>{catalog.gifts.filter((gift) => (inventory.get(gift.id) || 0) > 0 && gift.tier < 11).map((gift) => <option key={gift.id} value={gift.id}>{gift.emoji} {gift.name} · ×{inventory.get(gift.id)}</option>)}</select><div className="game-action-row"><div className="cost-display"><span>Стоимость</span><strong><Coins size={16} /> {cost} монет</strong></div><button className="primary-button" disabled={busy || !selected || !next || !quantity || profile.user.coins < cost} onClick={runUpgrade}>Улучшить <Zap size={16} /></button></div>{(!selected || !quantity) && <p className="helper-note">В инвентаре пока нет подарка для улучшения. Играй или собери предметы в магазине.</p>}</div>;
  };

  const renderMergePanel = () => {
    const selected = giftMap.get(selectedGift);
    const next = selected ? catalog.gifts.find((gift) => gift.tier === selected.tier + 1) : null;
    const quantity = inventory.get(selectedGift) || 0;
    return <div className="game-workspace"><div className="game-workspace-head"><div><span className="eyebrow">ТРИ В ОДИН</span><h3>Слияние подарков</h3><p>Три одинаковых предмета превращаются в один следующего уровня.</p></div><div className="guaranteed"><BadgeCheck size={16} /> Фиксированный рецепт</div></div><div className="merge-visual"><div className="merge-inputs">{[0, 1, 2].map((item) => <div key={item} className="merge-mini">{selected?.emoji || '＋'}</div>)}</div><div className="merge-symbol">+</div><div className="merge-output">{next?.emoji || <Crown size={25} />}</div></div><label className="field-label">Выбери три одинаковых подарка</label><select className="dark-select" value={selectedGift} onChange={(event) => setSelectedGift(event.target.value)}>{catalog.gifts.filter((gift) => (inventory.get(gift.id) || 0) >= 3 && gift.tier < 11).map((gift) => <option key={gift.id} value={gift.id}>{gift.emoji} {gift.name} · ×{inventory.get(gift.id)}</option>)}</select><div className="game-action-row"><div className="cost-display"><span>В наличии</span><strong>{quantity}/3 предмета</strong></div><button className="primary-button" disabled={busy || !selected || !next || quantity < 3} onClick={runMerge}>Объединить <Layers3 size={16} /></button></div>{quantity < 3 && <p className="helper-note">Нужно ещё {Math.max(0, 3 - quantity)} шт. выбранного подарка.</p>}</div>;
  };

  const renderMemoryPanel = () => (
    <div className="game-workspace"><div className="game-workspace-head"><div><span className="eyebrow">НАЙДИ ВСЕ ПАРЫ</span><h3>Тренировка памяти</h3><p>Открой две карточки за ход. Совпавшие пары останутся открытыми.</p></div><div className="guaranteed"><Grid2X2 size={16} /> 6 пар</div></div>{!memory ? <div className="game-start-card"><div className="memory-preview">{['✨', '🌙', '💎', '🚀', '👑', '🍃'].map((emoji, index) => <span key={index}>{emoji}</span>)}</div><h4>Готов проверить память?</h4><p>Поле из 12 карточек. Награда начисляется после нахождения всех пар.</p><button className="primary-button" disabled={memoryBusy} onClick={startMemory}>Начать игру <ArrowRight size={16} /></button></div> : <><div className="memory-status"><span>Найдено пар: <strong>{memoryMatched.length / 2} / 6</strong></span><span>Ходы: <strong>{memoryMoves}</strong></span><button className="text-button" onClick={startMemory}><RefreshCw size={14} /> Новая игра</button></div><div className="memory-board">{memory.cards.map(({ index }) => { const giftId = memoryRevealed[index]; const gift = giftId ? giftMap.get(giftId) : null; const matched = memoryMatched.includes(index); return <button key={index} className={`memory-card ${giftId ? 'revealed' : ''} ${matched ? 'matched' : ''}`} disabled={matched || memoryBusy || Boolean(giftId)} onClick={() => flipMemory(index)}>{gift ? <><span>{gift.emoji}</span><small>{gift.name}</small></> : <Sparkles size={20} />}</button>; })}</div>{memoryMatched.length === 12 && <div className="success-strip"><CheckCircle2 size={17} /> Все пары найдены! Награда уже начислена в профиль.</div>}</>}</div>
  );

  const renderQuizPanel = () => (
    <div className="game-workspace"><div className="game-workspace-head"><div><span className="eyebrow">ЗНАНИЯ = ОПЫТ</span><h3>Викторина UPGRADER</h3><p>Пять вопросов из разных областей. За правильные ответы начисляются монеты и XP.</p></div><div className="guaranteed"><CircleHelp size={16} /> 5 вопросов</div></div>{!quiz ? <div className="game-start-card quiz-start"><div className="quiz-orbit"><BookOpen size={31} /></div><h4>Готов к викторине?</h4><p>Каждый ответ проверяется сервером. За неверный ответ штрафов нет.</p><button className="primary-button" onClick={startQuiz}>Начать викторину <ArrowRight size={16} /></button></div> : quizFeedback?.completed ? <div className="quiz-result"><div className="result-medal"><Trophy size={30} /></div><span className="eyebrow">РАУНД ЗАВЕРШЁН</span><h3>{quizFeedback.score} из {quizFeedback.total}</h3><p>Получено {quizFeedback.reward.coins} монет и {quizFeedback.reward.xp} XP.</p><button className="primary-button" onClick={startQuiz}>Сыграть ещё <RefreshCw size={16} /></button></div> : quizFeedback ? <div className="quiz-question"><div className="quiz-step">ВОПРОС {quizFeedback.index} / {quizFeedback.total}</div><div className={`answer-feedback ${quizFeedback.correct ? 'correct' : 'incorrect'}`}><strong>{quizFeedback.correct ? 'Верно!' : 'Не совсем.'}</strong><span>{quizFeedback.explanation}</span></div><button className="primary-button" onClick={() => { setQuiz({ ...quiz, question: quizNext, step: (quiz.step || 1) + 1 }); setQuizFeedback(null); setQuizNext(null); }}>Следующий вопрос <ArrowRight size={16} /></button></div> : <div className="quiz-question"><div className="quiz-step">ВОПРОС {quiz.step || 1} / 5</div><h4>{quiz.question.question}</h4><div className="quiz-options">{quiz.question.options.map((option, index) => <button key={index} disabled={quizBusy} onClick={() => answerQuiz(index)}><span>{String.fromCharCode(65 + index)}</span>{option}<ChevronRight size={15} /></button>)}</div></div>}</div>
  );

  const renderChallengePanel = () => {
    if (activeMode === 'wheel') {
      const stopWheel = () => {
        if (!wheelRunning) {
          setWheelAngle(0);
          setWheelResult('');
          setWheelRunning(true);
          return;
        }
        setWheelRunning(false);
        const pointer = (360 - wheelAngle + 360) % 360;
        setWheelResult(pointer >= 35 && pointer <= 105
          ? 'Отличная реакция! Ты попал в зелёную зону.'
          : 'Почти! Попробуй остановить колесо в зелёной зоне.');
      };
      return <div className="game-workspace">
        <div className="game-workspace-head"><div><span className="eyebrow">ИСПЫТАНИЕ НА РЕАКЦИЮ</span><h3>Поймай зелёный сектор</h3><p>Запусти колесо и останови его, когда зелёная зона окажется у указателя.</p></div></div>
        <div style={{display:'grid',placeItems:'center',padding:'24px'}}>
          <div style={{position:'relative',width:230,height:230,borderRadius:'50%',background:'conic-gradient(#35c98b 0deg 70deg,#d94c68 70deg 180deg,#7c65dc 180deg 270deg,#d94c68 270deg 360deg)',border:'7px solid #ffffff22',transform:`rotate(${wheelAngle}deg)`,boxShadow:'0 0 35px #7c65dc55'}}>
            <div style={{position:'absolute',inset: '35%',borderRadius:'50%',background:'#151629',border:'4px solid #ffffff33'}} />
          </div>
          <div style={{position:'absolute',marginTop:-245,fontSize:30}}>▼</div>
        </div>
        <button className="primary-button" onClick={stopWheel}>{wheelRunning ? 'Остановить колесо' : 'Запустить колесо'}</button>
        {wheelResult && <p className="helper-note">{wheelResult}</p>}
      </div>;
    }

    if (activeMode === 'rocket') {
      return <div className="game-workspace">
        <div className="game-workspace-head"><div><span className="eyebrow">МИССИЯ: ОРБИТА</span><h3>Запуск ракеты</h3><p>Нажимай кнопку, чтобы пройти десять этапов запуска.</p></div><div className="guaranteed">🚀 {rocketProgress}%</div></div>
        <div style={{fontSize:72,textAlign:'center',padding:24,transform:`translateY(${-rocketProgress/5}px)`}}>🚀</div>
        <div className="progress-track"><div className="progress-fill" style={{width:`${rocketProgress}%`}} /></div>
        <p className="helper-note" style={{textAlign:'center'}}>{rocketProgress >= 100 ? 'Миссия выполнена! Ракета достигла орбиты.' : `Пройдено этапов: ${rocketProgress/10} из 10`}</p>
        <button className="primary-button" disabled={rocketProgress >= 100} onClick={() => setRocketProgress((value) => Math.min(100, value + 10))}>{rocketProgress >= 100 ? 'Миссия завершена' : 'Следующий этап запуска'}</button>
        <button className="text-button" onClick={() => setRocketProgress(0)}>Начать заново</button>
      </div>;
    }

    if (activeMode === 'mines') {
      const minePositions = [1,5,9,13,17,21,3,7,11,15,19,23,0,4,8,12,16,20].slice(0, mineCount);
      const target = Math.min(6, 24 - mineCount);
      const completed = minesRevealed.length >= target;
      const reveal = (index) => {
        if (mineOver || completed || minesRevealed.includes(index)) return;
        if (minePositions.includes(index)) {
          setMineOver(true);
          return;
        }
        setMinesRevealed((previous) => [...previous, index]);
      };
      return <div className="game-workspace">
        <div className="game-workspace-head"><div><span className="eyebrow">ЛОГИЧЕСКОЕ ИСПЫТАНИЕ</span><h3>Найди безопасные клетки</h3><p>Открой {target} безопасных клеток. Попадание на мину завершает раунд.</p></div></div>
        <label className="field-label">Количество мин</label>
        <select className="dark-select" value={mineCount} onChange={(e) => {setMineCount(Number(e.target.value));setMinesRevealed([]);setMineOver(false);}}>
          {[3,6,9,12,18].map((n) => <option key={n} value={n}>{n} мин</option>)}
        </select>
        <div style={{display:'grid',gridTemplateColumns:'repeat(6,minmax(0,1fr))',gap:8,margin:'18px 0'}}>
          {Array.from({length:24},(_,i) => <button key={i} className="memory-card" style={{minHeight:48}} disabled={mineOver || completed || minesRevealed.includes(i)} onClick={() => reveal(i)}>{minesRevealed.includes(i) ? '💎' : mineOver && minePositions.includes(i) ? '💣' : '✦'}</button>)}
        </div>
        <p className="helper-note">{mineOver ? 'Мина найдена. Раунд завершён.' : completed ? 'Отлично! Все нужные безопасные клетки открыты.' : `Безопасных клеток: ${minesRevealed.length}/${target}`}</p>
        <button className="primary-button" onClick={() => {setMinesRevealed([]);setMineOver(false);}}>Новая попытка</button>
      </div>;
    }

    if (activeMode === 'chicken') {
      const hazards = [{step:3,lane:'left'},{step:6,lane:'right'},{step:9,lane:'left'}];
      const move = (lane) => {
        if (chickenStatus === 'failed' || chickenStatus === 'completed') return;
        const next = chickenStep + 1;
        setChickenStep(next);
        if (hazards.some((h) => h.step === next && h.lane === lane)) setChickenStatus('failed');
        else if (next >= 10) setChickenStatus('completed');
        else setChickenStatus('playing');
      };
      return <div className="game-workspace">
        <div className="game-workspace-head"><div><span className="eyebrow">МАРШРУТ ИЗ 10 ШАГОВ</span><h3>Перейди дорогу</h3><p>На каждом шаге выбирай левую или правую полосу. Не попади на препятствие.</p></div><div className="guaranteed">🐔 {chickenStep}/10</div></div>
        <div style={{display:'flex',justifyContent:'center',gap:12,fontSize:34,padding:22}}>🐔 <span>🛣️</span> 🚗</div>
        <div className="progress-track"><div className="progress-fill" style={{width:`${chickenStep*10}%`}} /></div>
        {chickenStatus === 'failed' ? <p className="helper-note">На этом маршруте встретилось препятствие. Попробуй ещё раз.</p> : chickenStatus === 'completed' ? <p className="helper-note">Маршрут пройден! Отличная работа.</p> : <p className="helper-note">Выбери полосу для следующего шага.</p>}
        <div className="game-action-row">
          <button className="primary-button" disabled={['failed','completed'].includes(chickenStatus)} onClick={() => move('left')}>← Левая полоса</button>
          <button className="primary-button" disabled={['failed','completed'].includes(chickenStatus)} onClick={() => move('right')}>Правая полоса →</button>
        </div>
        <button className="text-button" onClick={() => {setChickenStep(0);setChickenStatus('ready');}}>Начать заново</button>
      </div>;
    }
    return null;
  };

  const renderGames = () => (
    <>
      <SectionHeading eyebrow="ИГРОВОЙ ЦЕНТР" title="Выбери свой режим" />
      <div className="mode-grid games-mode-grid">
        {Object.entries(modeInfo).map(([id, mode]) => <button className={`mode-card ${mode.color} ${activeMode === id ? 'selected' : ''}`} key={id} onClick={() => setActiveMode(id)}>
          <div className="mode-icon"><mode.icon size={21} /></div><span className="mode-subtitle">{mode.subtitle}</span><strong>{mode.title}</strong><p>{mode.description}</p><span className="mode-arrow">{activeMode === id ? <Check size={17} /> : <ArrowRight size={16} />}</span>
        </button>)}
      </div>
      {activeMode && <section className="section-block active-game-block">
        <div className="section-heading"><div><span className="eyebrow">АКТИВНОЕ ИСПЫТАНИЕ</span><h2>{modeInfo[activeMode].title}</h2></div><button className="text-button" onClick={() => {setActiveMode(null);setWheelRunning(false);}}> <X size={15} /> Закрыть</button></div>
        {renderChallengePanel()}
      </section>}
    </>
  );

  const renderInventory = () => (
    <>
      <SectionHeading
        eyebrow="ПРЕДМЕТЫ АККАУНТА"
        title="Инвентарь"
        action={<span className="collection-total">{totalItems} предметов</span>}
      />
      <div className="inventory-overview">
        <div className="inventory-overview-main">
          <span className="eyebrow">ВСЕ ПРЕДМЕТЫ</span>
          <strong>{totalItems}</strong>
          <p>Подарки, которые действительно есть на твоём аккаунте.</p>
        </div>
        <div className="inventory-overview-stat">
          <strong>{inventory.size}</strong>
          <span>видов предметов</span>
        </div>
        <div className="inventory-overview-stat">
          <strong>{profile.user.level}</strong>
          <span>уровень аккаунта</span>
        </div>
      </div>

      <div className="inventory-toolbar">
        <label className="inventory-search">
          <Search size={16} />
          <input
            value={inventorySearch}
            onChange={(event) => setInventorySearch(event.target.value)}
            placeholder="Найти подарок..."
          />
          {inventorySearch && (
            <button type="button" onClick={() => setInventorySearch('')} aria-label="Очистить">
              <X size={14} />
            </button>
          )}
        </label>
        <select className="dark-select inventory-select" value={inventoryFilter} onChange={(event) => setInventoryFilter(event.target.value)}>
          <option value="all">Все уровни</option>
          <option value="basic">Уровни 1–3</option>
          <option value="high">Уровни 4+</option>
        </select>
        <select className="dark-select inventory-select" value={inventorySort} onChange={(event) => setInventorySort(event.target.value)}>
          <option value="level-asc">Сначала низкий уровень</option>
          <option value="level-desc">Сначала высокий уровень</option>
          <option value="quantity">По количеству</option>
        </select>
      </div>

      {inventoryItems.length ? (
        <div className="inventory-grid">
          {inventoryItems.map((gift) => {
            const quantity = inventory.get(gift.id) || 0;
            return (
              <article className="inventory-item" key={gift.id} style={{ '--gift-color': gift.color }}>
                <div className="inventory-item-top">
                  <span className="tier-badge">УРОВЕНЬ {gift.tier}</span>
                  <span className="inventory-quantity">×{quantity}</span>
                </div>
                <div className="inventory-item-art"><span>{gift.emoji}</span></div>
                <div className="inventory-item-copy">
                  <h3>{gift.name}</h3>
                  <p>{gift.description}</p>
                </div>
                <div className="inventory-item-bottom">
                  <span>В наличии</span>
                  {gift.tier < catalog.gifts.length ? (
                    <button
                      type="button"
                      className="inventory-upgrade-button"
                      onClick={() => {
                        setSelectedGift(gift.id);
                        setActiveMode('upgrade');
                        setScreen('games');
                      }}
                    >
                      К улучшению <ArrowRight size={13} />
                    </button>
                  ) : <strong>Макс. уровень</strong>}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="inventory-empty">
          <div className="inventory-empty-icon"><Gift size={25} /></div>
          <h3>{totalItems ? 'Ничего не найдено' : 'Инвентарь пока пуст'}</h3>
          <p>{totalItems ? 'Попробуй изменить поиск или фильтр.' : 'Полученные подарки появятся здесь.'}</p>
          {totalItems === 0 && (
            <button className="primary-button" onClick={() => setScreen('shop')}>
              Открыть магазин <ArrowRight size={15} />
            </button>
          )}
          {totalItems > 0 && (
            <button className="text-button" onClick={() => {
              setInventorySearch('');
              setInventoryFilter('all');
            }}>Сбросить фильтры</button>
          )}
        </div>
      )}
    </>
  );


  const renderShop = () => (
    <><SectionHeading eyebrow="МАГАЗИН" title="Фиксированные наборы" action={<span className="stars-chip"><Star size={14} fill="currentColor" /> Telegram Stars</span>} /><div className="shop-intro"><div className="shop-icon"><ShoppingBag size={22} /></div><div><strong>Никаких сюрпризов в составе</strong><p>Каждый набор содержит заранее указанные предметы. Оплата — только через настоящий счёт Telegram Stars (XTR).</p></div></div><div className="shop-grid">{catalog.products.map((product) => <div className={`product-card ${product.accent}`} key={product.id}><div className="product-glow" /><div className="product-top"><span className="product-label">НАБОР</span><div className="product-symbol"><Gift size={20} /></div></div><h3>{product.title}</h3><p>{product.description}</p><div className="product-grants">{product.grants.map((grant) => { const gift = giftMap.get(grant.giftId); return <div className="grant-item" key={grant.giftId}><span>{gift?.emoji}</span><strong>{gift?.name}</strong><small>×{grant.quantity}</small></div>; })}</div><div className="product-bottom"><div className="star-price"><Star size={17} fill="currentColor" /><strong>{product.amount}</strong><span>Stars</span></div><button className="buy-button" disabled={busy || !tg?.initData || !tg?.openInvoice} onClick={() => purchase(product)}>{!tg?.initData ? 'Только в Telegram' : 'Купить'} <ArrowRight size={15} /></button></div></div>)}</div><div className="payment-notice"><ShieldCheck size={18} /><div><strong>Подтверждённая оплата</strong><p>Предметы выдаются только после серверного получения успешного платежа от Telegram. Кнопка оплаты и предварительная проверка не считаются оплатой. Повторные уведомления не дублируют выдачу.</p><p className="purchase-reminder">Stars имеют реальную стоимость. Покупай только с разрешения родителя или опекуна и не трать больше, чем планировал.</p></div></div><section className="section-block"><SectionHeading eyebrow="ИСТОРИЯ" title="Твои заказы" /><div className="order-list">{(profile.orders || []).length ? profile.orders.map((order) => <div className="order-row" key={order.id}><div className="order-icon"><Gift size={16} /></div><div className="order-copy"><strong>{catalog.products.find((product) => product.id === order.product_id)?.title || order.product_id}</strong><small>{dateTime(order.created_at)} · {order.id.slice(0, 8)}</small></div><span className="order-amount"><Star size={13} /> {order.amount_stars}</span><span className={`status-pill ${order.status}`}>{orderStatusLabel(order.status)}</span></div>) : <div className="empty-state"><ShoppingBag size={20} /> Здесь появятся подтверждённые заказы.</div>}</div></section></>
  );

  const renderActivity = () => <><SectionHeading eyebrow="LIVE · REAL TIME" title="Живая лента" action={<span className="live-indicator"><span className="pulse-dot" /> LIVE</span>} /><div className="activity-hero"><div className="activity-pulse"><Activity size={27} /></div><div><strong>События UPGRADER</strong><p>Новые игровые действия и подтверждённые покупки появляются здесь автоматически.</p></div><button className="icon-button" onClick={() => refreshFeed().catch((error) => showNotice(error.message, 'error'))}><RefreshCw size={17} /></button></div><div className="panel full-feed-panel">{renderFeed()}</div></>;

  const renderProfile = () => <><SectionHeading eyebrow="АККАУНТ" title="Твой профиль" /><div className="profile-hero"><div className="profile-avatar">{profile.user.first_name?.slice(0, 1)?.toUpperCase() || <UserRound size={28} />}</div><div className="profile-info"><span className="eyebrow">UPGRADER MEMBER</span><h2>{profile.user.first_name}</h2><p>{profile.user.username ? `@${profile.user.username}` : `ID ${profile.user.id}`}</p></div><div className="profile-level"><Crown size={17} /><strong>Уровень {profile.user.level}</strong></div></div><div className="stats-grid profile-stats"><StatCard icon={Coins} label="Монеты" value={money(profile.user.coins)} color="amber" /><StatCard icon={Trophy} label="Победы" value={money(profile.user.games_won)} color="cyan" /><StatCard icon={BarChart3} label="Игры" value={money(profile.user.games_played)} color="violet" /><StatCard icon={Star} label="Опыт" value={money(profile.user.xp)} color="pink" /></div><section className="section-block"><SectionHeading eyebrow="СТАТИСТИКА" title="Результаты по режимам" /><div className="mode-stats">{Object.entries(modeInfo).map(([id, mode]) => { const stat = profile.stats.find((item) => item.mode === id); return <div className="mode-stat-row" key={id}><div className={`mode-stat-icon ${mode.color}`}><mode.icon size={17} /></div><strong>{mode.title}</strong><span>{stat?.played || 0} запусков</span><span className="mode-stat-wins">{stat?.won || 0} завершено</span><b>{stat?.best_score || 0} <small>best</small></b></div>; })}</div></section><div className="profile-footnote"><ShieldCheck size={17} /><span>Профиль и прогресс хранятся в PostgreSQL. ID аккаунта: {profile.user.id}</span></div></>;

  const renderAdmin = () => <><SectionHeading eyebrow="CONTROL ROOM" title="Панель администратора" action={<span className="admin-chip"><ShieldCheck size={14} /> Admin access</span>} /><div className="admin-stats"><StatCard icon={Users} label="Пользователи" value={money(adminData?.users?.total)} detail={`${money(adminData?.users?.active_24h)} активны за 24 часа`} color="violet" /><StatCard icon={ShoppingBag} label="Заказы" value={money(adminData?.orders?.total)} detail={`${money(adminData?.orders?.paid)} оплачено`} color="cyan" /><StatCard icon={Star} label="Stars получено" value={money(adminData?.orders?.stars)} detail="Только paid-заказы" color="amber" /></div><section className="section-block"><SectionHeading eyebrow="USER MANAGEMENT" title="Поиск пользователей" /><form className="admin-search" onSubmit={searchAdminUsers}><Search size={17} /><input value={adminQuery} onChange={(event) => setAdminQuery(event.target.value)} placeholder="Telegram ID, username или имя" /><button className="primary-button" type="submit" disabled={adminBusy}>Найти</button></form><div className="admin-user-list">{adminUsers.map((user) => <div className="admin-user-row" key={user.id}><div className="admin-user-avatar">{user.first_name?.slice(0, 1) || 'U'}</div><div className="admin-user-info"><strong>{user.first_name} {user.username ? `· @${user.username}` : ''}</strong><small>ID {user.id} · LVL {user.level} · {money(user.coins)} монет</small></div><span className={`status-pill ${user.is_banned ? 'refunded' : 'paid'}`}>{user.is_banned ? 'Заблокирован' : 'Активен'}</span><div className="admin-user-actions"><button className="small-action" onClick={() => adjustCoins(user)} title="Изменить баланс"><Coins size={15} /></button><button className="small-action" onClick={() => toggleBan(user)} title={user.is_banned ? 'Разблокировать' : 'Заблокировать'}>{user.is_banned ? <Check size={15} /> : <LockKeyhole size={15} />}</button></div></div>)}</div></section><section className="section-block"><SectionHeading eyebrow="PAYMENTS & AUDIT" title="Последние заказы" /><div className="admin-orders">{adminOrders.slice(0, 30).map((order) => <div className="admin-order-row" key={order.id}><div className="order-copy"><strong>{order.first_name} · {order.product_id}</strong><small>{order.id.slice(0, 8)} · Telegram ID {order.user_id} · {dateTime(order.created_at)}</small></div><span className="order-amount"><Star size={13} /> {order.amount_stars}</span><span className={`status-pill ${order.status}`}>{orderStatusLabel(order.status)}</span>{order.status === 'paid' && <button className="small-action refund-action" onClick={() => refundOrder(order)} title="Возврат через Telegram"><ArrowDownToLine size={15} /></button>}</div>)}</div></section><section className="section-block"><SectionHeading eyebrow="TELEGRAM PAYMENT RECORDS" title="Платёжные уведомления" /><div className="admin-orders">{adminPayments.length ? adminPayments.map((payment) => <div className="admin-order-row" key={payment.id}><div className="order-copy"><strong>{payment.first_name || `Пользователь ${payment.user_id}`} · {payment.amount_stars} XTR</strong><small>{payment.note || payment.telegram_payment_charge_id} · {dateTime(payment.created_at)}</small><small className="charge-id">Charge ID: {payment.telegram_payment_charge_id}</small></div><span className={`status-pill ${payment.status}`}>{orderStatusLabel(payment.status)}</span>{payment.status === 'rejected' && <button className="small-action refund-action" onClick={() => retryRejectedRefund(payment)} title="Повторить возврат через Telegram"><RefreshCw size={15} /></button>}</div>) : <div className="empty-state">Платёжных уведомлений пока нет.</div>}</div><p className="admin-warning"><LockKeyhole size={15} /> Повторный возврат доступен только для платежа, который сервер отклонил и не зачислил в коллекцию.</p></section><section className="section-block"><SectionHeading eyebrow="LIVE AUDIT" title="Последние события" /><div className="panel">{renderFeed(adminData?.recentEvents || [])}</div></section><section className="section-block"><SectionHeading eyebrow="ADMIN LOG" title="Журнал админ-действий" /><div className="admin-orders">{(adminData?.audit || []).length ? adminData.audit.map((entry) => <div className="admin-order-row" key={entry.id}><div className="order-copy"><strong>{entry.action} · пользователь {entry.target_user_id || '—'}</strong><small>Администратор {entry.admin_user_id} · {dateTime(entry.created_at)} · {JSON.stringify(entry.details)}</small></div></div>) : <div className="empty-state">Административных действий пока нет.</div>}</div></section><p className="admin-warning"><LockKeyhole size={15} /> Админские изменения балансов и возвраты записываются в журнал аудита. Доступ определяется серверным списком ADMIN_TELEGRAM_IDS.</p></>;

  const currentTitle = navItems.find((item) => item.id === screen)?.label || 'UPGRADER';
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup"><div className="brand-mark"><Sparkles size={21} /></div><div><strong>UPGRADER</strong><span>COLLECT · PLAY · LEVEL UP</span></div></div>
        <div className="sidebar-caption">WORKSPACE</div>
        <nav className="side-nav">{navItems.map((item) => <button key={item.id} className={screen === item.id ? 'active' : ''} onClick={() => selectScreen(item.id)}><item.icon size={18} /><span>{item.label}</span>{item.id === 'activity' && <i className="nav-live-dot" />}</button>)}</nav>
        <div className="sidebar-bottom"><div className="sidebar-profile"><div className="mini-avatar">{profile.user.first_name?.slice(0, 1)?.toUpperCase()}</div><div><strong>{profile.user.first_name}</strong><span>Уровень {profile.user.level}</span></div><button className="tiny-settings" onClick={() => selectScreen('profile')}><Settings2 size={16} /></button></div><div className="sidebar-version"><span>UPGRADER BUILD 1.0</span><span>STARS · XTR</span></div></div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="mobile-brand"><div className="brand-mark"><Sparkles size={18} /></div><strong>UPGRADER</strong></div><div className="breadcrumb"><span>UPGRADER</span><ChevronRight size={14} /><strong>{currentTitle}</strong></div><div className="topbar-right"><div className="balance-chip"><Coins size={15} /><strong>{money(profile.user.coins)}</strong></div><div className="top-user"><span>{profile.user.first_name}</span><div className="mini-avatar">{profile.user.first_name?.slice(0, 1)?.toUpperCase()}</div></div></div></header>
        <div className="page-content">
          {screen === 'home' && renderHome()}
          {screen === 'games' && renderGames()}
          {screen === 'collection' && renderInventory()}
          {screen === 'shop' && renderShop()}
          {screen === 'activity' && renderActivity()}
          {screen === 'profile' && renderProfile()}
          {screen === 'admin' && (profile.isAdmin ? renderAdmin() : <div className="empty-state">Нет доступа.</div>)}
          <footer className="page-footer"><span>© UPGRADER · 2026</span><span>Прозрачная экономика · PostgreSQL · Telegram Stars</span></footer>
        </div>
      </main>

      <nav className="mobile-nav">{navItems.filter((item) => ['home', 'games', 'collection', 'shop', 'profile'].includes(item.id)).map((item) => <button key={item.id} className={screen === item.id ? 'active' : ''} onClick={() => selectScreen(item.id)}><item.icon size={19} /><span>{item.label}</span></button>)}</nav>
      {notice && <div className={`toast ${notice.type}`}><div>{notice.type === 'error' ? <X size={17} /> : notice.type === 'info' ? <Bell size={17} /> : <CheckCircle2 size={17} />}</div><span>{notice.message}</span><button onClick={() => setNotice(null)}><X size={15} /></button></div>}
    </div>
  );
}

function InfoDot() { return <span className="info-dot">i</span>; }
