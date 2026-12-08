export const GIFTS = [
  { id: 'spark', name: 'Искра', tier: 1, emoji: '✨', color: '#f4c76b', description: 'Маленькая искра большого пути.' },
  { id: 'leaf', name: 'Лист', tier: 2, emoji: '🍃', color: '#85d6a4', description: 'Первый рост коллекции.' },
  { id: 'moon', name: 'Луна', tier: 3, emoji: '🌙', color: '#aeb8ff', description: 'Тихое сияние ночи.' },
  { id: 'gem', name: 'Кристалл', tier: 4, emoji: '💎', color: '#78d9e8', description: 'Чистая грань прогресса.' },
  { id: 'rocket', name: 'Ракета', tier: 5, emoji: '🚀', color: '#ff9878', description: 'Новый уровень скорости.' },
  { id: 'crown', name: 'Корона', tier: 6, emoji: '👑', color: '#f2b85b', description: 'Знак собранной коллекции.' },
  { id: 'comet', name: 'Комета', tier: 7, emoji: '☄️', color: '#fa8bc0', description: 'След яркого открытия.' },
  { id: 'portal', name: 'Портал', tier: 8, emoji: '🌀', color: '#ae8df4', description: 'Переход к редким находкам.' },
  { id: 'dragon', name: 'Дракон', tier: 9, emoji: '🐉', color: '#f17872', description: 'Символ силы и мастерства.' },
  { id: 'phoenix', name: 'Феникс', tier: 10, emoji: '🔥', color: '#ffad66', description: 'Новая глава коллекции.' },
  { id: 'galaxy', name: 'Галактика', tier: 11, emoji: '🌌', color: '#a78bfa', description: 'Вершина коллекции UPGRADER.' },
];

// Every product grants a fixed, disclosed set of items. There are no random drops.
export const STORE_PRODUCTS = [
  {
    id: 'spark_bundle',
    title: 'Набор «Искра»',
    description: '3 подарка «Искра» — фиксированный состав.',
    amount: 15,
    grants: [{ giftId: 'spark', quantity: 3 }],
    accent: 'gold',
  },
  {
    id: 'moon_bundle',
    title: 'Набор «Лунный»',
    description: '1 «Луна» и 2 «Листа» — фиксированный состав.',
    amount: 35,
    grants: [{ giftId: 'moon', quantity: 1 }, { giftId: 'leaf', quantity: 2 }],
    accent: 'violet',
  },
  {
    id: 'royal_bundle',
    title: 'Набор «Королевский»',
    description: '1 «Корона» и 2 «Кристалла» — фиксированный состав.',
    amount: 65,
    grants: [{ giftId: 'crown', quantity: 1 }, { giftId: 'gem', quantity: 2 }],
    accent: 'blue',
  },
];

export const QUIZ_QUESTIONS = [
  { id: 'q1', question: 'Какая планета известна как Красная планета?', options: ['Венера', 'Марс', 'Юпитер', 'Меркурий'], answer: 1, explanation: 'Марс выглядит красноватым из-за оксидов железа на поверхности.' },
  { id: 'q2', question: 'Сколько сторон у шестиугольника?', options: ['Пять', 'Шесть', 'Семь', 'Восемь'], answer: 1, explanation: 'У шестиугольника шесть сторон.' },
  { id: 'q3', question: 'Какой океан самый большой?', options: ['Атлантический', 'Индийский', 'Тихий', 'Северный Ледовитый'], answer: 2, explanation: 'Тихий океан — самый большой по площади.' },
  { id: 'q4', question: 'Как называется процесс, при котором растения используют свет для создания питательных веществ?', options: ['Испарение', 'Фотосинтез', 'Конденсация', 'Диффузия'], answer: 1, explanation: 'При фотосинтезе растения используют энергию света.' },
  { id: 'q5', question: 'Какое число является простым?', options: ['21', '27', '29', '33'], answer: 2, explanation: '29 делится без остатка только на 1 и на само себя.' },
  { id: 'q6', question: 'В каком году была опубликована первая версия языка Python?', options: ['1989', '1991', '1995', '2001'], answer: 1, explanation: 'Первая публичная версия Python вышла в 1991 году.' },
  { id: 'q7', question: 'Какой газ растения поглощают из атмосферы при фотосинтезе?', options: ['Кислород', 'Азот', 'Углекислый газ', 'Гелий'], answer: 2, explanation: 'Для фотосинтеза растения используют углекислый газ.' },
  { id: 'q8', question: 'Сколько минут в двух часах?', options: ['90', '100', '120', '180'], answer: 2, explanation: 'В одном часе 60 минут, значит в двух — 120.' },
  { id: 'q9', question: 'Какой инструмент измеряет атмосферное давление?', options: ['Термометр', 'Барометр', 'Гигрометр', 'Спидометр'], answer: 1, explanation: 'Барометр предназначен для измерения атмосферного давления.' },
  { id: 'q10', question: 'Какой из этих форматов обычно используют для структурированных данных?', options: ['JSON', 'MP3', 'JPEG', 'WAV'], answer: 0, explanation: 'JSON — текстовый формат обмена структурированными данными.' },
  { id: 'q11', question: 'Как называется число, которое показывает, сколько раз число умножается само на себя?', options: ['Основание', 'Показатель степени', 'Делитель', 'Модуль'], answer: 1, explanation: 'Показатель степени задаёт количество множителей.' },
  { id: 'q12', question: 'Какой материк самый большой по площади?', options: ['Африка', 'Европа', 'Азия', 'Южная Америка'], answer: 2, explanation: 'Азия — крупнейший материк по площади.' },
];

export function getGift(giftId) {
  return GIFTS.find((gift) => gift.id === giftId) ?? null;
}

export function getStoreProduct(productId) {
  return STORE_PRODUCTS.find((product) => product.id === productId) ?? null;
}

export function getPublicQuestion(questionId) {
  const question = QUIZ_QUESTIONS.find((item) => item.id === questionId);
  if (!question) return null;
  return { id: question.id, question: question.question, options: question.options };
}
