// Ready-made starts for docs and boards in «Стратегія».

export const DOC_TEMPLATES: { key: string; title: string; emoji: string; html: string }[] = [
  { key: 'blank', title: 'Порожній', emoji: '📄', html: '' },
  {
    key: 'quarter', title: 'Стратегія на квартал', emoji: '🧭',
    html: `<h2>Де ми зараз</h2><ul><li><p>Виручка за минулий квартал: </p></li><li><p>Що спрацювало: </p></li><li><p>Що не спрацювало: </p></li></ul>
<h2>Куди йдемо (головна ставка кварталу)</h2><p></p>
<h2>Цілі й ключові результати</h2><ol><li><p>Ціль: </p><ul><li><p>KR: </p></li><li><p>KR: </p></li></ul></li></ol>
<h2>Що НЕ робимо цього кварталу</h2><ul><li><p></p></li></ul>
<h2>Ризики</h2><ul><li><p></p></li></ul>
<h2>Перші кроки</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>`,
  },
  {
    key: 'okr', title: 'Планування OKR', emoji: '🎯',
    html: `<h2>Ціль (якісна, надихає)</h2><p></p><h2>Ключові результати (числа, до кінця кварталу)</h2><ol><li><p>Від … до …</p></li><li><p>Від … до …</p></li><li><p>Від … до …</p></li></ol>
<h2>Ініціативи, що рухають результати</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul><h2>Як міряємо і де дані</h2><p>Таблиця: </p>`,
  },
  {
    key: 'retro', title: 'Ретроспектива', emoji: '🔁',
    html: `<h2>Що вдалося</h2><ul><li><p></p></li></ul><h2>Що заважало</h2><ul><li><p></p></li></ul><h2>Що змінюємо</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul><h2>Цифри періоду</h2><p></p>`,
  },
  {
    key: 'swot', title: 'SWOT', emoji: '🧩',
    html: `<h2>Сильні сторони</h2><ul><li><p></p></li></ul><h2>Слабкі сторони</h2><ul><li><p></p></li></ul><h2>Можливості</h2><ul><li><p></p></li></ul><h2>Загрози</h2><ul><li><p></p></li></ul><h2>Висновки</h2><p></p>`,
  },
  {
    key: 'meeting', title: 'Зустріч 1:1', emoji: '🗓️',
    html: `<h2>Порядок денний</h2><ul><li><p></p></li></ul><h2>Рішення</h2><ul><li><p></p></li></ul><h2>Хто що робить</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul><h2>Наступна зустріч</h2><p></p>`,
  },
]

// Board templates as Excalidraw element skeletons (turned into real elements
// with convertToExcalidrawElements when the board is created)
export type Skeleton = Record<string, unknown>

const STICKY = ['#fff3bf', '#d3f9d8', '#d0ebff', '#ffd8e8', '#e5dbff', '#ffe8cc']
// Text colour is set explicitly: a label otherwise takes the container's
// (transparent) outline colour and becomes invisible. Font 2 = a plain sans
// with Cyrillic; roughness 0 = clean edges, like paper stickies.
const FONT = 2
export const sticky = (x: number, y: number, text: string, color = STICKY[0], w = 200, h = 140): Skeleton => ({
  type: 'rectangle', x, y, width: w, height: h, backgroundColor: color, fillStyle: 'solid', strokeColor: 'transparent', roughness: 0,
  roundness: { type: 3 }, label: { text, fontSize: 18, fontFamily: FONT, strokeColor: '#1e1e1e', textAlign: 'left', verticalAlign: 'top' },
})
const title = (x: number, y: number, text: string, size = 36): Skeleton => ({ type: 'text', x, y, text, fontSize: size, fontFamily: FONT, strokeColor: '#1e1e1e' })
const zone = (x: number, y: number, w: number, h: number, name: string, color: string): Skeleton[] => [
  { type: 'rectangle', x, y, width: w, height: h, backgroundColor: color, fillStyle: 'solid', strokeColor: '#ced4da', roughness: 0, roundness: { type: 3 }, opacity: 60 },
  title(x + 24, y + 20, name, 28),
]

