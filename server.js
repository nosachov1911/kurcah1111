'use strict';

// AutoSelect server: Node.js built-ins + embedded SQLite (node:sqlite). No npm packages required.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadEnv(path.join(__dirname, '.env'));

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 3000);
const DB_FILE = path.resolve(ROOT, process.env.DB_FILE || './data/autoselect.sqlite');
const authAttempts = new Map();
const IS_PROD = process.env.NODE_ENV === 'production';
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL CHECK(year BETWEEN 1950 AND 2100),
  price INTEGER NOT NULL CHECK(price > 0),
  mileage INTEGER NOT NULL CHECK(mileage >= 0),
  engine TEXT NOT NULL,
  power TEXT NOT NULL DEFAULT '',
  transmission TEXT NOT NULL,
  drive TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  fuel TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','rejected','sold','archived')),
  moderation_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS listing_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, listing_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_listings_status_created ON listings(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_listings_brand_model ON listings(brand, model);
CREATE INDEX IF NOT EXISTS idx_listings_price ON listings(price);
CREATE INDEX IF NOT EXISTS idx_listings_year ON listings(year);
CREATE INDEX IF NOT EXISTS idx_listings_mileage ON listings(mileage);
CREATE INDEX IF NOT EXISTS idx_listings_status_price ON listings(status, price);
CREATE INDEX IF NOT EXISTS idx_listings_status_year ON listings(status, year);
CREATE INDEX IF NOT EXISTS idx_listings_status_mileage ON listings(status, mileage);
CREATE INDEX IF NOT EXISTS idx_listings_status_brand_model ON listings(status, brand, model);
CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_seller ON inquiries(seller_id, created_at DESC);
`);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = crypto.scryptSync(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [salt, hex] = String(stored || '').split(':');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
function seedDatabase() {
  const usersCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (usersCount !== 0) return;
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@autoselect.local').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const adminName = process.env.ADMIN_NAME || 'Администратор AutoSelect';
  db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(adminName, adminEmail, hashPassword(adminPassword), 'admin');
  const demo = db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run('Демо-продавец', 'seller@autoselect.local', hashPassword('Seller123!'), 'user');
  const sellerId = Number(demo.lastInsertRowid);
  const seed = [
    ['Kia','Sportage',2021,2190000,52000,'2.0 л, бензин','150 л.с.','Автомат','Полный','Кроссовер','Бензин','Серый','Практичный кроссовер для города и поездок. В демонстрационной карточке указаны примерные характеристики автомобиля.'],
    ['Toyota','Camry',2020,2450000,48000,'2.5 л, бензин','200 л.с.','Автомат','Передний','Седан','Бензин','Белый','Комфортный седан с просторным салоном и удобной посадкой.'],
    ['Skoda','Octavia',2022,1980000,31000,'1.4 л, бензин','150 л.с.','Робот','Передний','Лифтбек','Бензин','Синий','Универсальный автомобиль с вместительным багажником и современным оснащением.'],
    ['Toyota','Camry',2021,2390000,45000,'2.5 л, бензин','200 л.с.','Автомат','Передний','Седан','Бензин','Серебристый','Пример объявления Toyota Camry. Данные приведены для демонстрации поиска и сравнения.'],
    ['Toyota','Corolla',2019,1550000,74000,'1.6 л, бензин','122 л.с.','Вариатор','Передний','Седан','Бензин','Красный','Компактный седан для повседневных поездок.'],
    ['BMW','3 Series',2020,2890000,61000,'2.0 л, бензин','184 л.с.','Автомат','Задний','Седан','Бензин','Черный','Седан бизнес-класса с динамичным характером.'],
    ['Hyundai','Tucson',2022,2650000,39000,'2.0 л, бензин','150 л.с.','Автомат','Полный','Кроссовер','Бензин','Белый','Кроссовер с высоким дорожным просветом и просторным салоном.'],
    ['Kia','K5',2021,2250000,57000,'2.0 л, бензин','150 л.с.','Автомат','Передний','Седан','Бензин','Синий','Седан с лаконичным дизайном и современными системами комфорта.'],
    ['Volkswagen','Tiguan',2018,1890000,89000,'1.4 л, бензин','150 л.с.','Робот','Передний','Кроссовер','Бензин','Серый','Тестовое предложение для проверки диапазонов года выпуска и пробега.'],
    ['Audi','A4',2021,3150000,42000,'2.0 л, бензин','190 л.с.','Робот','Полный','Седан','Бензин','Черный','Комфортный автомобиль с полным приводом и современным оснащением.'],
    ['Geely','Atlas',2023,2490000,18000,'2.0 л, бензин','200 л.с.','Автомат','Полный','Кроссовер','Бензин','Серый','Современный семейный кроссовер с небольшим пробегом.'],
    ['Renault','Megane',2019,1390000,81000,'1.6 л, бензин','114 л.с.','Вариатор','Передний','Хэтчбек','Бензин','Белый','Экономичный автомобиль для ежедневного использования.']
  ];
  const insert = db.prepare(`INSERT INTO listings(seller_id,brand,model,year,price,mileage,engine,power,transmission,drive,body,fuel,color,description,status)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'active')`);
  seed.forEach(row => insert.run(sellerId, ...row));
}
seedDatabase();

// Bring the database to 100,000 listings in total, without duplicating data.
// This migrates databases from the previous 10,000-demo-listing version as well.
function seedAdditionalDemoListings() {
  const marker = db.prepare("SELECT value FROM app_meta WHERE key='demo_listings_target_100k_v1'").get();
  if (marker) return;

  const targetTotal = 100000;
  const totalBefore = Number(db.prepare('SELECT COUNT(*) AS n FROM listings').get().n || 0);
  const toInsert = Math.max(0, targetTotal - totalBefore);
  if (toInsert === 0) {
    db.prepare("INSERT INTO app_meta(key,value) VALUES('demo_listings_target_100k_v1',?)").run(JSON.stringify({ target: targetTotal, inserted: 0, totalBefore }));
    console.log(`В базе уже ${totalBefore.toLocaleString('ru-RU')} объявлений — генерация не требуется.`);
    return;
  }
  console.log(`Подготовка каталога AutoSelect: будет добавлено ${toInsert.toLocaleString('ru-RU')} демонстрационных объявлений...`);

  const catalogEmail = 'catalog-demo@autoselect.local';
  db.prepare(`INSERT OR IGNORE INTO users(name,email,password_hash,role)
    VALUES(?,?,?,'user')`).run(
      'Демонстрационный каталог AutoSelect',
      catalogEmail,
      hashPassword(crypto.randomBytes(32).toString('hex'))
    );
  const catalogSeller = db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(catalogEmail);
  if (!catalogSeller) throw new Error('Не удалось создать системную учётную запись демонстрационного каталога.');

  const vehicleCatalog = [
    ['Audi','A3',1450000,'Седан','1.4 л','125 л.с.','Бензин','Передний'],
    ['Audi','A4',2550000,'Седан','2.0 л','190 л.с.','Бензин','Полный'],
    ['Audi','A6',3650000,'Седан','2.0 л','245 л.с.','Бензин','Полный'],
    ['Audi','Q3',2750000,'Кроссовер','2.0 л','180 л.с.','Бензин','Полный'],
    ['Audi','Q5',3850000,'Кроссовер','2.0 л','249 л.с.','Бензин','Полный'],
    ['BMW','1 Series',1750000,'Хэтчбек','1.5 л','136 л.с.','Бензин','Передний'],
    ['BMW','3 Series',2950000,'Седан','2.0 л','184 л.с.','Бензин','Задний'],
    ['BMW','5 Series',4250000,'Седан','2.0 л','249 л.с.','Бензин','Полный'],
    ['BMW','X3',3950000,'Кроссовер','2.0 л','249 л.с.','Бензин','Полный'],
    ['BMW','X5',6250000,'Кроссовер','3.0 л','340 л.с.','Бензин','Полный'],
    ['Chery','Tiggo 4',1450000,'Кроссовер','1.5 л','113 л.с.','Бензин','Передний'],
    ['Chery','Tiggo 7',2050000,'Кроссовер','1.6 л','186 л.с.','Бензин','Передний'],
    ['Chery','Tiggo 8',2650000,'Кроссовер','2.0 л','170 л.с.','Бензин','Полный'],
    ['Chery','Arrizo 8',2350000,'Седан','1.6 л','186 л.с.','Бензин','Передний'],
    ['Ford','Focus',1050000,'Хэтчбек','1.6 л','125 л.с.','Бензин','Передний'],
    ['Ford','Mondeo',1550000,'Седан','2.0 л','199 л.с.','Бензин','Передний'],
    ['Ford','Kuga',1850000,'Кроссовер','1.5 л','150 л.с.','Бензин','Полный'],
    ['Ford','Explorer',3650000,'Кроссовер','3.0 л','249 л.с.','Бензин','Полный'],
    ['Geely','Coolray',1850000,'Кроссовер','1.5 л','147 л.с.','Бензин','Передний'],
    ['Geely','Atlas',2450000,'Кроссовер','2.0 л','200 л.с.','Бензин','Полный'],
    ['Geely','Monjaro',3850000,'Кроссовер','2.0 л','238 л.с.','Бензин','Полный'],
    ['Geely','Emgrand',1450000,'Седан','1.5 л','122 л.с.','Бензин','Передний'],
    ['Haval','Jolion',1950000,'Кроссовер','1.5 л','143 л.с.','Бензин','Передний'],
    ['Haval','F7',2350000,'Кроссовер','2.0 л','190 л.с.','Бензин','Полный'],
    ['Haval','Dargo',2950000,'Кроссовер','2.0 л','192 л.с.','Бензин','Полный'],
    ['Honda','Civic',1750000,'Седан','1.5 л','182 л.с.','Бензин','Передний'],
    ['Honda','Accord',2650000,'Седан','2.0 л','252 л.с.','Бензин','Передний'],
    ['Honda','CR-V',2850000,'Кроссовер','2.0 л','150 л.с.','Гибрид','Полный'],
    ['Hyundai','Solaris',1050000,'Седан','1.6 л','123 л.с.','Бензин','Передний'],
    ['Hyundai','Elantra',1750000,'Седан','2.0 л','150 л.с.','Бензин','Передний'],
    ['Hyundai','Sonata',2350000,'Седан','2.0 л','150 л.с.','Бензин','Передний'],
    ['Hyundai','Tucson',2650000,'Кроссовер','2.0 л','150 л.с.','Бензин','Полный'],
    ['Hyundai','Santa Fe',3450000,'Кроссовер','2.5 л','180 л.с.','Бензин','Полный'],
    ['Kia','Rio',1050000,'Седан','1.6 л','123 л.с.','Бензин','Передний'],
    ['Kia','Cerato',1550000,'Седан','2.0 л','150 л.с.','Бензин','Передний'],
    ['Kia','K5',2350000,'Седан','2.0 л','150 л.с.','Бензин','Передний'],
    ['Kia','Sportage',2650000,'Кроссовер','2.0 л','150 л.с.','Бензин','Полный'],
    ['Kia','Sorento',3550000,'Кроссовер','2.5 л','180 л.с.','Бензин','Полный'],
    ['Lada','Granta',750000,'Седан','1.6 л','90 л.с.','Бензин','Передний'],
    ['Lada','Vesta',1150000,'Седан','1.6 л','106 л.с.','Бензин','Передний'],
    ['Lada','Largus',1250000,'Универсал','1.6 л','106 л.с.','Бензин','Передний'],
    ['Lada','Niva Travel',1250000,'Кроссовер','1.7 л','80 л.с.','Бензин','Полный'],
    ['Mazda','Mazda 3',1750000,'Седан','2.0 л','150 л.с.','Бензин','Передний'],
    ['Mazda','Mazda 6',2350000,'Седан','2.5 л','194 л.с.','Бензин','Передний'],
    ['Mazda','CX-5',2850000,'Кроссовер','2.0 л','150 л.с.','Бензин','Полный'],
    ['Mercedes-Benz','A-Class',2350000,'Хэтчбек','1.3 л','163 л.с.','Бензин','Передний'],
    ['Mercedes-Benz','C-Class',3450000,'Седан','2.0 л','204 л.с.','Бензин','Задний'],
    ['Mercedes-Benz','E-Class',4650000,'Седан','2.0 л','197 л.с.','Дизель','Задний'],
    ['Mercedes-Benz','GLC',4250000,'Кроссовер','2.0 л','197 л.с.','Дизель','Полный'],
    ['Mitsubishi','ASX',1750000,'Кроссовер','2.0 л','150 л.с.','Бензин','Полный'],
    ['Mitsubishi','Outlander',2450000,'Кроссовер','2.4 л','167 л.с.','Бензин','Полный'],
    ['Mitsubishi','Pajero Sport',3650000,'Кроссовер','2.4 л','181 л.с.','Дизель','Полный'],
    ['Nissan','Almera',950000,'Седан','1.6 л','102 л.с.','Бензин','Передний'],
    ['Nissan','Qashqai',1950000,'Кроссовер','2.0 л','144 л.с.','Бензин','Передний'],
    ['Nissan','X-Trail',2550000,'Кроссовер','2.0 л','144 л.с.','Бензин','Полный'],
    ['Renault','Logan',850000,'Седан','1.6 л','102 л.с.','Бензин','Передний'],
    ['Renault','Arkana',1850000,'Кроссовер','1.3 л','150 л.с.','Бензин','Полный'],
    ['Renault','Duster',1550000,'Кроссовер','1.6 л','114 л.с.','Бензин','Полный'],
    ['Skoda','Rapid',1150000,'Лифтбек','1.6 л','110 л.с.','Бензин','Передний'],
    ['Skoda','Octavia',1950000,'Лифтбек','1.4 л','150 л.с.','Бензин','Передний'],
    ['Skoda','Superb',2750000,'Лифтбек','2.0 л','190 л.с.','Бензин','Передний'],
    ['Skoda','Kodiaq',3150000,'Кроссовер','2.0 л','180 л.с.','Бензин','Полный'],
    ['Toyota','Corolla',1650000,'Седан','1.6 л','122 л.с.','Бензин','Передний'],
    ['Toyota','Camry',2650000,'Седан','2.5 л','200 л.с.','Бензин','Передний'],
    ['Toyota','RAV4',3250000,'Кроссовер','2.5 л','199 л.с.','Гибрид','Полный'],
    ['Toyota','Land Cruiser',7250000,'Кроссовер','3.5 л','415 л.с.','Бензин','Полный'],
    ['Volkswagen','Polo',1050000,'Седан','1.6 л','110 л.с.','Бензин','Передний'],
    ['Volkswagen','Jetta',1550000,'Седан','1.4 л','150 л.с.','Бензин','Передний'],
    ['Volkswagen','Passat',2250000,'Седан','2.0 л','190 л.с.','Бензин','Передний'],
    ['Volkswagen','Tiguan',2850000,'Кроссовер','2.0 л','180 л.с.','Бензин','Полный'],
  ];
  const transmissions = ['Автомат','Механика','Робот','Вариатор'];
  const colors = ['Белый','Черный','Серый','Серебристый','Синий','Красный','Зелёный','Коричневый'];
  const descriptions = [
    'Демонстрационное предложение для проверки каталога, фильтров и сортировки.',
    'Тестовая карточка автомобиля с примерными характеристиками и параметрами.',
    'Пример объявления AutoSelect. Сведения сформированы автоматически для демонстрации интерфейса.',
    'Учебные данные: описание, год выпуска, пробег и цена используются для проверки сценариев поиска.',
    'Демонстрационный вариант для изучения карточки автомобиля и сравнения предложений.'
  ];
  const previouslyGenerated = Number(db.prepare('SELECT COUNT(*) AS n FROM listings WHERE seller_id=?').get(catalogSeller.id).n || 0);
  let randomState = (20261209 + Math.imul(previouslyGenerated + 1, 374761393)) >>> 0;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const int = (min, max) => min + Math.floor(random() * (max - min + 1));
  const insert = db.prepare(`INSERT INTO listings(
    seller_id,brand,model,year,price,mileage,engine,power,transmission,drive,body,fuel,color,description,status,created_at,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`);

  db.exec('BEGIN IMMEDIATE');
  try {
    const now = Date.now();
    for (let i = 0; i < toInsert; i++) {
      const spec = pick(vehicleCatalog);
      const [brand, model, basePrice, body, engine, power, fuel, drive] = spec;
      const year = int(2014, 2025);
      const ageFactor = 0.88 + ((year - 2014) * 0.018);
      const priceFactor = 0.82 + random() * 0.38;
      const price = Math.max(250000, Math.round((basePrice * ageFactor * priceFactor) / 10000) * 10000);
      const mileage = Math.round((Math.max(0, (2026 - year) * int(8500, 17500) + int(0, 28000))) / 1000) * 1000;
      const transmission = fuel === 'Электро' ? 'Автомат' : pick(transmissions);
      const createdAt = new Date(now - int(0, 730) * 86400000 - int(0, 86399) * 1000).toISOString().slice(0, 19).replace('T', ' ');
      const description = `Демонстрационное объявление №${previouslyGenerated + i + 1}. ${pick(descriptions)} Данные не являются реальным предложением о продаже и предназначены для тестирования AutoSelect.`;
      insert.run(
        catalogSeller.id, brand, model, year, price, mileage, engine, power,
        transmission, drive, body, fuel, pick(colors), description, createdAt, createdAt
      );
    }
    db.prepare("INSERT INTO app_meta(key,value) VALUES('demo_listings_target_100k_v1',?)").run(JSON.stringify({ target: targetTotal, inserted: toInsert, totalBefore }));
    db.exec('COMMIT');
    const totalAfter = Number(db.prepare('SELECT COUNT(*) AS n FROM listings').get().n || 0);
    console.log(`Добавлено ${toInsert.toLocaleString('ru-RU')} объявлений. Всего в базе: ${totalAfter.toLocaleString('ru-RU')}.`);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
seedAdditionalDemoListings();

function json(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', ...extraHeaders });
  res.end(payload);
}
function parseCookies(req) {
  const result = {};
  (req.headers.cookie || '').split(';').forEach(part => {
    const index = part.indexOf('=');
    if (index > -1) result[part.slice(0,index).trim()] = decodeURIComponent(part.slice(index+1).trim());
  });
  return result;
}
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function setSessionCookie(res, token) {
  const parts = [`autoselect_session=${encodeURIComponent(token)}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=604800'];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(res) {
  const parts = ['autoselect_session=', 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function currentUser(req) {
  const token = parseCookies(req).autoselect_session;
  if (!token) return null;
  return db.prepare(`SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>?`).get(tokenHash(token), Date.now()) || null;
}
function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash(token), userId, Date.now()+7*24*60*60*1000);
  setSessionCookie(res, token);
}
function requireAuth(req,res) {
  const user = currentUser(req);
  if (!user) { json(res,401,{error:'Для выполнения действия необходимо войти в аккаунт.'}); return null; }
  return user;
}
function requireAdmin(req,res) {
  const user = requireAuth(req,res);
  if (!user) return null;
  if (user.role !== 'admin') { json(res,403,{error:'Недостаточно прав для выполнения операции.'}); return null; }
  return user;
}
function validText(value,min,max) { return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max; }
function parseListingBody(body) {
  const fields = {
    brand:String(body.brand||'').trim(), model:String(body.model||'').trim(), year:Number(body.year),
    price:Number(body.price), mileage:Number(body.mileage), engine:String(body.engine||'').trim(),
    power:String(body.power||'').trim(), transmission:String(body.transmission||'').trim(),
    drive:String(body.drive||'').trim(), body:String(body.body||'').trim(), fuel:String(body.fuel||'').trim(),
    color:String(body.color||'').trim(), description:String(body.description||'').trim()
  };
  if (!validText(fields.brand,1,50) || !validText(fields.model,1,60)) throw new Error('Укажите марку и модель автомобиля.');
  if (!Number.isInteger(fields.year) || fields.year<1950 || fields.year>new Date().getFullYear()+1) throw new Error('Укажите корректный год выпуска.');
  if (!Number.isSafeInteger(fields.price) || fields.price<1) throw new Error('Цена должна быть положительным целым числом.');
  if (!Number.isSafeInteger(fields.mileage) || fields.mileage<0 || fields.mileage>2000000) throw new Error('Укажите корректный пробег.');
  for (const [key,label,max] of [['engine','двигатель',80],['transmission','коробку передач',80],['fuel','тип топлива',80],['description','описание',3000]]) {
    if (!validText(fields[key],1,max)) throw new Error(`Заполните поле «${label}».`);
  }
  return fields;
}
function savePhotos(listingId, photos) {
  if (!Array.isArray(photos)) return;
  if (photos.length > 6) throw new Error('Можно загрузить не более шести фотографий.');
  const insert = db.prepare('INSERT INTO listing_photos(listing_id,file_path,sort_order) VALUES(?,?,?)');
  const saved = [];
  try {
    photos.forEach((photo,index) => {
      if (!photo || !['image/jpeg','image/png','image/webp'].includes(photo.mime)) throw new Error('Разрешены только изображения JPG, PNG и WebP.');
      const base64 = String(photo.data || '').replace(/^data:[^;]+;base64,/, '');
      if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Не удалось прочитать один из файлов изображения.');
      const buffer = Buffer.from(base64,'base64');
      if (!buffer.length || buffer.length > 5*1024*1024) throw new Error('Размер каждой фотографии не должен превышать 5 МБ.');
      const ext = photo.mime==='image/jpeg'?'.jpg':photo.mime==='image/png'?'.png':'.webp';
      const magicOk = photo.mime==='image/jpeg' ? buffer[0]===0xff && buffer[1]===0xd8 && buffer[2]===0xff
        : photo.mime==='image/png' ? buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
        : buffer.subarray(0,4).toString()==='RIFF' && buffer.subarray(8,12).toString()==='WEBP';
      if (!magicOk) throw new Error('Файл не соответствует указанному формату изображения.');
      const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
      fs.writeFileSync(path.join(UPLOADS,filename),buffer,{flag:'wx'});
      const filePath = `/uploads/${filename}`;
      saved.push(path.join(UPLOADS,filename));
      insert.run(listingId,filePath,index);
    });
  } catch (error) {
    saved.forEach(file=>{try{fs.unlinkSync(file)}catch{}});
    throw error;
  }
}
function removeListingFiles(id) {
  const photos = db.prepare('SELECT file_path FROM listing_photos WHERE listing_id=?').all(id);
  for (const photo of photos) {
    const name = path.basename(photo.file_path);
    try { fs.unlinkSync(path.join(UPLOADS,name)); } catch {}
  }
}
function getListing(id) {
  const row = db.prepare(`SELECT l.*,u.name AS seller_name,
    (SELECT file_path FROM listing_photos p WHERE p.listing_id=l.id ORDER BY p.sort_order,p.id LIMIT 1) AS photo
    FROM listings l JOIN users u ON u.id=l.seller_id WHERE l.id=?`).get(id);
  if (!row) return null;
  const photos = db.prepare('SELECT file_path FROM listing_photos WHERE listing_id=? ORDER BY sort_order,id').all(id).map(p=>p.file_path);
  return { id:row.id,sellerId:row.seller_id,sellerName:row.seller_name,brand:row.brand,model:row.model,year:row.year,price:row.price,
    mileage:row.mileage,engine:row.engine,power:row.power,transmission:row.transmission,drive:row.drive,body:row.body,fuel:row.fuel,
    color:row.color,description:row.description,status:row.status,moderationNote:row.moderation_note,createdAt:row.created_at,
    photo:row.photo||null,photos };
}
function listingRows(where, params, order='l.created_at DESC', limit=100, offset=0) {
  return db.prepare(`SELECT l.*,u.name AS seller_name,(SELECT file_path FROM listing_photos p WHERE p.listing_id=l.id ORDER BY p.sort_order,p.id LIMIT 1) AS photo
    FROM listings l JOIN users u ON u.id=l.seller_id WHERE ${where} ORDER BY ${order}, l.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    .map(row=>({ id:row.id,sellerId:row.seller_id,sellerName:row.seller_name,brand:row.brand,model:row.model,year:row.year,price:row.price,
      mileage:row.mileage,engine:row.engine,power:row.power,transmission:row.transmission,drive:row.drive,body:row.body,fuel:row.fuel,
      color:row.color,description:row.description,status:row.status,moderationNote:row.moderation_note,createdAt:row.created_at,photo:row.photo||null,photos:[] }));
}
async function readJson(req) {
  return new Promise((resolve,reject)=>{
    let raw=''; let size=0;
    req.on('data',chunk=>{ size+=chunk.length; if(size>46*1024*1024){ reject(new Error('Размер запроса слишком велик.')); req.destroy(); return; } raw+=chunk.toString('utf8'); });
    req.on('end',()=>{ if(!raw) return resolve({}); try { resolve(JSON.parse(raw)); } catch { reject(new Error('Некорректный формат данных.')); } });
    req.on('error',reject);
  });
}
function methodNotAllowed(res) { json(res,405,{error:'Метод не поддерживается.'}); }

async function handleApi(req,res,url) {
  const pathname = url.pathname;
  const method = req.method;
  if (pathname==='/api/health' && method==='GET') {
    const counts = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM listings").get();
    return json(res,200,{ok:true,service:'AutoSelect API',database:'SQLite',totalListings:counts.total,activeListings:counts.active || 0});
  }

  if (pathname==='/api/auth/register' && method==='POST') {
    const body = await readJson(req); const {name,email,password}=body;
    if(!validText(name,2,80)) return json(res,400,{error:'Имя должно содержать от 2 до 80 символов.'});
    if(!validText(email,5,120)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res,400,{error:'Укажите корректный адрес электронной почты.'});
    if(typeof password!=='string'||password.length<8||password.length>100) return json(res,400,{error:'Пароль должен содержать не менее 8 символов.'});
    try {
      const result=db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(name.trim(),email.trim().toLowerCase(),hashPassword(password),'user');
      const user=db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(Number(result.lastInsertRowid));
      createSession(user.id,res); return json(res,201,{user});
    } catch(error) { if(String(error.message).includes('UNIQUE')) return json(res,409,{error:'Пользователь с таким e-mail уже зарегистрирован.'}); throw error; }
  }
  if (pathname==='/api/auth/login' && method==='POST') {
    const ip=req.socket.remoteAddress || 'unknown'; const now=Date.now();
    const recent=(authAttempts.get(ip)||[]).filter(ts=>now-ts<15*60*1000);
    if(recent.length>=12){authAttempts.set(ip,recent);return json(res,429,{error:'Слишком много попыток входа. Повторите позже.'});}
    recent.push(now);authAttempts.set(ip,recent);
    const body=await readJson(req); const {email,password}=body;
    if(!validText(email,3,120)||typeof password!=='string') return json(res,400,{error:'Введите e-mail и пароль.'});
    const user=db.prepare('SELECT * FROM users WHERE email=? COLLATE NOCASE').get(email.trim());
    if(!user||!verifyPassword(password,user.password_hash)) return json(res,401,{error:'Неверный e-mail или пароль.'});
    createSession(user.id,res); return json(res,200,{user:{id:user.id,name:user.name,email:user.email,role:user.role}});
  }
  if (pathname==='/api/auth/logout' && method==='POST') {
    const token=parseCookies(req).autoselect_session;
    if(token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));
    clearSessionCookie(res); return json(res,200,{ok:true});
  }
  if (pathname==='/api/me' && method==='GET') return json(res,200,{user:currentUser(req)});

  if (pathname==='/api/listings' && method==='GET') {
    const clauses=["l.status='active'"]; const params=[];
    for(const key of ['brand','transmission','fuel','color','body']) if(url.searchParams.get(key)){clauses.push(`l.${key}=?`);params.push(url.searchParams.get(key));}
    if(url.searchParams.get('model')){clauses.push('l.model LIKE ?');params.push(`%${url.searchParams.get('model').slice(0,60)}%`);}
    if(url.searchParams.get('search')){clauses.push('(l.brand LIKE ? OR l.model LIKE ? OR l.description LIKE ?)');const term=`%${url.searchParams.get('search').slice(0,80)}%`;params.push(term,term,term);}
    for(const [key,op,column] of [['priceMin','>=','price'],['priceMax','<=','price'],['yearMin','>=','year'],['yearMax','<=','year'],['mileageMax','<=','mileage']]){
      const value=url.searchParams.get(key); if(value!==null&&value!==''){const n=Number(value);if(Number.isFinite(n)){clauses.push(`l.${column}${op}?`);params.push(n);}}
    }
    const sortMap={newest:'l.created_at DESC',priceAsc:'l.price ASC',priceDesc:'l.price DESC',yearDesc:'l.year DESC',mileageAsc:'l.mileage ASC'};
    const where = clauses.join(' AND ');
    const rawPage = Number(url.searchParams.get('page') || 1);
    const rawLimit = Number(url.searchParams.get('limit') || 24);
    const requestedPage = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1;
    const pageSize = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 48) : 24;
    const total = db.prepare(`SELECT COUNT(*) AS n FROM listings l WHERE ${where}`).get(...params).n;
    const totalPages = Math.ceil(total / pageSize);
    const page = totalPages ? Math.min(requestedPage, totalPages) : 1;
    const items = listingRows(where, params, sortMap[url.searchParams.get('sort')] || sortMap.newest, pageSize, (page - 1) * pageSize);
    return json(res,200,{items,total,page,pageSize,totalPages});
  }
  const listingMatch=pathname.match(/^\/api\/listings\/(\d+)$/);
  if(listingMatch&&method==='GET'){
    const item=getListing(Number(listingMatch[1])); const user=currentUser(req);
    if(!item|| (item.status!=='active' && (!user||(item.sellerId!==user.id&&user.role!=='admin')))) return json(res,404,{error:'Объявление не найдено.'});
    return json(res,200,{item});
  }
  if(pathname==='/api/listings'&&method==='POST'){
    const user=requireAuth(req,res);if(!user)return;
    const body=await readJson(req);let fields;
    try{fields=parseListingBody(body);}catch(error){return json(res,400,{error:error.message});}
    const result=db.prepare(`INSERT INTO listings(seller_id,brand,model,year,price,mileage,engine,power,transmission,drive,body,fuel,color,description,status)
      VALUES(@seller_id,@brand,@model,@year,@price,@mileage,@engine,@power,@transmission,@drive,@body,@fuel,@color,@description,'pending')`).run({seller_id:user.id,...fields});
    const id=Number(result.lastInsertRowid);
    try { savePhotos(id,body.photos||[]); } catch(error) { db.prepare('DELETE FROM listings WHERE id=?').run(id); throw error; }
    return json(res,201,{item:getListing(id),message:'Объявление отправлено на модерацию.'});
  }
  const patchListing=pathname.match(/^\/api\/listings\/(\d+)$/);
  if(patchListing&&method==='PATCH'){
    const user=requireAuth(req,res);if(!user)return;const id=Number(patchListing[1]);
    const existing=db.prepare('SELECT seller_id FROM listings WHERE id=?').get(id);if(!existing)return json(res,404,{error:'Объявление не найдено.'});
    if(existing.seller_id!==user.id&&user.role!=='admin')return json(res,403,{error:'Можно изменять только собственные объявления.'});
    const body=await readJson(req);let fields;try{fields=parseListingBody(body);}catch(error){return json(res,400,{error:error.message});}
    db.prepare(`UPDATE listings SET brand=@brand,model=@model,year=@year,price=@price,mileage=@mileage,engine=@engine,power=@power,transmission=@transmission,
      drive=@drive,body=@body,fuel=@fuel,color=@color,description=@description,status='pending',moderation_note='',updated_at=datetime('now') WHERE id=@id`).run({...fields,id});
    return json(res,200,{item:getListing(id),message:'Изменения сохранены и отправлены на повторную модерацию.'});
  }
  if(patchListing&&method==='DELETE'){
    const user=requireAuth(req,res);if(!user)return;const id=Number(patchListing[1]);
    const existing=db.prepare('SELECT seller_id FROM listings WHERE id=?').get(id);if(!existing)return json(res,404,{error:'Объявление не найдено.'});
    if(existing.seller_id!==user.id&&user.role!=='admin')return json(res,403,{error:'Можно удалять только собственные объявления.'});
    removeListingFiles(id);db.prepare('DELETE FROM listings WHERE id=?').run(id);return json(res,200,{ok:true});
  }
  if(pathname==='/api/me/listings'&&method==='GET'){
    const user=requireAuth(req,res);if(!user)return;const items=listingRows('l.seller_id=?',[user.id],'l.created_at DESC');
    for(const item of items)item.photos=db.prepare('SELECT file_path FROM listing_photos WHERE listing_id=? ORDER BY sort_order,id').all(item.id).map(p=>p.file_path);
    return json(res,200,{items});
  }
  if(pathname==='/api/favorites'&&method==='GET'){
    const user=requireAuth(req,res);if(!user)return;
    const items=listingRows("l.status='active' AND l.id IN (SELECT listing_id FROM favorites WHERE user_id=?)",[user.id],'l.created_at DESC');return json(res,200,{items});
  }
  const favoriteMatch=pathname.match(/^\/api\/favorites\/(\d+)$/);
  if(favoriteMatch&&method==='POST'){
    const user=requireAuth(req,res);if(!user)return;const id=Number(favoriteMatch[1]);
    if(!db.prepare("SELECT id FROM listings WHERE id=? AND status='active'").get(id))return json(res,404,{error:'Объявление не найдено.'});
    db.prepare('INSERT OR IGNORE INTO favorites(user_id,listing_id) VALUES(?,?)').run(user.id,id);return json(res,200,{ok:true});
  }
  if(favoriteMatch&&method==='DELETE'){
    const user=requireAuth(req,res);if(!user)return;db.prepare('DELETE FROM favorites WHERE user_id=? AND listing_id=?').run(user.id,Number(favoriteMatch[1]));return json(res,200,{ok:true});
  }
  const inquiryMatch=pathname.match(/^\/api\/listings\/(\d+)\/inquiries$/);
  if(inquiryMatch&&method==='POST'){
    const user=requireAuth(req,res);if(!user)return;const listing=db.prepare("SELECT id,seller_id FROM listings WHERE id=? AND status='active'").get(Number(inquiryMatch[1]));
    if(!listing)return json(res,404,{error:'Объявление не найдено.'});if(listing.seller_id===user.id)return json(res,400,{error:'Нельзя отправить запрос самому себе.'});
    const body=await readJson(req);const message=String(body.message||'').trim();if(!validText(message,5,1000))return json(res,400,{error:'Сообщение должно содержать от 5 до 1000 символов.'});
    db.prepare('INSERT INTO inquiries(listing_id,sender_id,seller_id,message) VALUES(?,?,?,?)').run(listing.id,user.id,listing.seller_id,message);
    return json(res,201,{ok:true,message:'Сообщение отправлено продавцу.'});
  }
  if(pathname==='/api/me/inquiries'&&method==='GET'){
    const user=requireAuth(req,res);if(!user)return;
    const rows=db.prepare(`SELECT i.*,l.brand,l.model,l.year,s.name AS seller_name,u.name AS sender_name FROM inquiries i
      JOIN listings l ON l.id=i.listing_id JOIN users s ON s.id=i.seller_id JOIN users u ON u.id=i.sender_id
      WHERE i.sender_id=? OR i.seller_id=? ORDER BY i.created_at DESC LIMIT 100`).all(user.id,user.id);
    const items=rows.map(row=>({id:row.id,listingId:row.listing_id,title:`${row.brand} ${row.model} ${row.year}`,senderName:row.sender_name,sellerName:row.seller_name,message:row.message,createdAt:row.created_at,incoming:row.seller_id===user.id}));
    return json(res,200,{items});
  }
  if(pathname==='/api/admin/stats'&&method==='GET'){
    const user=requireAdmin(req,res);if(!user)return;
    const counts=db.prepare(`SELECT SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status='rejected' THEN 1 ELSE 0 END) AS rejected,COUNT(*) AS total FROM listings`).get();
    const users=db.prepare('SELECT COUNT(*) AS total FROM users').get().total;return json(res,200,{...counts,users});
  }
  if(pathname==='/api/admin/listings'&&method==='GET'){
    const user=requireAdmin(req,res);if(!user)return;
    const allowed=['pending','active','rejected','sold','archived'];
    const status=allowed.includes(url.searchParams.get('status'))?url.searchParams.get('status'):'pending';
    const rawPage=Number(url.searchParams.get('page') || 1);
    const rawLimit=Number(url.searchParams.get('limit') || 24);
    const page=Number.isSafeInteger(rawPage)&&rawPage>0?Math.min(rawPage,100000):1;
    const pageSize=Number.isSafeInteger(rawLimit)&&rawLimit>0?Math.min(rawLimit,48):24;
    const total=Number(db.prepare('SELECT COUNT(*) AS n FROM listings WHERE status=?').get(status).n || 0);
    const items=listingRows('l.status=?',[status],'l.created_at ASC',pageSize,(page-1)*pageSize);
    return json(res,200,{items,total,page,pageSize,totalPages:Math.ceil(total/pageSize)});
  }
  const reviewMatch=pathname.match(/^\/api\/admin\/listings\/(\d+)\/review$/);
  if(reviewMatch&&method==='PATCH'){
    const user=requireAdmin(req,res);if(!user)return;const body=await readJson(req);const status=body.status;const note=String(body.note||'').trim();
    if(!['active','rejected'].includes(status))return json(res,400,{error:'Решение должно быть «Опубликовать» или «Отклонить».'});
    if(note.length>500)return json(res,400,{error:'Комментарий должен быть не длиннее 500 символов.'});
    const result=db.prepare("UPDATE listings SET status=?,moderation_note=?,updated_at=datetime('now') WHERE id=? AND status='pending'").run(status,note,Number(reviewMatch[1]));
    if(!result.changes)return json(res,404,{error:'Ожидающее модерации объявление не найдено.'});return json(res,200,{ok:true,message:status==='active'?'Объявление опубликовано.':'Объявление отклонено.'});
  }
  return json(res,404,{error:'API-маршрут не найден.'});
}

const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml' };
function serveStatic(req,res,url) {
  let pathname;
  try { pathname=decodeURIComponent(url.pathname); } catch { res.writeHead(400);res.end('Bad URL');return; }
  if(pathname==='/')pathname='/index.html';
  const base=pathname.startsWith('/uploads/')?UPLOADS:PUBLIC;
  const relative=pathname.startsWith('/uploads/')?pathname.slice('/uploads/'.length):pathname.replace(/^\//,'');
  const target=path.resolve(base,relative);
  if(!target.startsWith(base+path.sep) && target!==base){res.writeHead(403);res.end('Forbidden');return;}
  fs.readFile(target,(error,data)=>{
    if(error){res.writeHead(error.code==='ENOENT'?404:500,{'Content-Type':'text/plain; charset=utf-8'});res.end('Файл не найден');return;}
    const ext=path.extname(target).toLowerCase();
    res.writeHead(200,{'Content-Type':MIME[ext]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':ext==='.html'?'no-cache':'public, max-age=3600'});res.end(req.method==='HEAD'?undefined:data);
  });
}

const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  let url;
  try { url=new URL(req.url,'http://localhost'); } catch { res.writeHead(400);res.end('Bad request');return; }
  if(url.pathname.startsWith('/api/')){
    try { await handleApi(req,res,url); }
    catch(error){ console.error('API error:',error); if(!res.headersSent)json(res,400,{error:error.message||'Ошибка запроса.'}); }
    return;
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Content-Type':'text/plain; charset=utf-8'});res.end('Method not allowed');return;}
  serveStatic(req,res,url);
});

setInterval(()=>db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now()),60*60*1000).unref();
server.listen(PORT,()=>{
  console.log(`\nAutoSelect запущен: http://localhost:${PORT}`);
  console.log(`SQLite: ${DB_FILE}`);
  const listingCount = Number(db.prepare('SELECT COUNT(*) AS n FROM listings').get().n || 0);
  console.log(`Объявлений в базе: ${listingCount.toLocaleString('ru-RU')}`);
  if(db.prepare('SELECT COUNT(*) AS n FROM users').get().n>0){
    console.log(`Учетная запись администратора задаётся при первом запуске через ADMIN_EMAIL и ADMIN_PASSWORD в .env.`);
  }
});
process.on('SIGINT',()=>{server.close(()=>{db.close();process.exit(0);});});
process.on('SIGTERM',()=>{server.close(()=>{db.close();process.exit(0);});});
