# UPGRADER — самый простой запуск через GitHub и Render

**Node.js и Docker на компьютере устанавливать не нужно.** Компьютер нужен только, чтобы распаковать архив и загрузить файлы на GitHub. Сам сайт, бот и база будут работать на Render.

## 1. Загрузить проект на GitHub

1. Скачай `UPGRADER-project.zip` и распакуй его. Внутри открой папку `upgrader`.
2. На [GitHub](https://github.com/) создай новый репозиторий, например `upgrader`. Лучше выбрать **Private**. Не добавляй при создании README, `.gitignore` или License — репозиторий должен быть пустым.
3. Открой созданный репозиторий → **Add file → Upload files**.
4. В Проводнике Windows открой папку `upgrader`, выдели **всё её содержимое** (включая папки `client` и `server`), затем перетащи выделенное в область загрузки GitHub. Не перетаскивай саму папку `upgrader`, иначе `render.yaml` окажется на уровень ниже корня репозитория.
5. Внизу введи сообщение `Initial UPGRADER release` и нажми **Commit changes**.

В корне репозитория должны сразу быть видны `render.yaml`, `package.json`, папки `client` и `server`.

## 2. Создать приложение на Render

1. Открой [Render Dashboard](https://dashboard.render.com/) и подключи GitHub, если попросит.
2. Нажми **New → Blueprint**.
3. Выбери репозиторий `upgrader` и нажми **Apply**.
4. При первом создании Blueprint Render попросит заполнить две переменные:
   - `BOT_TOKEN` — токен своего бота из официального `@BotFather` после команды `/newbot`.
   - `ADMIN_TELEGRAM_IDS` — твой числовой Telegram ID. Узнать его можно у `@userinfobot` или командой `/id` в этом боте после запуска.
5. Подтверди создание ресурсов и дождись статуса **Live**.

Остальные важные переменные заполняются автоматически: `DATABASE_URL` берётся из созданной PostgreSQL, `TELEGRAM_WEBHOOK_SECRET` генерируется Render, а публичный адрес приложения Render передаёт серверу сам.

## 3. Открыть сайт и бота

1. В Render открой созданный Web Service и скопируй его адрес вида `https://upgrader-app-....onrender.com`.
2. Проверь адрес `/api/health`, например `https://ТВОЙ-АДРЕС.onrender.com/api/health`. Успешный ответ содержит `"ok": true`, `"database": "connected"` и `"telegram": true`.
3. Открой своего бота в Telegram и отправь `/start`. Бот покажет кнопку открытия UPGRADER; сервер также настраивает кнопку Mini App в меню.

## 4. Платежи

Оплата оставлена без изменений: Telegram Stars (`XTR`) за фиксированные цифровые наборы. Сервер проверяет предварительный запрос, а товар начисляет только после настоящего Telegram-события `successful_payment`. Нажатие кнопки и открытие счёта не считаются оплатой. Настоящая платёжная операция в этом проекте ещё не проводилась — сначала проверь её в тестовой среде Telegram.

## Важно о расходах и данных

Текущий `render.yaml` использует платный план веб-сервиса `starter` и PostgreSQL с планом по умолчанию `0.1c-256mb`; Render может выставлять за них счёт. Перед подтверждением Blueprint посмотри стоимость ресурсов в интерфейсе Render. Не переключай базу на Free для постоянной эксплуатации: Free Postgres удаляется после 30 дней, а Free Web Service засыпает после 15 минут бездействия. Бесплатный режим годится только для краткого ознакомления.

## Если деплой не стартовал

- Убедись, что `render.yaml` находится в корне GitHub-репозитория, рядом с `package.json`.
- В Render открой **Events** и **Logs** и посмотри первую ошибку сборки или запуска.
- Проверь, что `BOT_TOKEN` скопирован полностью и без пробелов по краям.
- Не публикуй токен в GitHub, сообщениях, скриншотах или `.env`.

Официальные инструкции: [Render Blueprints](https://render.com/docs/blueprint-spec), [Render environment variables](https://render.com/docs/configure-environment-variables), [GitHub upload files](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository), [Telegram Bot API](https://core.telegram.org/bots/api).
