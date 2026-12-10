(() => {
  'use strict';

  const API = '/api';
  const view = document.getElementById('view');
  const modalBackdrop = document.getElementById('modalBackdrop');
  const modalContent = document.getElementById('modalContent');
  const toast = document.getElementById('toast');
  const STORE = { compare: 'autoselect_compare_v2' };

  const state = {
    route: 'home', user: null, favorites: new Set(), compare: readCompare(),
    filters: {}, sort: 'newest', activeCarId: null, activeCar: null,
    currentPhoto: null, adminStatus: 'pending', adminPage: 1, adminPageSize: 24, editingId: null,
    catalog: [], myListings: [], inquiries: [], pendingIntent: null, catalogPage: 1, catalogPageSize: 24
  };

  function readCompare() {
    try { const parsed = JSON.parse(localStorage.getItem(STORE.compare) || '[]'); return Array.isArray(parsed) ? parsed.slice(0,4).map(Number) : []; }
    catch { return []; }
  }
  function saveCompare() { localStorage.setItem(STORE.compare, JSON.stringify(state.compare)); updateHeader(); }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  }
  function money(value) { return new Intl.NumberFormat('ru-RU').format(Number(value) || 0) + ' ₽'; }
  function number(value) { return new Intl.NumberFormat('ru-RU').format(Number(value) || 0); }
  function humanDate(value) {
    if (!value) return '';
    const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('Z') ? '' : 'Z'));
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('ru-RU');
  }
  function notify(message, type = 'normal') {
    toast.textContent = message;
    toast.dataset.type = type;
    toast.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => toast.classList.remove('show'), 3000);
  }
  async function api(path, options = {}) {
    const init = { credentials: 'same-origin', ...options, headers: { ...(options.headers || {}) } };
    if (init.body && !(init.body instanceof FormData) && typeof init.body !== 'string') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(init.body);
    }
    const response = await fetch(API + path, init);
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : {};
    if (!response.ok) {
      const error = new Error(data.error || `Ошибка запроса (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function showLoading(text = 'Загрузка…') {
    view.innerHTML = `<div class="loading-state"><span class="spinner"></span><p>${escapeHtml(text)}</p></div>`;
  }
  function updateHeader() {
    document.getElementById('compareCount').textContent = state.compare.length;
    document.getElementById('favoriteCount').textContent = state.favorites.size;
    document.getElementById('loginButton').textContent = state.user ? (state.user.name.split(' ')[0] || 'Профиль') : 'Войти';
    document.getElementById('profileNav').classList.toggle('hidden', !state.user);
    document.getElementById('adminNav').classList.toggle('hidden', !state.user || state.user.role !== 'admin');
  }
  function setUser(user) {
    state.user = user || null;
    updateHeader();
  }
  function carArt(car, compact = false) {
    const isSuv = String(car.body || '').toLowerCase().includes('кроссовер');
    const isHatch = String(car.body || '').toLowerCase().includes('хэтч');
    const path = isSuv
      ? 'M35 126 L55 87 Q59 78 75 75 L126 72 L160 43 Q166 38 179 38 L243 41 Q256 43 265 58 L288 86 L315 94 Q329 99 332 116 L330 134 L28 134 Z'
      : isHatch
        ? 'M37 124 L56 91 Q62 81 79 78 L129 74 L164 49 Q171 43 183 43 L232 45 Q247 47 258 62 L284 88 L312 95 Q325 99 329 116 L327 134 L31 134 Z'
        : 'M35 124 L57 93 Q63 83 81 80 L127 76 L168 47 Q176 42 189 42 L243 46 Q257 48 267 63 L289 89 L316 96 Q329 100 331 116 L328 134 L30 134 Z';
    const color = ['Белый','#aeb9c7'].includes(car.color) ? '#aab6c5' : car.color === 'Черный' ? '#3d4d62' : car.color === 'Красный' ? '#a96f77' : car.color === 'Синий' ? '#6c89b2' : '#879bb3';
    return `<svg viewBox="0 0 360 180" role="img" aria-label="Иллюстрация автомобиля" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="181" cy="143" rx="145" ry="14" fill="#d5deea"/>
      <path d="${path}" fill="${color}" stroke="#62758e" stroke-width="3" stroke-linejoin="round"/>
      <path d="M139 75 L173 50 Q180 46 190 47 L235 50 Q245 52 251 62 L267 84 L117 84 Z" fill="#dce7f2" stroke="#71849b" stroke-width="2"/>
      <path d="M182 49 L177 83 M249 63 L265 84" stroke="#71849b" stroke-width="2" fill="none"/>
      <path d="M40 118 Q181 123 325 118" stroke="#526a85" stroke-width="3" fill="none"/>
      <circle cx="94" cy="132" r="23" fill="#26364b"/><circle cx="94" cy="132" r="11" fill="#c6d1de"/>
      <circle cx="276" cy="132" r="23" fill="#26364b"/><circle cx="276" cy="132" r="11" fill="#c6d1de"/>
      <path d="M42 111 L54 108 M318 107 L326 111" stroke="#f7fafc" stroke-width="5" stroke-linecap="round"/>
    </svg>`;
  }
  function carImage(car, cssClass = '') {
    if (car.photo) return `<img class="${cssClass}" src="${escapeHtml(car.photo)}" alt="${escapeHtml(car.brand)} ${escapeHtml(car.model)}" loading="lazy">`;
    return `<div class="${cssClass || 'car-art'}">${carArt(car)}</div>`;
  }
  function isFavorite(id) { return state.favorites.has(Number(id)); }
  function isCompared(id) { return state.compare.includes(Number(id)); }
  function carCard(car) {
    const favorite = isFavorite(car.id);
    const compared = isCompared(car.id);
    const photo = car.photo
      ? `<img src="${escapeHtml(car.photo)}" alt="${escapeHtml(car.brand)} ${escapeHtml(car.model)}" loading="lazy">`
      : carArt(car);
    return `<article class="car-card">
      <div class="car-art" data-action="detail" data-id="${car.id}">${photo}</div>
      <div class="card-body">
        <div class="card-topline"><div><h3 class="car-title" data-action="detail" data-id="${car.id}">${escapeHtml(car.brand)} ${escapeHtml(car.model)}, ${car.year}</h3>
          <div class="car-meta"><span>${number(car.mileage)} км</span><span>·</span><span>${escapeHtml(car.transmission)}</span><span>·</span><span>${escapeHtml(car.fuel)}</span></div></div>
          <button class="icon-btn ${favorite ? 'active' : ''}" data-action="favorite" data-id="${car.id}" aria-label="${favorite ? 'Убрать из избранного' : 'В избранное'}">${favorite ? '♥' : '♡'}</button></div>
        <div class="price">${money(car.price)}</div>
        <div class="card-meta-line">${escapeHtml(car.engine)} · ${escapeHtml(car.body || 'Кузов не указан')}</div>
        <div class="card-actions"><button class="btn small secondary" data-action="detail" data-id="${car.id}">Подробнее</button>
          <button class="btn small ${compared ? 'secondary' : 'ghost'}" data-action="compare" data-id="${car.id}">${compared ? 'В сравнении' : 'Сравнить'}</button></div>
      </div></article>`;
  }
  function statusLabel(status) {
    const map = { active:'Опубликовано', pending:'На модерации', rejected:'Отклонено', sold:'Продано', archived:'В архиве' };
    return `<span class="status-pill ${escapeHtml(status)}">${map[status] || escapeHtml(status)}</span>`;
  }
  function emptyState(icon, title, text, route = 'catalog', button = 'Перейти в каталог') {
    return `<div class="empty-state"><div class="empty-icon">${icon}</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p><button class="btn" data-route="${route}">${escapeHtml(button)}</button></div>`;
  }
  function brandOptions(selected = '') {
    const brands = ['Audi','BMW','Chery','Ford','Geely','Haval','Honda','Hyundai','Kia','Lada','Mazda','Mercedes-Benz','Mitsubishi','Nissan','Renault','Skoda','Toyota','Volkswagen'];
    return `<option value="">Любая</option>${brands.map(b => `<option value="${b}" ${selected === b ? 'selected' : ''}>${b}</option>`).join('')}`;
  }
  function searchFields(prefix = 'home', filters = {}) {
    return `<div class="fields-grid">
      <div class="field"><label for="${prefix}Brand">Марка</label><select id="${prefix}Brand" name="brand">${brandOptions(filters.brand || '')}</select></div>
      <div class="field"><label for="${prefix}Model">Модель</label><input id="${prefix}Model" name="model" value="${escapeHtml(filters.model || '')}" placeholder="Например, Camry"></div>
      <div class="field"><label for="${prefix}PriceMin">Цена от, ₽</label><input id="${prefix}PriceMin" name="priceMin" type="number" min="0" value="${escapeHtml(filters.priceMin || '')}" placeholder="500 000"></div>
      <div class="field"><label for="${prefix}PriceMax">Цена до, ₽</label><input id="${prefix}PriceMax" name="priceMax" type="number" min="0" value="${escapeHtml(filters.priceMax || '')}" placeholder="3 000 000"></div>
      <div class="field"><label for="${prefix}YearMin">Год от</label><input id="${prefix}YearMin" name="yearMin" type="number" min="1950" max="2100" value="${escapeHtml(filters.yearMin || '')}" placeholder="2018"></div>
      <div class="field"><label for="${prefix}MileageMax">Пробег до, км</label><input id="${prefix}MileageMax" name="mileageMax" type="number" min="0" value="${escapeHtml(filters.mileageMax || '')}" placeholder="100 000"></div>
    </div>`;
  }

  async function renderHome() {
    state.route = 'home';
    showLoading('Подбираем популярные автомобили…');
    try {
      const { items, total } = await api('/listings?sort=priceAsc&limit=3');
      state.catalog = items;
      const popular = items.slice(0,3);
      view.innerHTML = `<section class="hero"><div class="hero-copy"><div class="eyebrow">Поиск автомобиля без лишних сложностей</div>
        <h1>Подберите автомобиль,<br><span>который подходит именно вам</span></h1>
        <p class="lead">Сравнивайте предложения, изучайте характеристики и сохраняйте подходящие автомобили в одном месте.</p></div>
        <form class="search-panel" id="homeSearch"><h3 class="panel-title">Быстрый подбор</h3>${searchFields('home')}
          <div class="search-actions"><button class="btn" type="submit">Найти автомобиль</button></div></form></section>
        <div class="quick-stats"><div><strong>${number(total)}</strong>активных предложений в каталоге</div><div><strong>4</strong>автомобиля в сравнении</div><div><strong>24/7</strong>доступ к каталогу</div></div>
        <section class="section"><div class="section-head"><div><div class="eyebrow">Выбор редакции</div><h2>Популярные предложения</h2><p>Несколько вариантов для знакомства с каталогом</p></div><button class="text-button" data-route="catalog">Весь каталог →</button></div>
          ${popular.length ? `<div class="car-grid">${popular.map(carCard).join('')}</div>` : emptyState('⌕','Каталог пока пуст','Загляните позже — новые предложения появятся здесь.')}</section>
        <section class="section feature-strip"><div><span class="feature-icon">⌕</span><h3>Точный поиск</h3><p>Фильтруйте по цене, году, пробегу и техническим параметрам.</p></div><div><span class="feature-icon">⇄</span><h3>Удобное сравнение</h3><p>Сопоставляйте характеристики нескольких автомобилей.</p></div><div><span class="feature-icon">♡</span><h3>Избранное</h3><p>Сохраняйте интересные объявления в личном кабинете.</p></div></section>`;
    } catch (error) { renderError(error); }
  }

  function filtersFromForm(form) {
    const data = new FormData(form);
    const result = {};
    for (const [key,value] of data.entries()) if (String(value).trim() !== '') result[key] = String(value).trim();
    return result;
  }
  function filtersToQuery(filters, page = state.catalogPage) {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key,value]) => { if (value !== '' && value != null) params.set(key, value); });
    if (state.sort) params.set('sort', state.sort);
    params.set('page', String(page));
    params.set('limit', String(state.catalogPageSize));
    return params.toString();
  }
  function paginationMarkup(total, page, pageSize) {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (pages <= 1) return '';

    const visible = [...new Set([1, page - 1, page, page + 1, pages]
      .filter(value => value >= 1 && value <= pages))].sort((a, b) => a - b);
    let previous = 0;
    const buttons = visible.map(value => {
      const gap = previous && value - previous > 1 ? '<span class="pagination-gap" aria-hidden="true">…</span>' : '';
      previous = value;
      return `${gap}<button type="button" class="page-btn ${value === page ? 'active' : ''}" data-page="${value}" ${value === page ? 'aria-current="page"' : ''} aria-label="Страница ${number(value)}">${number(value)}</button>`;
    }).join('');

    const firstItem = (page - 1) * pageSize + 1;
    const lastItem = Math.min(page * pageSize, total);
    const sizeOptions = [12, 24, 48].map(size => `<option value="${size}" ${size === pageSize ? 'selected' : ''}>${size}</option>`).join('');

    return `<nav class="pagination-panel" aria-label="Навигация по каталогу">
      <div class="pagination-info">
        <span>Показаны <strong>${number(firstItem)}–${number(lastItem)}</strong> из <strong>${number(total)}</strong> объявлений</span>
        <span class="pagination-total">Страница ${number(page)} из ${number(pages)}</span>
      </div>
      <div class="pagination-controls">
        <button type="button" class="page-btn page-edge" data-page="1" ${page===1?'disabled':''} aria-label="Первая страница" title="Первая страница">«</button>
        <button type="button" class="page-btn page-prev" data-page="${Math.max(1,page-1)}" ${page===1?'disabled':''}>← Назад</button>
        ${buttons}
        <button type="button" class="page-btn page-next" data-page="${Math.min(pages,page+1)}" ${page===pages?'disabled':''}>Вперёд →</button>
        <button type="button" class="page-btn page-edge" data-page="${pages}" ${page===pages?'disabled':''} aria-label="Последняя страница" title="Последняя страница">»</button>
      </div>
      <label class="page-size-control">Показывать на странице
        <select data-page-size aria-label="Количество объявлений на странице">${sizeOptions}</select>
      </label>
    </nav>`;
  }
  async function renderCatalog(filters = state.filters, page = state.catalogPage) {
    state.route = 'catalog'; state.filters = { ...filters };
    state.catalogPage = Math.max(1, Number(page) || 1);
    showLoading('Ищем подходящие объявления…');
    try {
      const { items, total, page: currentPage, pageSize } = await api('/listings?' + filtersToQuery(state.filters, state.catalogPage));
      state.catalogPage = currentPage || state.catalogPage;
      state.catalog = items;
      const firstItem = total ? (state.catalogPage - 1) * pageSize + 1 : 0;
      const lastItem = Math.min(state.catalogPage * pageSize, total);
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">База предложений</div><h1>Каталог автомобилей</h1><p>Используйте фильтры, чтобы сузить список до подходящих вариантов.</p></div></div>
        <div class="catalog-layout"><aside class="sidebar"><h3>Фильтры</h3><form id="filterForm" class="filter-stack">
          <div class="field"><label>Марка</label><select name="brand">${brandOptions(state.filters.brand || '')}</select></div>
          <div class="field"><label>Модель</label><input name="model" value="${escapeHtml(state.filters.model || '')}" placeholder="Camry"></div>
          <div class="filter-row"><div class="field"><label>Цена от, ₽</label><input type="number" min="0" name="priceMin" value="${escapeHtml(state.filters.priceMin || '')}"></div><div class="field"><label>Цена до, ₽</label><input type="number" min="0" name="priceMax" value="${escapeHtml(state.filters.priceMax || '')}"></div></div>
          <div class="filter-row"><div class="field"><label>Год от</label><input type="number" min="1950" max="2100" name="yearMin" value="${escapeHtml(state.filters.yearMin || '')}"></div><div class="field"><label>Год до</label><input type="number" min="1950" max="2100" name="yearMax" value="${escapeHtml(state.filters.yearMax || '')}"></div></div>
          <div class="field"><label>Пробег до, км</label><input type="number" min="0" name="mileageMax" value="${escapeHtml(state.filters.mileageMax || '')}"></div>
          <div class="field"><label>Коробка передач</label><select name="transmission"><option value="">Любая</option>${['Автомат','Механика','Робот','Вариатор'].map(v=>`<option ${state.filters.transmission===v?'selected':''}>${v}</option>`).join('')}</select></div>
          <div class="field"><label>Топливо</label><select name="fuel"><option value="">Любое</option>${['Бензин','Дизель','Гибрид','Электро'].map(v=>`<option ${state.filters.fuel===v?'selected':''}>${v}</option>`).join('')}</select></div>
          <div class="field"><label>Кузов</label><select name="body"><option value="">Любой</option>${['Седан','Кроссовер','Лифтбек','Хэтчбек','Универсал'].map(v=>`<option ${state.filters.body===v?'selected':''}>${v}</option>`).join('')}</select></div>
          <div class="field"><label>Цвет</label><select name="color"><option value="">Любой</option>${['Белый','Черный','Серый','Серебристый','Синий','Красный'].map(v=>`<option ${state.filters.color===v?'selected':''}>${v}</option>`).join('')}</select></div>
          <div class="filter-actions"><button class="btn block" type="submit">Применить фильтры</button><button class="btn secondary block" type="reset">Сбросить</button></div>
        </form></aside>
        <section><div class="results-header"><div><h2>Найдено: ${number(total)}</h2><div class="results-count">${total ? `Показано ${number(firstItem)}–${number(lastItem)} из ${number(total)} объявлений` : 'Активные объявления по выбранным параметрам не найдены'}</div></div>
          <select class="sort-select" id="sortSelect" aria-label="Сортировка"><option value="newest" ${state.sort==='newest'?'selected':''}>Сначала новые</option><option value="priceAsc" ${state.sort==='priceAsc'?'selected':''}>Сначала дешевле</option><option value="priceDesc" ${state.sort==='priceDesc'?'selected':''}>Сначала дороже</option><option value="yearDesc" ${state.sort==='yearDesc'?'selected':''}>Сначала новее по году</option><option value="mileageAsc" ${state.sort==='mileageAsc'?'selected':''}>Меньше пробег</option></select></div>
          ${items.length ? `${paginationMarkup(total,state.catalogPage,pageSize)}<div class="catalog-grid">${items.map(carCard).join('')}</div>${paginationMarkup(total,state.catalogPage,pageSize)}` : emptyState('⌕','По заданным параметрам ничего не найдено','Попробуйте изменить цену, год выпуска или другие параметры поиска.')}</section></div>`;
    } catch (error) { renderError(error); }
  }

  async function renderDetail(id) {
    state.route = 'detail'; state.activeCarId = Number(id); state.currentPhoto = null;
    showLoading('Открываем карточку автомобиля…');
    try {
      const { item } = await api('/listings/' + Number(id));
      state.activeCar = item;
      const photos = item.photos || [];
      state.currentPhoto = photos[0] || item.photo || null;
      const photoMarkup = state.currentPhoto
        ? `<img class="detail-main-photo" id="detailMainPhoto" src="${escapeHtml(state.currentPhoto)}" alt="${escapeHtml(item.brand)} ${escapeHtml(item.model)}">`
        : `<div class="detail-main-placeholder">${carArt(item)}</div>`;
      const fields = [['Год выпуска',item.year],['Пробег',number(item.mileage)+' км'],['Двигатель',item.engine],['Мощность',item.power || 'Не указана'],['Коробка передач',item.transmission],['Привод',item.drive || 'Не указан'],['Кузов',item.body || 'Не указан'],['Топливо',item.fuel],['Цвет',item.color || 'Не указан']];
      const fav = isFavorite(item.id), cmp = isCompared(item.id);
      view.innerHTML = `<div class="breadcrumbs"><button data-route="catalog">Каталог</button> / ${escapeHtml(item.brand)} ${escapeHtml(item.model)}</div>
        <div class="detail-grid"><div><div class="detail-gallery">${photoMarkup}</div>
          ${photos.length > 1 ? `<div class="detail-photo-grid">${photos.map(p=>`<button data-action="setPhoto" data-photo="${escapeHtml(p)}" class="${p===state.currentPhoto?'selected':''}"><img src="${escapeHtml(p)}" alt="Фото автомобиля"></button>`).join('')}</div>` : ''}</div>
          <section class="detail-summary"><span class="badge-status">${item.status==='active'?'Опубликовано':'Объявление'}</span><h1 style="font-size:27px;margin-top:12px">${escapeHtml(item.brand)} ${escapeHtml(item.model)} · ${item.year}</h1>
            <div class="price">${money(item.price)}</div><div class="car-meta">${number(item.mileage)} км · ${escapeHtml(item.engine)} · ${escapeHtml(item.transmission)}</div>
            <div class="spec-grid">${fields.map(([label,value])=>`<div class="spec"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>
            <div class="card-actions"><button class="btn ${fav?'secondary':''}" data-action="favorite" data-id="${item.id}">${fav?'♥ В избранном':'♡ В избранное'}</button><button class="btn secondary" data-action="compare" data-id="${item.id}">${cmp?'В сравнении':'⇄ Сравнить'}</button>${(!state.user || state.user.id !== item.sellerId) ? `<button class="btn ghost" data-action="contact" data-id="${item.id}">Связаться с продавцом</button>` : ''}</div>
            <p class="form-hint">Продавец: ${escapeHtml(item.sellerName || 'Пользователь AutoSelect')} · Размещено: ${humanDate(item.createdAt)}</p>
          </section></div>
        <section class="detail-description"><h3>Описание автомобиля</h3><p class="description-text">${escapeHtml(item.description)}</p></section>`;
    } catch (error) { renderError(error); }
  }

  async function getCarsByIds(ids) {
    const results = await Promise.all(ids.map(async id => { try { return (await api('/listings/' + id)).item; } catch { return null; } }));
    return results.filter(Boolean);
  }
  async function renderCompare() {
    state.route = 'compare';
    if (!state.compare.length) {
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Сопоставление</div><h1>Сравнение автомобилей</h1><p>Добавьте в сравнение до четырёх объявлений из каталога.</p></div></div>${emptyState('⇄','Пока нет автомобилей для сравнения','Откройте каталог и нажмите «Сравнить» на карточках подходящих вариантов.')}`;
      return;
    }
    showLoading('Подготавливаем таблицу сравнения…');
    try {
      const cars = await getCarsByIds(state.compare);
      state.compare = cars.map(car => car.id); saveCompare();
      if (!cars.length) return renderCompare();
      const fields = [['Цена',c=>money(c.price)],['Год выпуска',c=>String(c.year)],['Пробег',c=>number(c.mileage)+' км'],['Двигатель',c=>c.engine],['Мощность',c=>c.power || 'Не указана'],['Трансмиссия',c=>c.transmission],['Привод',c=>c.drive || 'Не указан'],['Кузов',c=>c.body || 'Не указан'],['Топливо',c=>c.fuel],['Цвет',c=>c.color || 'Не указан']];
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Сопоставление характеристик</div><h1>Сравнение автомобилей</h1><p>Сравните до четырёх выбранных предложений.</p></div><button class="btn secondary" data-route="catalog">Добавить автомобиль</button></div>
        <div class="compare-wrap"><table class="compare-table"><thead><tr><th>Параметр</th>${cars.map(c=>`<th class="compare-car-head"><div class="mini-art">${c.photo?`<img src="${escapeHtml(c.photo)}" alt="" style="width:100%;height:90px;object-fit:cover;border-radius:9px">`:carArt(c,true)}</div><strong>${escapeHtml(c.brand)} ${escapeHtml(c.model)}, ${c.year}</strong><div class="price">${money(c.price)}</div><button class="text-button" data-action="removeCompare" data-id="${c.id}">Убрать</button></th>`).join('')}</tr></thead>
        <tbody>${fields.map(([label,fn])=>`<tr><td>${escapeHtml(label)}</td>${cars.map(c=>`<td>${escapeHtml(fn(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="search-actions"><button class="btn ghost" data-action="clearCompare">Очистить сравнение</button></div>`;
    } catch (error) { renderError(error); }
  }

  async function renderFavorites() {
    state.route = 'favorites';
    if (!state.user) { showAuth('login', 'favorites'); return; }
    showLoading('Загружаем избранное…');
    try {
      const { items } = await api('/favorites');
      state.favorites = new Set(items.map(item => item.id)); updateHeader();
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Сохранённые варианты</div><h1>Избранное</h1><p>Объявления, к которым удобно вернуться позднее.</p></div><button class="btn secondary" data-route="catalog">Найти автомобиль</button></div>
        ${items.length ? `<div class="car-grid">${items.map(carCard).join('')}</div>` : emptyState('♡','В избранном пока пусто','Нажмите на сердечко в карточке автомобиля, чтобы сохранить понравившийся вариант.')}`;
    } catch (error) { renderError(error); }
  }

  async function renderPublish(editId = null) {
    state.route = 'publish';
    if (!state.user) { showAuth('login', 'publish'); return; }
    state.editingId = editId ? Number(editId) : null;
    let item = null;
    if (state.editingId) {
      try { item = (await api('/listings/' + state.editingId)).item; }
      catch (error) { notify(error.message, 'error'); state.editingId = null; }
    }
    view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Для продавцов</div><h1>${item?'Редактирование объявления':'Разместить объявление'}</h1><p>Заполните характеристики автомобиля. После отправки объявление поступит на проверку модератору.</p></div></div>
      <form class="publish-wrap" id="publishForm"><div class="publish-grid">
        <div class="field"><label for="pubBrand">Марка *</label><input id="pubBrand" name="brand" required maxlength="50" value="${escapeHtml(item?.brand||'')}" placeholder="Toyota"></div>
        <div class="field"><label for="pubModel">Модель *</label><input id="pubModel" name="model" required maxlength="60" value="${escapeHtml(item?.model||'')}" placeholder="Camry"></div>
        <div class="field"><label for="pubYear">Год выпуска *</label><input id="pubYear" name="year" type="number" min="1950" max="${new Date().getFullYear()+1}" required value="${escapeHtml(item?.year||'')}" placeholder="2021"></div>
        <div class="field"><label for="pubMileage">Пробег, км *</label><input id="pubMileage" name="mileage" type="number" min="0" required value="${escapeHtml(item?.mileage??'')}" placeholder="45 000"></div>
        <div class="field"><label for="pubPrice">Цена, ₽ *</label><input id="pubPrice" name="price" type="number" min="1" required value="${escapeHtml(item?.price||'')}" placeholder="2 390 000"></div>
        <div class="field"><label for="pubEngine">Двигатель *</label><input id="pubEngine" name="engine" required maxlength="80" value="${escapeHtml(item?.engine||'')}" placeholder="2.5 л, бензин"></div>
        <div class="field"><label for="pubPower">Мощность</label><input id="pubPower" name="power" maxlength="40" value="${escapeHtml(item?.power||'')}" placeholder="200 л.с."></div>
        <div class="field"><label for="pubTransmission">Коробка передач *</label><select id="pubTransmission" name="transmission" required>${['','Автомат','Механика','Робот','Вариатор'].map(v=>`<option value="${v}" ${item?.transmission===v?'selected':''}>${v||'Выберите'}</option>`).join('')}</select></div>
        <div class="field"><label for="pubDrive">Привод</label><select id="pubDrive" name="drive">${['','Передний','Задний','Полный'].map(v=>`<option value="${v}" ${item?.drive===v?'selected':''}>${v||'Не указан'}</option>`).join('')}</select></div>
        <div class="field"><label for="pubBody">Кузов</label><select id="pubBody" name="body">${['','Седан','Кроссовер','Лифтбек','Хэтчбек','Универсал','Купе','Минивэн'].map(v=>`<option value="${v}" ${item?.body===v?'selected':''}>${v||'Выберите'}</option>`).join('')}</select></div>
        <div class="field"><label for="pubFuel">Топливо *</label><select id="pubFuel" name="fuel" required>${['','Бензин','Дизель','Гибрид','Электро'].map(v=>`<option value="${v}" ${item?.fuel===v?'selected':''}>${v||'Выберите'}</option>`).join('')}</select></div>
        <div class="field"><label for="pubColor">Цвет</label><select id="pubColor" name="color">${['','Белый','Черный','Серый','Серебристый','Синий','Красный','Зелёный','Коричневый'].map(v=>`<option value="${v}" ${item?.color===v?'selected':''}>${v||'Выберите'}</option>`).join('')}</select></div>
        <div class="field full"><label for="pubDescription">Описание *</label><textarea id="pubDescription" name="description" required maxlength="3000" placeholder="Опишите состояние автомобиля, комплектацию и особенности…">${escapeHtml(item?.description||'')}</textarea></div>
        ${item ? `<div class="field full"><span class="form-hint">Текущие фотографии сохраняются. Чтобы изменить набор изображений, удалите объявление и создайте новое.</span></div>` : `<div class="field full"><label for="pubPhotos">Фотографии (до 6 файлов, JPG/PNG/WebP, до 5 МБ каждый)</label><input id="pubPhotos" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple><span class="form-hint">Добавление фотографий не обязательно. Рекомендуется загрузить несколько ракурсов автомобиля.</span></div>`}
      </div><div class="search-actions"><button class="btn ghost" type="button" data-route="profile">Отмена</button><button class="btn" type="submit">${item?'Сохранить изменения':'Отправить на модерацию'}</button></div></form>`;
  }

  async function renderProfile() {
    state.route = 'profile';
    if (!state.user) { showAuth('login', 'profile'); return; }
    showLoading('Открываем личный кабинет…');
    try {
      const [listings, inquiries] = await Promise.all([api('/me/listings'), api('/me/inquiries')]);
      state.myListings = listings.items; state.inquiries = inquiries.items;
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Личный кабинет</div><h1>Мой профиль</h1><p>Управление объявлениями и обращениями.</p></div></div>
        <section class="profile-card"><div class="profile-ident"><div class="avatar">${escapeHtml((state.user.name||'U').slice(0,1).toUpperCase())}</div><div><h3>${escapeHtml(state.user.name)}</h3><p>${escapeHtml(state.user.email)} · ${state.user.role==='admin'?'Администратор':'Пользователь'}</p></div></div><button class="btn ghost" data-action="logout">Выйти из аккаунта</button></section>
        <section class="section"><div class="section-head"><div><h2>Мои объявления</h2><p>Статус публикации отображается рядом с каждым объявлением.</p></div><button class="btn" data-route="publish">+ Новое объявление</button></div>
          ${state.myListings.length ? state.myListings.map(myListingRow).join('') : `<div class="empty-state"><div class="empty-icon">＋</div><h3>Вы ещё не размещали объявления</h3><p>Создайте первое предложение и отправьте его на модерацию.</p><button class="btn" data-route="publish">Разместить объявление</button></div>`}</section>
        <section class="section"><div class="section-head"><div><h2>Сообщения и обращения</h2><p>История запросов от покупателей и отправленных вами сообщений.</p></div></div>
          ${state.inquiries.length ? state.inquiries.map(inquiry => `<article class="inquiry-card"><div class="row-between"><strong>${escapeHtml(inquiry.title)}</strong><span class="status-pill">${inquiry.incoming?'Входящее':'Отправлено'} · ${humanDate(inquiry.createdAt)}</span></div><p>${escapeHtml(inquiry.message)}</p><span class="form-hint">${inquiry.incoming?'Отправитель: '+escapeHtml(inquiry.senderName):'Продавец: '+escapeHtml(inquiry.sellerName)}</span></article>`).join('') : `<div class="empty-state compact-empty"><h3>Пока нет сообщений</h3><p>Обращения по объявлениям будут отображаться в этом разделе.</p></div>`}</section>`;
    } catch (error) { renderError(error); }
  }
  function myListingRow(item) {
    return `<article class="listing-row"><div class="listing-thumb">${item.photo?`<img src="${escapeHtml(item.photo)}" alt="">`:carArt(item)}</div><div><h3>${escapeHtml(item.brand)} ${escapeHtml(item.model)} · ${item.year}</h3><p>${money(item.price)} · ${number(item.mileage)} км</p><div>${statusLabel(item.status)} ${item.moderationNote?`<span class="form-hint">Причина: ${escapeHtml(item.moderationNote)}</span>`:''}</div></div>
      <div class="listing-actions"><button class="btn small secondary" data-action="editListing" data-id="${item.id}">Изменить</button><button class="btn small danger" data-action="deleteListing" data-id="${item.id}">Удалить</button></div></article>`;
  }

  function adminPaginationMarkup(total, page, pageSize) {
    const pages = Math.ceil(total / pageSize);
    if (pages <= 1) return '';
    const visible = [...new Set([1, page - 1, page, page + 1, pages].filter(n => n >= 1 && n <= pages))].sort((a,b) => a-b);
    let previous = 0;
    const buttons = visible.map(value => {
      const gap = previous && value - previous > 1 ? '<span class="pagination-gap">…</span>' : '';
      previous = value;
      return `${gap}<button type="button" class="page-btn ${value === page ? 'active' : ''}" data-admin-page="${value}" ${value === page ? 'aria-current="page"' : ''}>${number(value)}</button>`;
    }).join('');
    return `<nav class="pagination" aria-label="Страницы панели администратора">
      <button type="button" class="page-btn page-prev" data-admin-page="${Math.max(1,page-1)}" ${page===1?'disabled':''}>← Назад</button>
      ${buttons}
      <button type="button" class="page-btn page-next" data-admin-page="${Math.min(pages,page+1)}" ${page===pages?'disabled':''}>Вперёд →</button>
      <span class="pagination-total">Страница ${number(page)} из ${number(pages)}</span>
    </nav>`;
  }

  async function renderAdmin(status = state.adminStatus, page = state.adminPage) {
    state.route = 'admin'; state.adminStatus = status; state.adminPage = Math.max(1, Number(page) || 1);
    if (!state.user || state.user.role !== 'admin') { notify('Раздел доступен только администратору.', 'error'); return navigate('home'); }
    showLoading('Загружаем панель модерации…');
    try {
      const query = new URLSearchParams({ status, page: String(state.adminPage), limit: String(state.adminPageSize) });
      const [stats, result] = await Promise.all([api('/admin/stats'), api('/admin/listings?' + query.toString())]);
      state.adminPage = result.page || state.adminPage;
      const statuses = [['pending','На проверке'],['active','Опубликованные'],['rejected','Отклонённые'],['sold','Проданные']];
      const firstItem = result.total ? (state.adminPage - 1) * result.pageSize + 1 : 0;
      const lastItem = Math.min(state.adminPage * result.pageSize, result.total);
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">Управление сайтом</div><h1>Панель модерации</h1><p>Проверка объявлений перед публикацией и контроль каталога.</p></div><button class="btn secondary" data-action="refreshAdmin">Обновить</button></div>
        <div class="stats-grid"><div class="stat-card"><span>Всего объявлений</span><strong>${number(stats.total||0)}</strong></div><div class="stat-card"><span>Активных</span><strong>${number(stats.active||0)}</strong></div><div class="stat-card"><span>Ожидают проверки</span><strong>${number(stats.pending||0)}</strong></div><div class="stat-card"><span>Пользователей</span><strong>${number(stats.users||0)}</strong></div></div>
        <div class="admin-tabs">${statuses.map(([value,label])=>`<button data-action="adminTab" data-status="${value}" class="${status===value?'active':''}">${label}</button>`).join('')}</div>
        <div class="results-count">${result.total ? `Показано ${number(firstItem)}–${number(lastItem)} из ${number(result.total)} объявлений` : 'В этом разделе пока нет объявлений.'}</div>
        ${result.items.length ? result.items.map(adminListingRow).join('') : `<div class="empty-state"><div class="empty-icon">✓</div><h3>В этом разделе пока пусто</h3><p>Когда появятся объявления с таким статусом, они будут отображаться здесь.</p></div>`}
        ${adminPaginationMarkup(result.total, state.adminPage, result.pageSize)}`;
    } catch (error) { renderError(error); }
  }
  function adminListingRow(item) {
    return `<article class="listing-row"><div class="listing-thumb">${item.photo?`<img src="${escapeHtml(item.photo)}" alt="">`:carArt(item)}</div><div><h3>${escapeHtml(item.brand)} ${escapeHtml(item.model)} · ${item.year}</h3><p>${money(item.price)} · ${number(item.mileage)} км · Продавец: ${escapeHtml(item.sellerName||'')}</p><p>${escapeHtml(item.description)}</p><div>${statusLabel(item.status)} · ${humanDate(item.createdAt)}</div>${item.status==='pending'?`<div class="field" style="margin-top:10px"><label for="note-${item.id}">Комментарий (при отклонении)</label><input class="review-note" id="note-${item.id}" maxlength="500" placeholder="Причина отклонения, если требуется"></div>`:item.moderationNote?`<p class="form-hint">Комментарий: ${escapeHtml(item.moderationNote)}</p>`:''}</div>
      <div class="listing-actions">${item.status==='pending'?`<button class="btn small" data-action="approve" data-id="${item.id}">Опубликовать</button><button class="btn small danger" data-action="reject" data-id="${item.id}">Отклонить</button>`:`<button class="btn small secondary" data-action="adminDetail" data-id="${item.id}">Открыть карточку</button>`}</div></article>`;
  }

  function renderError(error) {
    const needsLogin = error.status === 401;
    view.innerHTML = `<div class="empty-state"><div class="empty-icon">!</div><h3>Не удалось загрузить данные</h3><p>${escapeHtml(error.message)}</p><button class="btn" data-action="retry">${needsLogin?'Войти':'Повторить'}</button></div>`;
  }

  async function navigate(route, param) {
    document.getElementById('mainNav').classList.remove('open');
    document.getElementById('mobileMenu').setAttribute('aria-expanded','false');
    if (route === 'home') { location.hash = 'home'; return renderHome(); }
    if (route === 'catalog') { location.hash = 'catalog'; return renderCatalog(state.filters); }
    if (route === 'compare') { location.hash = 'compare'; return renderCompare(); }
    if (route === 'favorites') { location.hash = 'favorites'; return renderFavorites(); }
    if (route === 'publish') { location.hash = 'publish'; return renderPublish(param || null); }
    if (route === 'profile') { location.hash = 'profile'; return renderProfile(); }
    if (route === 'admin') { location.hash = 'admin'; return renderAdmin(); }
    if (route === 'detail') { location.hash = 'detail/' + Number(param); return renderDetail(param); }
  }

  function showModal(content, wide = false) {
    modalContent.innerHTML = content;
    document.querySelector('.modal').classList.toggle('modal-wide', wide);
    modalBackdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    modalBackdrop.classList.add('hidden');
    document.body.style.overflow = '';
  }
  function showAuth(mode = 'login', nextRoute = state.route) {
    const isRegister = mode === 'register';
    showModal(`<div class="eyebrow">Личный кабинет AutoSelect</div><h2 id="modalTitle">${isRegister?'Создать аккаунт':'Войти в аккаунт'}</h2>
      <div class="auth-switch"><button type="button" data-action="authMode" data-mode="login" class="${!isRegister?'active':''}">Вход</button><button type="button" data-action="authMode" data-mode="register" class="${isRegister?'active':''}">Регистрация</button></div>
      <form id="authForm" data-mode="${mode}" data-next="${escapeHtml(nextRoute)}">
        ${isRegister?`<div class="field"><label for="authName">Имя</label><input id="authName" name="name" required minlength="2" maxlength="80" placeholder="Ваше имя"></div>`:''}
        <div class="field"><label for="authEmail">Электронная почта</label><input id="authEmail" name="email" type="email" required maxlength="120" autocomplete="email" placeholder="name@example.com"></div>
        <div class="field"><label for="authPassword">Пароль</label><input id="authPassword" name="password" type="password" required minlength="${isRegister?8:1}" maxlength="100" autocomplete="${isRegister?'new-password':'current-password'}" placeholder="${isRegister?'Не менее 8 символов':'Введите пароль'}"></div>
        ${isRegister?'<p class="form-hint">Пароль должен содержать не менее 8 символов.</p>':''}
        <button class="btn block" type="submit">${isRegister?'Зарегистрироваться':'Войти'}</button>
      </form>
      <p class="form-hint" style="margin-top:14px">При регистрации вы создаёте учётную запись в локальной базе данных этого приложения.</p>`, false);
  }
  function showInquiry(carId) {
    if (!state.user) { state.pendingIntent = { action:'contact', id:Number(carId) }; return showAuth('login', 'detail'); }
    const car = state.activeCar;
    showModal(`<div class="eyebrow">Связь с продавцом</div><h2 id="modalTitle">Вопрос по автомобилю</h2><p class="section-subtitle">${escapeHtml(car?.brand||'')} ${escapeHtml(car?.model||'')} · ${money(car?.price||0)}</p>
      <form id="inquiryForm" data-id="${Number(carId)}"><div class="field"><label for="inquiryMessage">Ваше сообщение</label><textarea id="inquiryMessage" name="message" required minlength="5" maxlength="1000" placeholder="Здравствуйте! Подскажите, пожалуйста, актуально ли объявление…"></textarea></div><button class="btn block" type="submit">Отправить сообщение</button></form>`, false);
  }

  async function toggleFavorite(id) {
    if (!state.user) { state.pendingIntent = { action:'favorite', id:Number(id) }; showAuth('login', state.route); return; }
    const numericId = Number(id);
    try {
      if (state.favorites.has(numericId)) {
        await api('/favorites/' + numericId, { method: 'DELETE' });
        state.favorites.delete(numericId); notify('Удалено из избранного');
      } else {
        await api('/favorites/' + numericId, { method: 'POST' });
        state.favorites.add(numericId); notify('Добавлено в избранное');
      }
      updateHeader(); refreshCurrent();
    } catch (error) { notify(error.message, 'error'); }
  }
  function toggleCompare(id) {
    const numericId = Number(id);
    if (state.compare.includes(numericId)) {
      state.compare = state.compare.filter(item => item !== numericId);
      notify('Убрано из сравнения');
    } else {
      if (state.compare.length >= 4) return notify('Можно сравнить не более четырёх автомобилей.', 'error');
      state.compare.push(numericId); notify('Добавлено в сравнение');
    }
    saveCompare(); refreshCurrent();
  }
  function refreshCurrent() {
    if (state.route === 'home') renderHome();
    else if (state.route === 'catalog') renderCatalog(state.filters);
    else if (state.route === 'detail') renderDetail(state.activeCarId);
    else if (state.route === 'compare') renderCompare();
    else if (state.route === 'favorites') renderFavorites();
    else if (state.route === 'profile') renderProfile();
    else if (state.route === 'admin') renderAdmin();
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    setUser(null); state.favorites = new Set(); closeModal(); notify('Вы вышли из аккаунта'); navigate('home');
  }
  async function loadUserState() {
    const me = await api('/me');
    setUser(me.user);
    if (state.user) {
      try { const favs = await api('/favorites'); state.favorites = new Set(favs.items.map(item => item.id)); }
      catch { state.favorites = new Set(); }
    }
    updateHeader();
  }

  document.addEventListener('click', async event => {
    const adminPageEl = event.target.closest('[data-admin-page]');
    if (adminPageEl) {
      event.preventDefault();
      if (!adminPageEl.disabled) return renderAdmin(state.adminStatus, Number(adminPageEl.dataset.adminPage));
      return;
    }
    const pageEl = event.target.closest('[data-page]');
    if (pageEl) {
      event.preventDefault();
      if (!pageEl.disabled) return renderCatalog(state.filters, Number(pageEl.dataset.page));
      return;
    }
    const routeEl = event.target.closest('[data-route]');
    if (routeEl) { event.preventDefault(); const route = routeEl.dataset.route; if (route === 'publish') return navigate(route); return navigate(route); }
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;
    try {
      if (action === 'detail') return navigate('detail', id);
      if (action === 'favorite') return toggleFavorite(id);
      if (action === 'compare') return toggleCompare(id);
      if (action === 'removeCompare') { state.compare = state.compare.filter(item => item !== Number(id)); saveCompare(); return renderCompare(); }
      if (action === 'clearCompare') { state.compare = []; saveCompare(); return renderCompare(); }
      if (action === 'contact') return showInquiry(id);
      if (action === 'setPhoto') {
        state.currentPhoto = actionEl.dataset.photo;
        const main = document.getElementById('detailMainPhoto');
        const gallery = document.querySelector('.detail-gallery');
        if (main) main.src = state.currentPhoto;
        else if (gallery) gallery.innerHTML = `<img class="detail-main-photo" id="detailMainPhoto" src="${escapeHtml(state.currentPhoto)}" alt="Фото автомобиля">`;
        document.querySelectorAll('.detail-photo-grid button').forEach(button => button.classList.toggle('selected', button.dataset.photo === state.currentPhoto));
        return;
      }
      if (action === 'logout') return logout();
      if (action === 'authMode') return showAuth(actionEl.dataset.mode, document.getElementById('authForm')?.dataset.next || state.route);
      if (action === 'editListing') return renderPublish(id);
      if (action === 'deleteListing') {
        if (!confirm('Удалить это объявление без возможности восстановления?')) return;
        await api('/listings/' + Number(id), { method: 'DELETE' }); notify('Объявление удалено'); return renderProfile();
      }
      if (action === 'adminTab') return renderAdmin(actionEl.dataset.status, 1);
      if (action === 'refreshAdmin') return renderAdmin(state.adminStatus);
      if (action === 'approve' || action === 'reject') {
        const note = document.getElementById('note-' + id)?.value || '';
        const status = action === 'approve' ? 'active' : 'rejected';
        if (status === 'rejected' && !note.trim() && !confirm('Отклонить объявление без комментария?')) return;
        const result = await api('/admin/listings/' + Number(id) + '/review', { method: 'PATCH', body: { status, note } });
        notify(result.message); return renderAdmin(state.adminStatus, state.adminPage);
      }
      if (action === 'adminDetail') return navigate('detail', id);
      if (action === 'retry') { if (state.route === 'profile' || state.route === 'favorites' || state.route === 'publish') return showAuth('login', state.route); return refreshCurrent(); }
    } catch (error) { notify(error.message, 'error'); }
  });

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id === 'homeSearch') {
      event.preventDefault(); state.filters = filtersFromForm(form); state.sort = 'newest'; state.catalogPage = 1; return navigate('catalog');
    }
    if (form.id === 'filterForm') {
      event.preventDefault(); state.filters = filtersFromForm(form); state.catalogPage = 1; return renderCatalog(state.filters, 1);
    }
    if (form.id === 'authForm') {
      event.preventDefault();
      const data = new FormData(form); const mode = form.dataset.mode; const nextRoute = form.dataset.next || 'home';
      const body = Object.fromEntries(data.entries());
      const button = form.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = 'Обработка…';
      try {
        const result = await api('/auth/' + (mode === 'register' ? 'register' : 'login'), { method: 'POST', body });
        setUser(result.user); state.favorites.clear();
        try { const favs = await api('/favorites'); state.favorites = new Set(favs.items.map(item => item.id)); } catch {}
        const pending = state.pendingIntent; state.pendingIntent = null;
        if (pending?.action === 'favorite') {
          await api('/favorites/' + Number(pending.id), { method:'POST' });
          state.favorites.add(Number(pending.id));
        }
        closeModal(); notify(mode === 'register' ? 'Аккаунт успешно создан' : 'Вы вошли в аккаунт'); updateHeader();
        if (pending?.action === 'contact') { await navigate('detail', pending.id); return showInquiry(pending.id); }
        if (nextRoute === 'detail' && state.activeCarId) return navigate('detail', state.activeCarId);
        if (nextRoute === 'publish') return navigate('publish');
        if (nextRoute === 'favorites') return navigate('favorites');
        if (nextRoute === 'profile') return navigate('profile');
        return navigate(nextRoute === 'catalog' ? 'catalog' : 'home');
      } catch (error) { notify(error.message, 'error'); button.disabled = false; button.textContent = mode === 'register' ? 'Зарегистрироваться' : 'Войти'; }
    }
    if (form.id === 'publishForm') {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true; submit.textContent = 'Сохраняем…';
      try {
        const formData = new FormData(form);
        const body = Object.fromEntries([...formData.entries()].filter(([key]) => key !== 'photos'));
        let result;
        if (state.editingId) {
          result = await api('/listings/' + state.editingId, { method: 'PATCH', body });
        } else {
          const files = Array.from(form.querySelector('[name="photos"]')?.files || []);
          if (files.length > 6) throw new Error('Можно загрузить не более шести фотографий.');
          body.photos = [];
          for (const file of files) {
            if (file.size > 5 * 1024 * 1024) throw new Error('Каждая фотография должна быть не больше 5 МБ.');
            if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Разрешены только JPG, PNG и WebP.');
            const bytes = new Uint8Array(await file.arrayBuffer());
            let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
            body.photos.push({ name:file.name, mime:file.type, data:btoa(binary) });
          }
          result = await api('/listings', { method: 'POST', body });
        }
        notify(result.message || 'Объявление отправлено'); return navigate('profile');
      } catch (error) { notify(error.message, 'error'); submit.disabled = false; submit.textContent = state.editingId ? 'Сохранить изменения' : 'Отправить на модерацию'; }
    }
    if (form.id === 'inquiryForm') {
      event.preventDefault(); const button = form.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = 'Отправка…';
      try {
        const message = new FormData(form).get('message');
        const result = await api('/listings/' + Number(form.dataset.id) + '/inquiries', { method: 'POST', body: { message } });
        closeModal(); notify(result.message); 
      } catch (error) { notify(error.message, 'error'); button.disabled = false; button.textContent = 'Отправить сообщение'; }
    }
  });

  document.addEventListener('change', event => {
    if (event.target.id === 'sortSelect') { state.sort = event.target.value; state.catalogPage = 1; renderCatalog(state.filters, 1); }
    if (event.target.matches('[data-page-size]')) {
      const nextSize = Number(event.target.value);
      if ([12, 24, 48].includes(nextSize)) {
        state.catalogPageSize = nextSize;
        state.catalogPage = 1;
        renderCatalog(state.filters, 1);
      }
    }
  });
  document.addEventListener('reset', event => {
    if (event.target.id === 'filterForm') { event.preventDefault(); state.filters = {}; state.sort = 'newest'; state.catalogPage = 1; renderCatalog({}, 1); }
  });

  document.getElementById('loginButton').addEventListener('click', () => {
    if (state.user) navigate('profile'); else showAuth('login', state.route);
  });
  document.getElementById('modalClose').addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', event => { if (event.target === modalBackdrop) closeModal(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
  document.getElementById('mobileMenu').addEventListener('click', () => {
    const nav = document.getElementById('mainNav'); const open = nav.classList.toggle('open');
    document.getElementById('mobileMenu').setAttribute('aria-expanded', String(open));
  });

  window.addEventListener('hashchange', () => {
    const hash = location.hash.replace(/^#/, '');
    if (hash.startsWith('detail/')) {
      const id = Number(hash.split('/')[1]);
      if (state.route !== 'detail' || state.activeCarId !== id) renderDetail(id);
      return;
    }
    const route = ['catalog','compare','favorites','publish','profile','admin'].includes(hash) ? hash : 'home';
    if (route !== state.route) navigate(route);
  });

  async function start() {
    try { await loadUserState(); } catch (error) { console.error(error); }
    const hash = location.hash.replace(/^#/, '');
    if (hash.startsWith('detail/')) return renderDetail(Number(hash.split('/')[1]));
    if (['catalog','compare','favorites','publish','profile','admin'].includes(hash)) return navigate(hash);
    return renderHome();
  }
  start();
})();
