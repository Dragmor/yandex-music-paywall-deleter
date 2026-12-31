(() => {
  'use strict';

  // =====================================================================
  // Yandex Music Paywall Remover
  //
  // Вся «живая» настройка — в CONFIG ниже. Селекторы собраны по
  // СЕМАНТИЧЕСКИМ префиксам классов (AdContainer_, TopSectionRU_,
  // VirtualScroll_scroller, ...), а не по хэш-id: Yandex при каждой
  // загрузке пересобирает id и хэши (_r_6b_ → _r_3g_ → _r_7j_,
  // kr523, 2mlxb...), поэтому точные селекторы живут одну загрузку.
  // =====================================================================
  const CONFIG = {
    scanDurationMs: 15000, // окно агрессивного сканирования после открытия
    scanIntervalMs: 500,  // период сканирования
    // Рекламные и кросс-промо блоки
    adSelectors: [
      '[class*="AdContainer_"]',                // рекламные слоты (метка «Реклама»)
      '[class*="AdvertBanner_"]',               // ВСЕ рекламные баннеры: TopAdvertBanner_ (верх) + SideAdvertBanner_ (боковой)
      '[class*="NavbarDesktopPlusBar_"]',       // сайдбар-промо «Яндекс Плюс»
      '[class*="TopSectionRU_"]',               // баннер «Все развлечения в одной мультиподписке»
      '[class*="KinopoiskSectionDesktop_"]',    // кросс-промо «Фильмы и сериалы на Кинопоиске»
      '[class*="BooksSectionDesktop_"]',        // кросс-промо «Книги и подкасты»
      '[class*="PlusSectionDesktop_"]',         // кросс-промо «Яндекс Плюс»
      '[class*="OtherServicesSectionDesktop_"]',// кросс-промо «Другие сервисы»
    ],
    // Текстовые маркеры промо-диалога: чтобы НЕ вырезать полноэкранный
    // плеер (он тоже использует класс _root_size_fullscreen_)
    promoDialogText: /мультиподписк|30 дней бесплатно|яндекс\s*плюс/i,
    // Оверрайт пунктов меню: 5-й («Детям» → /kids, «фигня») и 6-й
    // («Коллекция» — битая ссылка без href) открывают каталог
    navOverride: {
      selectors: [
        '[class*="NavbarDesktop_scrollableContainer"] ol > li:nth-child(5)',
        '[class*="NavbarDesktop_scrollableContainer"] ol > li:nth-child(6)',
        '[class*="NavbarDesktop_"] nav > ol > li:nth-child(5)',
        '[class*="NavbarDesktop_"] nav > ol > li:nth-child(6)',
      ],
      url: 'https://music.yandex.ru/collection',
    },
  };

  // ---------------------------------------------------------------------
  // 1. Промо-диалог (Root fullscreen) и затемняющий слой
  // ---------------------------------------------------------------------
  function removeDialogs() {
    let n = 0;

    document.querySelectorAll('[class*="_root_size_fullscreen_"]').forEach((el) => {
      if (CONFIG.promoDialogText.test((el.innerText || '').toLowerCase())) {
        el.remove();
        n++;
      }
    });

    document.querySelectorAll('[class*="_overlay_"]').forEach((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if ((s.position === 'fixed' || s.position === 'absolute') &&
          r.width > innerWidth * 0.5 && r.height > innerHeight * 0.5) {
        el.remove();
        n++;
      }
    });

    return n;
  }

  // ---------------------------------------------------------------------
  // 2. Рекламные и промо-секции
  // ---------------------------------------------------------------------
  function removeAds() {
    let n = 0;
    for (const sel of CONFIG.adSelectors) {
      document.querySelectorAll(sel).forEach((el) => {
        el.remove();
        n++;
      });
    }
    return n;
  }

  // ---------------------------------------------------------------------
  // 3. Wheel-прокси.
  // При открытии промо-диалога приложение регистрирует «scroll lock»:
  // слушатель колёсика, который глотает прокрутку. Мы вырезаем ноду из
  // DOM, но React «думает», что диалог ещё открыт, — лок остаётся,
  // и колёсико на плейлисте перестаёт работать. Прокси перехватывает
  // wheel на стадии capture и сам скроллит ближайший к курсору
  // скроллируемый контейнер (обычно это VirtualScroll-контейнер
  // плейлиста).
  // ---------------------------------------------------------------------
  let proxyInstalled = false;
  function installWheelProxy() {
    if (proxyInstalled) return;
    proxyInstalled = true;
    document.addEventListener('wheel', (e) => {
      let node = e.target instanceof Element ? e.target : null;
      while (node && node !== document) {
        if (node instanceof HTMLElement) {
          const st = getComputedStyle(node);
          if ((st.overflowY === 'auto' || st.overflowY === 'scroll') &&
              node.scrollHeight > node.clientHeight) {
            node.scrollTop += e.deltaY;
            if (e.deltaX) node.scrollLeft += e.deltaX;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
        node = node.parentNode;
      }
      const scroller = document.querySelector('[class*="VirtualScroll_scroller"]');
      if (scroller && scroller.scrollHeight > scroller.clientHeight) {
        scroller.scrollTop += e.deltaY;
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true, passive: false });
  }

  // ---------------------------------------------------------------------
  // 4. Страховка: сброс CSS/inert-замков прокрутки
  // ---------------------------------------------------------------------
  function unlockScroll() {
    [document.body, document.documentElement].forEach((el) => {
      if (el.style.overflow) el.style.overflow = '';
      if (el.style.overflowY) el.style.overflowY = '';
    });
    document.querySelectorAll('[inert]').forEach((el) => el.removeAttribute('inert'));
  }

  function strip() {
    const dlg = removeDialogs();
    const ads = removeAds();
    unlockScroll();
    if (dlg > 0 && !proxyInstalled) installWheelProxy();
    if (dlg + ads > 0) {
      console.log(`[paywall-remover] удалено: диалогов=${dlg}, рекламных блоков=${ads}`);
    }
  }

  // ---------------------------------------------------------------------
  // 5. Оверрайт меню: клики по 5-му (и 6-му) пункту левого меню
  //    перехватываются на стадии capture ДО обработчиков React,
  //    и вместо «фигни» идёт полный переход на /collection.
  // ---------------------------------------------------------------------
  function installNavOverride() {
    document.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || !t.closest) return;
      for (const sel of CONFIG.navOverride.selectors) {
        const li = t.closest(sel);
        if (!li) continue;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        console.log('[paywall-remover] nav override:', (li.innerText || '').trim().slice(0, 30), '->', CONFIG.navOverride.url);
        window.location.href = CONFIG.navOverride.url;
        return;
      }
    }, { capture: true });
  }

  console.log('[paywall-remover] v6 active, url:', location.href);

  // Первая чистка сразу (диалог может отрендериться и через секунду после
  // загрузки — за это отвечают сканер и observer ниже).
  strip();

  // Перехват кликов по меню (однократно — слушатель сам живёт всю жизнь)
  installNavOverride();

  // Ловим всё, что до-рендерится (в т.ч. после 15-секундного окна)
  const observer = new MutationObserver((mutations) => {
    if ([...mutations].some((m) => m.addedNodes && [...m.addedNodes].some((nd) => nd.nodeType === 1))) {
      strip();
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // Агрессивное сканирование первые 15 секунд после открытия
  const deadline = performance.now() + CONFIG.scanDurationMs;
  const timer = setInterval(() => {
    strip();
    if (performance.now() >= deadline) {
      clearInterval(timer);
      console.log('[paywall-remover] окно сканирования 15с завершено, дальше работает MutationObserver');
    }
  }, CONFIG.scanIntervalMs);
})();
