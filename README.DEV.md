# Локальная разработка ormas.pro

Репозиторий содержит только WordPress-тему. Для локального запуска в `docker-compose.yml`
поднимается полноценный WordPress, база MariaDB, Mailpit для писем и одноразовый
контейнер, который сам устанавливает WordPress, активирует тему и создаёт тестовые страницы.

## Быстрый старт

Требуется Docker с плагином Compose.

```bash
cp .env.example .env   # уже создан локально; можно изменить порты и пароли
make up
```

После запуска:

- Публичный адрес: <https://ormas.dev.inteli-dev.ru> (Traefik + Let's Encrypt,
  A-запись домена смотрит на сервер)
- Локально на сервере: <http://localhost:8083> (редиректит на публичный адрес)
- Сайт: <http://localhost:8083>
- Админка: <http://localhost:8083/wp-admin/>
  - логин: `admin`
  - пароль: `admin`
- Письма (Mailpit): <http://localhost:8026>

Порт меняется через `WP_PORT` и `WP_URL` в `.env`. Сайт слушает только `127.0.0.1`,
наружу не публикуется. База данных доступна только внутри Docker-сети.
Если ваш UID/GID не `1000`, поменяйте `LOCAL_UID`/`LOCAL_GID` в `.env`, чтобы
Composer создавал `vendor/` с правильным владельцем.

## Как это работает

- `composer` — ставит зависимости темы (`htmlburger/carbon-fields`) в `vendor/`.
- `wordpress` — официальный образ WordPress + Apache; код темы примонтирован из репозитория,
  поэтому изменения PHP/CSS/JS видны сразу.
- `wp-init` — ждёт готовности базы и `wp-config.php`, затем выполняет `wp core install`,
  активирует тему и плагины `cyr2lat` и `svg-support`, создаёт страницы услуг и служебные
  страницы. Скрипт идемпотентен.
- `db` — MariaDB с именованным томом `ormas-pro_db_data`.
- `mailpit` — перехватывает письма через SMTP; WordPress настроен на `mailpit:1025`.

## Команды

```bash
make ps                 # состояние контейнеров
make logs               # логи WordPress и инициализации
make test               # smoke-тесты сайта, темы, страниц и писем
make seed               # заполнить все Carbon Fields тестовыми данными и изображениями
make down               # остановить
make reset              # остановить и удалить базу/файлы WordPress (тома)
make wp CMD="theme list"
make wp CMD="plugin list"
```

Полный сброс и повторная установка:

```bash
make reset
make up
```

## Разработка темы

Точка входа темы — `functions.php`. Стили и скрипты лежат в `assets/`, Carbon Fields —
в `inc/custom-fields/`, шаблоны — в `templates/` и `template-parts/`.

Composer-зависимости переустанавливаются автоматически при изменении `composer.lock`.
Node-зависимости не нужны: собранные CSS/JS уже лежат в `assets/`.

Логи PHP: `wordpress/wp-content/debug.log` внутри контейнера или
`docker compose exec wordpress tail -f wp-content/debug.log`.

После первоначальной установки база содержит только тестовые страницы и одну запись.
Чтобы заполнить все Carbon Fields, создать специалистов, цены, материалы, блог,
изображения и меню, выполните:

```bash
make seed
```

Сидер идемпотентен: повторный запуск обновляет те же записи и переиспользует
загруженные изображения. Скрипт находится в `docker/seed-demo.php`.

Форма обратной связи отправляет письма через Mailpit. После отправки формы
письмо появится на <http://localhost:8026>.

## Production deploy (SSH)

Production runs on an aaPanel server: WordPress at `/www/wwwroot/ormas.pro`, the theme is a
git clone at `wp-content/themes/ormas-pro` tracking `master` on GitHub.

Access is **ssh-key based** — no root password is used for regular deploys.

The deploy key lives outside git: `~/.ssh/ormas_prod` (preferred) or
`<repo>/.ssh/ormas_prod` (gitignored). The helper picks it up automatically;
`PROD_SSH_KEY=/path/to/key` overrides it.

One-time bootstrap on a new machine (the only step that needs the server password,
and only to append the public key to `/root/.ssh/authorized_keys`):

```bash
make prod-key-gen                                  # create ~/.ssh/ormas_prod (no passphrase)
PROD_SSH_PASS='...' make prod-key-install          # install the public key once
make prod-status                                   # from now on: key only, no password
```

If `~/.ssh` is not writable, the key is stored in `<repo>/.ssh/ormas_prod`
(`.ssh/` is in `.gitignore`). `PROD_SSH_PASS` remains supported only as a
legacy fallback and for `install-key`.

Commands (all go through `bin/prod-deploy.sh`):

```bash
make prod-status        # read-only: branch, HEAD, remote HEAD, dirty state, pending migrations
make prod-migrate-dry   # read-only: list pending DB migrations
make prod-deploy        # pull origin/master (reset), apply migrations, flush caches, health-check
make prod-migrations    # apply pending migrations only (no code update)
make prod-rollback      # reset theme code to the latest prod-backup-* tag + health-check
make prod-ssh           # interactive shell on the server
```

What `prod-deploy` does on the server:

