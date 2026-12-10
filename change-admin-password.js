'use strict';

// One-time password reset utility for AutoSelect.
// Place this file next to server.js, then run: node change-admin-password.js
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;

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
loadEnv(path.join(ROOT, '.env'));

function prompt(question, masked = false) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== 'function') {
      reject(new Error('Запустите скрипт в интерактивном терминале VS Code или PowerShell.'));
      return;
    }

    let value = '';
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();

    const finish = (error) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') return finish(new Error('Операция отменена.'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0008' || char === '\u007f') {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        // ASCII characters are recommended for passwords for reliable keyboard entry.
        if (char >= ' ' && char <= '~') {
          value += char;
          process.stdout.write(masked ? '*' : char);
        }
      }
    };
    input.on('data', onData);
  });
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}

async function main() {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Откройте обычный интерактивный терминал VS Code или PowerShell и повторите запуск.');
  }

  const dbFile = path.resolve(ROOT, process.env.DB_FILE || './data/autoselect.sqlite');
  if (!fs.existsSync(dbFile)) {
    throw new Error(`База данных не найдена: ${dbFile}. Сначала запустите AutoSelect, чтобы создать её.`);
  }

  console.log('Сброс пароля администратора AutoSelect');
  console.log('Перед продолжением остановите сервер AutoSelect сочетанием Ctrl + C.\n');

  const emailInput = await prompt('E-mail администратора [admin@autoselect.local]: ');
  const email = (emailInput || 'admin@autoselect.local').trim().toLowerCase();
  const password = await prompt('Новый пароль (минимум 12 символов): ', true);
  const confirmation = await prompt('Повторите новый пароль: ', true);

  if (password.length < 12) throw new Error('Пароль должен содержать минимум 12 символов.');
  if (password !== confirmation) throw new Error('Пароли не совпадают.');

  const db = new DatabaseSync(dbFile);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    const admin = db.prepare("SELECT id, email FROM users WHERE email = ? COLLATE NOCASE AND role = 'admin'").get(email);
    if (!admin) throw new Error(`Администратор ${email} не найден. Проверьте e-mail.`);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), admin.id);
      // Invalidate all active sessions for this admin, so every device must sign in again.
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(admin.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    console.log(`\nПароль администратора ${admin.email} успешно изменён.`);
    console.log('Все активные сеансы администратора завершены. Войдите заново с новым паролем.');
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(`\nОшибка: ${error.message}`);
  process.exitCode = 1;
});
