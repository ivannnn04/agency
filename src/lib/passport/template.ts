import type { PNode } from './merge'

// The starting passport of every project: the structure of the Notion template
// (brief, phases, objectives, scope, responsibilities, sitemap, Figma,
// process, timeline, questions). `hint` is grey text shown to the team in an
// empty field; the client never sees it. Block ids are fixed, so two people
// opening a new passport at the same time start from the same blocks.

export type PassportLang = 'en' | 'uk'

export function buildTemplate(lang: PassportLang): PNode {
  const t = (en: string, uk: string) => (lang === 'uk' ? uk : en)
  let n = 0
  const id = () => `t${++n}`
  const text = (s: string, bold = false): PNode => ({ type: 'text', text: s, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
  const p = (s = '', hint?: string): PNode => ({ type: 'paragraph', attrs: { id: id(), ...(hint ? { hint } : {}) }, ...(s ? { content: [text(s)] } : {}) })
  const label = (s: string): PNode => ({ type: 'heading', attrs: { id: id(), level: 3 }, content: [text(s)] })
  const h = (s: string): PNode => ({ type: 'heading', attrs: { id: id(), level: 2 }, content: [text(s)] })
  const field = (s: string, hint: string): PNode[] => [label(s), p('', hint)]
  const list = (items: (string | { hint: string })[], type: 'bulletList' | 'orderedList' = 'bulletList'): PNode => ({
    type, attrs: { id: id() },
    content: items.map(i => ({ type: 'listItem', attrs: { id: id() }, content: [typeof i === 'string' ? p(i) : p('', i.hint)] })),
  })
  const hr = (): PNode => ({ type: 'horizontalRule', attrs: { id: id() } })
  const cols = (layout: string, ...columns: PNode[][]): PNode => ({
    type: 'columns', attrs: { id: id(), layout },
    content: columns.map(content => ({ type: 'column', attrs: { id: id() }, content })),
  })
  const embed = (hint: string): PNode => ({ type: 'embed', attrs: { id: id(), url: null, hint } })
  const nameHint = t('who is responsible', 'хто відповідає')

  return {
    type: 'doc',
    content: [
      {
        type: 'callout', attrs: { id: id(), icon: '👋', tone: 'plain' },
        content: [
          { type: 'paragraph', attrs: { id: id() }, content: [text(t('Welcome to your project passport', 'Вітаємо в паспорті вашого проєкту'), true)] },
          p(t('This document is a foundation for aligning expectations, outlining the project scope, and keeping the collaboration between your team and Gudrix seamless.',
            'Цей документ допомагає узгодити очікування, описати обсяг проєкту і зробити співпрацю вашої команди з Gudrix зручною.')),
        ],
      },

      h(t('Brief project overview', 'Короткий огляд проєкту')),
      cols('2-3',
        [embed(t('The brief: a link (Google Docs, Drive) or a file', 'Бриф: посилання (Google Docs, Drive) або файл')), p('', t('Notes on the brief', 'Нотатки до брифу'))],
        [
          ...field(t('Website goals', 'Цілі сайту'), t('What the website is for and what a visitor should do on it', 'Для чого сайт і що на ньому має зробити відвідувач')),
          ...field(t('Brand tone', 'Тон бренду'), t('How the brand speaks', 'Як говорить бренд')),
          ...field(t('Business and user goals', 'Цілі бізнесу і користувачів'), t('What the business gets, what the user gets', 'Що отримує бізнес, що отримує користувач')),
          ...field(t('Brand guidelines', 'Брендгайд'), t('Style, colours, references', 'Стиль, кольори, референси')),
          ...field(t('Design request', 'Побажання до дизайну'), t('What must be in the design', 'Що має бути в дизайні')),
          label(t('Tech stack', 'Технології')),
          list([{ hint: t('Sitemap: Relume', 'Карта сайту: Relume') }, { hint: t('Wireframes and design: Figma', 'Вайрфрейми і дизайн: Figma') }, { hint: t('Development: Webflow, Next.js…', 'Розробка: Webflow, Next.js…') }]),
          ...field(t('Background', 'Передісторія'), t('What the client has now: website, social media, sales', 'Що є в клієнта зараз: сайт, соцмережі, продажі')),
          label(t('Audience', 'Аудиторія')),
          list([{ hint: t('Who it is for', 'Для кого') }]),
          ...field(t('Values and goals', 'Цінності й цілі'), t('What matters to the client', 'Що важливо клієнту')),
          ...field(t('Deadline', 'Дедлайн'), t('Date', 'Дата')),
          label(t('Competitors', 'Конкуренти')),
          list([{ hint: t('Link and what we like or dislike', 'Посилання і що подобається чи ні') }]),
        ]),
      hr(),

      cols('2-3',
        [
          label(t('Phases and milestones', 'Етапи і віхи')),
          list([
            t('Project starts: upon agreement and payment confirmation', 'Старт проєкту: після погодження і підтвердження оплати'),
            { hint: t('Research and preparation: how long', 'Дослідження і підготовка: скільки триває') },
            { hint: t('Design: concepts, wireframes, desktop and mobile', 'Дизайн: концепти, вайрфрейми, десктоп і мобільний') },
            { hint: t('Development', 'Розробка') },
          ]),
        ],
        [
          label(t('Objectives and requirements', 'Цілі й вимоги')),
          list([
            t('Built on a scalable and flexible framework', 'Масштабована і гнучка основа'),
            t('Optimized for performance: fast load times, efficient asset handling', 'Швидке завантаження і легкі файли'),
            t('SEO-friendly structure: metadata, clean URLs, structured data', 'Структура для SEO: метадані, чисті URL, структуровані дані'),
            t('Accessible and inclusive', 'Доступність для всіх користувачів'),
            t('Cross-browser compatibility: Chrome, Safari, Firefox, Edge', 'Робота в Chrome, Safari, Firefox, Edge'),
            t('Modular components for easy updates and content management', 'Модульні компоненти, які легко оновлювати'),
            t('Secure and GDPR-compliant: data protection, cookie policies', 'Безпека і GDPR: захист даних, політика cookie'),
          ]),
        ]),
      cols('2-3',
        [
          label(t('Scope of work', 'Обсяг робіт')),
          list([
            t('Discovery', 'Discovery'), t('Wireframing and design', 'Вайрфрейми і дизайн'), t('Development', 'Розробка'),
            t('SEO', 'SEO'), t('Integrations and domain connection', 'Інтеграції і підключення домену'),
          ]),
        ],
        [
          label(t('Responsibilities', 'Відповідальні')),
          list([
            { hint: `${t('Management', 'Менеджмент')}: ${nameHint}` }, { hint: `${t('Copywriting', 'Тексти')}: ${nameHint}` },
            { hint: `${t('Wireframing and design', 'Вайрфрейми і дизайн')}: ${nameHint}` }, { hint: `${t('Development', 'Розробка')}: ${nameHint}` },
            t('Brief and input information: client', 'Бриф і вхідна інформація: клієнт'),
            t('Logo and brand images: client', 'Логотип і зображення бренду: клієнт'),
          ]),
        ]),
      hr(),

      h(t('Sitemap', 'Карта сайту')),
      cols('2-3',
        [embed(t('Sitemap: Relume, Figma or Miro link', 'Карта сайту: посилання на Relume, Figma або Miro'))],
        [list([{ hint: t('Home', 'Головна') }, { hint: t('About the product', 'Про продукт') }, { hint: t('Cases', 'Кейси') }, { hint: t('Contacts', 'Контакти') }], 'orderedList')]),
      hr(),

      h('Figma'),
      embed(t('Figma link', 'Посилання на Figma')),
      hr(),

      h(t('Process', 'Процес')),
      cols('1-1',
        [...field(t('Phases', 'Етапи'), t('How the work goes, step by step', 'Як іде робота, крок за кроком'))],
        [...field(t('Communication and collaboration', 'Комунікація і співпраця'), t('Chat, calls, how often we report', 'Чат, дзвінки, як часто звітуємо'))]),
      cols('1-1',
        [...field(t('Timeline and milestones', 'Терміни і віхи'), t('Key dates', 'Ключові дати'))],
        [...field(t('Deliverables and quality assurance', 'Результати і контроль якості'), t('What the client receives and how we check it', 'Що отримує клієнт і як ми це перевіряємо'))]),
      hr(),

      h(t('Timeline', 'Таймлайн')),
      { type: 'programme', attrs: { id: id() } },
      hr(),

      h(t('FAQs and further clarifications', 'Питання й уточнення')),
      cols('1-1',
        [...field(t('For any questions or to discuss specific requirements', 'З питань або щоб обговорити вимоги'), t('Contact person, chat, email', 'Контактна особа, чат, пошта'))],
        [...field(t('Next steps', 'Наступні кроки'), t('What happens next and what we need from the client', 'Що далі і що потрібно від клієнта'))]),
      p(),
    ],
  }
}

export const defaultTitle = (lang: PassportLang, project: string) => `${lang === 'uk' ? 'Паспорт проєкту' : 'Project passport'}: ${project}`
