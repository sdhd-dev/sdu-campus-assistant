# Бесплатный deployment: Vercel + Neon

Подготовлена схема для учебной демонстрации: React и Django на одном домене
Vercel, PostgreSQL на Neon. Отдельную виртуальную машину AWS арендовать не нужно.
На 6 декабря 2026 у [Vercel Hobby](https://vercel.com/docs/plans/hobby) есть
бесплатный план для личных некоммерческих проектов; у
[Neon Free](https://neon.com/docs/introduction/plans) — бесплатная PostgreSQL с
лимитами использования. При росте нагрузки потребуется пересмотреть тариф.
Платные OpenAI API-вызовы не становятся бесплатными от выбора хостинга.

## Где что работает

- `vercel.json` и `pyproject.toml`: один Django WSGI function, до 300 секунд.
- `scripts/build_vercel.py`: npm ci, Vite build, копирование index.html в Django.
  Native Vercel Django выполняет collectstatic; изображения кампуса/3D/JS/CSS
  раздаются через CDN. Root rewrites сохраняют существующие адреса приложения.
- `DATABASE_URL`: managed PostgreSQL, production принудительно использует
  `sslmode=verify-full` и CA bundle. Серверные курсоры отключены для pooled URL.
- `CAMPUS_MEDIA_STORAGE=database`: небольшие фотографии хранятся приватными
  бинарными записями StoredPhotoFile в PostgreSQL. Ephemeral filesystem Vercel
  не используется для загруженных фотографий. Они входят в квоту базы.
  Входной файл ограничен 4 MB, чтобы multipart-запрос помещался в
  [лимит Vercel Hobby 4.5 MB](https://vercel.com/docs/functions/limitations#request-body-size).
- Cookie-сессии и шифрованные SDU-токены также хранятся в PostgreSQL.
- Django Admin доступен по `/admin/`; модерация не требует отдельного frontend.

Основание конфигурации: [native Django on Vercel](https://vercel.com/docs/frameworks/full-stack/django),
[Python runtime](https://vercel.com/docs/functions/runtimes/python),
[Neon pgvector](https://neon.com/docs/extensions/pgvector).

## Порядок первого релиза

1. Владелец входит в Vercel на Hobby и создаёт бесплатную Neon PostgreSQL.
   Выбирается постоянный production-домен `*.vercel.app`; собственный домен покупать не обязательно.
2. Скопировать `deploy/production.env.example` в игнорируемую
   `.local/release/production.env`, установить права `600`. Заполнить DATABASE_URL,
   новый DJANGO_SECRET_KEY, точные PUBLIC_ORIGIN/DJANGO_ALLOWED_HOSTS и серверные
   интеграционные ключи. Не переносить в production всю локальную `.env`.
3. Выполнить migration и импорт **только в новую пустую облачную БД**:

```sh
python scripts/release.py --env-file .local/release/production.env migrate
python scripts/release.py --env-file .local/release/production.env import-catalog \
  --catalog .local/release/catalog-20261206.json
python scripts/release.py --env-file .local/release/production.env create-admin
python scripts/release.py --env-file .local/release/production.env check
```

4. Установить те же server environment variables в Vercel. Зарегистрировать
   отдельный SDU client для точного production callback, задать его ID и ключ
   Fernet, затем `SDU_ENABLED=true`. Локальный client_id не подходит для другого callback.
   Для Google sign-in добавить production origin в разрешённые Google origins.
5. Запустить `vercel deploy --prod` из корня репозитория и проверить URL.
   Миграции/импорт не входят в build hook, поэтому повторный deploy не перезатирает данные.
6. На публичном URL проверить health, регистрацию/вход, поиск, staff/services,
   чат→карту, 3D, My SDU и приватную загрузку→admin approval→публикацию.
   Затем открыть тот же URL на настоящем телефоне.

CLI установлен локально в `.local/vercel-cli`; он требует входа владельца.
Анонимный временный deploy не используется для production данных и секретов.
Публичный deploy выполнен 6 декабря 2026:
[SDU Campus Assistant](https://sdu-campus-assistant-jade.vercel.app).
Проект `aishuaats-projects/sdu-campus-assistant`, Neon `sdu-campus-db`, план Free,
production function и база в регионе Frankfurt. Настоящие HTTP/браузерные
проверки завершены после исправления native Django collectstatic.
Root `manage.py` нужен для обнаружения вложенного Django-проекта сборщиком.

Vercel CLI 68.6.0 доступен через `~/.local/bin/vercel`; существующая CLI
авторизация сохранена в `.local/vercel-config` и не копировалась в новый каталог:

```sh
vercel --global-config .local/vercel-config whoami
vercel --global-config .local/vercel-config deploy --prod
```

Плагин с Vercel guidance установлен для Codex. Общий MCP endpoint
`https://mcp.vercel.com` добавлен в пользовательскую конфигурацию Codex и прошёл
OAuth. Его tools не загрузились в уже открытый сеанс; `search_vercel_documentation`
и `list_teams` через MCP ещё не выполнялись. Для этой проверки нужен новый сеанс
или перезапуск клиента; публикация и проверки сайта выполнены через CLI.

## Данные и почта

`export_public_catalog` экспортирует только фиксированный список campus моделей
и публичный FAQ с embeddings. В экспорт не попадают users, password hashes,
sessions, SDU connections, pending photos и suggestions. В текущем снимке
1 734 записи, включая 269 кабинетов, 415 записей преподавателей и 4 службы.
Импорт в новую локальную и production Neon БД проверен на точное совпадение
всех записей. Production admin создан отдельно для владельца; локальные
аккаунты и password hashes не переносились. Данные нового входа сохранены
приватно в `.local/release/admin-access.json`; пароль не публикуется в отчёте.

SMTP пока не настроен. Для email verification и кодов 2FA нужен рабочий SMTP
отправитель; console backend нельзя выдавать за доставку писем на публичном сайте.
До настройки SMTP university email verification скрывается пустыми
UNIVERSITY_*_DOMAINS; SDU_STUDENT_DOMAINS может работать отдельно.
Email-2FA нельзя демонстрировать как прошедшую живую доставку до проверки SMTP.

## Откат

Перед SDU-доработкой сохранены локальные приватные снимки:
`.local/before-sdu-20261206/working-tree.tar.gz` и `database.json`.
Их нельзя публиковать: они содержат локальные конфигурации и аккаунты.

Самый быстрый обратимый шаг — `SDU_ENABLED=false` и redeploy: обычный вход,
поиск, карта и чат продолжают работать. Для frontend отката после публикации
используется предыдущий Vercel deployment. База откатывается отдельно: новый
deployment не возвращает прежние данные автоматически.

Проверенная исходная production-версия этого релиза:
`sdu-campus-assistant-aon0rw2dp-aishuaats-projects.vercel.app`.
Самый первый deployment `...qhisnza0b...` имел ошибку collectstatic и не является
рабочей точкой отката. Для отключения SDU предпочтителен feature flag без отката
всего приложения.

Новые миграции добавляют nullable источник affiliation, SDU tables и photo storage.
Не откатывать схему автоматически, пока в ней есть активные SDU-соединения или
новые фотографии. Сначала отключить SDU, отозвать токены, сохранить свежую
резервную копию production, затем проверять откат на копии базы.
Восстановление всего локального database.json поверх production не предусмотрено.