1. refuses to run if the prod theme has tracked local changes;
2. fetches the branch over the public HTTPS URL (prod has no GitHub write credentials);
3. tags the current commit as `prod-backup-<timestamp>` (rollback point);
4. `git checkout -f <branch> && git reset --hard origin/<branch>`;
5. applies pending migrations from `db/migrations/` (see its README);
6. flushes WP cache/transients/rewrite rules and opcache;
7. checks that `https://ormas.pro` answers 200/301/302, otherwise exits non-zero.

Code rollback does **not** roll back applied DB migrations — migrations must therefore be
idempotent/forward-only (see `db/migrations/README.md`).

## Production mail (forms)

Form notifications are sent through the SMTP server with the settings from
`wp-config.php` on the server (`SMTP_*` constants). The working combination is:

- host `mail.ormas.pro`
- **port `587` with STARTTLS (`SMTP_SECURE = 'tls'`)**
- port `465` does **not** speak TLS on the current mail host (`wrong version number`),
  so `ssl`/465 makes `wp_mail()` fail and forms reply «Произошла ошибка при отправке».
- the certificate is self-signed (`CN=isp30.adminvps.net`), so `inc/mail.php`
  disables peer verification for SMTP.

If forms start failing again, check `wp-content` error log for
`[ormas] wp_mail failed` / `[ormas] wp_mail error:` lines — they contain the SMTP
error; and verify connectivity from the server:

```bash
openssl s_client -connect mail.ormas.pro:587 -starttls smtp -quiet </dev/null
```

Troubleshooting «Произошла ошибка при отправке»:

- `[ormas] wp_mail error: ...` in the nginx/PHP error log contains the SMTP reason.
- `421 Too many concurrent SMTP connections` means the shared Exim host limits
  connections per source IP: the site serializes all SMTP sends with a `flock`
  (`.ormas-mail.lock` in uploads) and retries up to 4 times (1s/3s/5s backoff).
  The form may take a few seconds under load but succeeds instead of failing.
- A single hard failure (>~20s) is still reported to the user — check whether the
  mail host blocks the server IP and whether `mail.ormas.pro:587` answers at all.

## Dev-режим проверки форм (без капчи)

В админке: **«Информация о компании» → вкладка «Dev-режим» → «Формы без капчи»**.

- на локальном/тестовом окружении капча не проверяется для всех посетителей, на боевом (`production`) — только для администраторов (`manage_options`);
- у администратора скрывается виджет капчи, JS не требует токен, сервер пропускает проверку;
- обычные посетители сайта капчу проходят как раньше;
- на включённый режим в админке висит предупреждение — не забудьте выключить его на бою.

На тестовом сайте режим уже включён; на проде включать только осознанно и на время проверки.

## Cookie consent

- Баннер: `assets/css/cookie-consent.css` + `assets/js/cookie-consent.js`, подключается глобально из `inc/enqueue.php`.
- Выбор хранится в cookie `ormas_cookie_consent` (180 дней, версия `1.0`, SameSite=Lax). При изменении текста/категорий поднимите `version` в `wp_localize_script('ormas-cookie-consent', ...)`.
- Аналитика и маркетинг заблокированы до согласия: в `header.php` скрипты Яндекс.Метрики и Google Tag Manager имеют `type="text/plain" data-ormas-consent="analytics|marketing"` и активируются только после выбора.
- «Настроить cookie» — постоянная кнопка в футере (`footer.php`, `data-cookie-settings`), открывает настройки повторно.
- Проверка: без согласия в сети не должно быть запросов к `mc.yandex.ru/metrika/tag.js` и `googletagmanager.com`; после «Принять все» загружаются оба, после «Отклонить» — ни один.

## Видеовизитка специалиста

- Поле в админке: **Специалисты → Видеовизитка (файл)** — Carbon Fields `file` с фильтром `video` (MP4/WebM, желательно 9:16).
- Альтернатива: **Видеовизитка (ссылка Rutube)** — принимает `rutube.ru/video/<id>/`, `/play/embed/<id>/`, `/embed/<id>/` и `/shorts/<id>/`; если поле заполнено, Rutube-плеер заменяет загруженный файл. Чтобы вернуться к файлу — очистить ссылку.
- Шаблон: `single-team.php` выводит карточку после должности, перед образованием.
- Стили: `assets/css/specialist-video.css`; логика: `assets/js/specialist-video.js`; подключаются только на `is_singular('team')`.
- Десктоп и планшет (≥601 px): компактная карточка 200×356 px `position: fixed` в правом нижнем углу; кнопка «Увеличить» разворачивает её до 340 px (на планшете — до 280 px). Поднимается над cookie-баннером через `body.ormas-cookie-open` и CSS-переменную `--ormas-cookie-banner-height`.
- Мобилка (≤600 px): карточка встроена в поток страницы, ширина до 280 px, вертикальное соотношение 9:16; по кнопке «Увеличить» занимает доступную ширину.
- Заголовок и панель управления — полупрозрачные overlay-слои внутри видео, без дополнительной высоты карточки.
- Кнопки: пауза/воспроизведение, звук, увеличение/уменьшение, закрытие. При `prefers-reduced-motion` автозапуск отключается. Для Rutube-iframe остаются увеличение/уменьшение и закрытие; пауза/звук — в самом плеере Rutube.