export const BOARD_TEMPLATES: { key: string; title: string; hint: string; build: () => Skeleton[] }[] = [
  { key: 'blank', title: 'Порожня дошка', hint: 'Малюй, пиши, стікери', build: () => [] },
  {
    key: 'brainstorm', title: 'Брейншторм', hint: 'Питання в центрі, ідеї навколо',
    build: () => [
      { type: 'ellipse', x: 380, y: 260, width: 320, height: 160, backgroundColor: '#1e1e1e', fillStyle: 'solid', strokeColor: '#1e1e1e', roughness: 0, label: { text: 'Питання / ціль', fontSize: 24, fontFamily: FONT, strokeColor: '#ffffff' } },
      sticky(60, 60, 'Ідея…', STICKY[0]), sticky(400, 20, 'Ідея…', STICKY[1]), sticky(760, 60, 'Ідея…', STICKY[2]),
      sticky(60, 480, 'Ідея…', STICKY[3]), sticky(400, 520, 'Ідея…', STICKY[4]), sticky(760, 480, 'Ідея…', STICKY[5]),
    ],
  },
  {
    key: 'swot', title: 'SWOT', hint: 'Сильні, слабкі, можливості, загрози',
    build: () => [
      title(0, -70, 'SWOT', 40),
      ...zone(0, 0, 520, 380, 'Сильні сторони', '#d3f9d8'), ...zone(540, 0, 520, 380, 'Слабкі сторони', '#ffe3e3'),
      ...zone(0, 400, 520, 380, 'Можливості', '#d0ebff'), ...zone(540, 400, 520, 380, 'Загрози', '#fff3bf'),
    ],
  },
  {
    key: 'retro', title: 'Ретро', hint: 'Добре / погано / що змінюємо',
    build: () => [
      title(0, -70, 'Ретроспектива', 40),
      ...zone(0, 0, 360, 620, '👍 Добре', '#d3f9d8'), ...zone(380, 0, 360, 620, '👎 Заважало', '#ffe3e3'), ...zone(760, 0, 360, 620, '🔁 Змінюємо', '#d0ebff'),
    ],
  },
  {
    key: 'roadmap', title: 'Роадмап', hint: 'Зараз / далі / пізніше',
    build: () => [
      title(0, -70, 'Роадмап', 40),
      ...zone(0, 0, 380, 640, 'Зараз (цей місяць)', '#ffe8cc'), ...zone(400, 0, 380, 640, 'Далі (квартал)', '#e5dbff'), ...zone(800, 0, 380, 640, 'Пізніше', '#f1f3f5'),
      sticky(24, 90, 'Що робимо…', STICKY[0], 330, 110), sticky(424, 90, 'Що робимо…', STICKY[4], 330, 110), sticky(824, 90, 'Що робимо…', STICKY[2], 330, 110),
    ],
  },
  {
    key: 'okr', title: 'OKR-дерево', hint: 'Мета → цілі → ключові результати',
    build: () => [
      { type: 'rectangle', x: 380, y: 0, width: 360, height: 90, backgroundColor: '#1e1e1e', fillStyle: 'solid', strokeColor: '#1e1e1e', roughness: 0, roundness: { type: 3 }, label: { text: 'Мета року', fontSize: 24, fontFamily: FONT, strokeColor: '#ffffff' } },
      sticky(0, 200, 'Ціль 1', STICKY[2], 320, 100), sticky(400, 200, 'Ціль 2', STICKY[2], 320, 100), sticky(800, 200, 'Ціль 3', STICKY[2], 320, 100),
      sticky(0, 360, 'KR…', STICKY[0], 150, 100), sticky(170, 360, 'KR…', STICKY[0], 150, 100),
      sticky(400, 360, 'KR…', STICKY[0], 150, 100), sticky(570, 360, 'KR…', STICKY[0], 150, 100),
      sticky(800, 360, 'KR…', STICKY[0], 150, 100), sticky(970, 360, 'KR…', STICKY[0], 150, 100),
    ],
  },
]

export const STICKY_COLORS = STICKY
