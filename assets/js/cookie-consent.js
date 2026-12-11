/**
 * ormas.pro — cookie consent + gating of analytics/marketing scripts.
 * No third-party request is made before a consent signal exists.
 */
(function () {
	'use strict';

	var cfg = window.ormasCookieConsent || {};
	var COOKIE_NAME = cfg.cookieName || 'ormas_cookie_consent';
	var CONSENT_VERSION = cfg.version || '1';
	var EXPIRES_DAYS = parseInt(cfg.expiresDays, 10) || 180;
	var POLICY_URL = cfg.policyUrl || '/agreement/';
	var POLICY_LABEL = cfg.policyLabel || 'Политика конфиденциальности';

	var banner = null;
	var settingsPanel = null;

	function readCookie(name) {
		var match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.*+?^${}()|[\]\\])/g, '\\$1') + '=([^;]*)'));
		return match ? decodeURIComponent(match[1]) : null;
	}

	function writeCookie(name, value, days) {
		var expires = new Date(Date.now() + days * 864e5).toUTCString();
		var secure = location.protocol === 'https:' ? '; Secure' : '';
		document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; expires=' + expires + '; SameSite=Lax' + secure;
	}

	function removeCookie(name) {
		document.cookie = name + '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
	}

	function readConsent() {
		var raw = readCookie(COOKIE_NAME);
		if (!raw) return null;

		try {
			var data = JSON.parse(raw);
			if (!data || data.version !== CONSENT_VERSION) return null;
			return {
				necessary: true,
				analytics: data.analytics === true,
				marketing: data.marketing === true,
				version: CONSENT_VERSION,
				timestamp: data.timestamp || null
			};
		} catch (error) {
			return null;
		}
	}

	function saveConsent(state) {
		var payload = {
			necessary: true,
			analytics: state.analytics === true,
			marketing: state.marketing === true,
			version: CONSENT_VERSION,
			timestamp: new Date().toISOString()
		};
		writeCookie(COOKIE_NAME, JSON.stringify(payload), EXPIRES_DAYS);
		return payload;
	}

	function deleteAnalyticsCookies() {
		var prefixes = ['_ym', '_ga', '_gid', '_gat', '_gcl', '_fbp', '_fbc', 'ym_', 'yandexuid', 'yandex_gid', 'yabs-'];
		document.cookie.split(';').forEach(function (item) {
			var name = item.split('=')[0].trim();
			if (!name) return;
			if (prefixes.some(function (prefix) { return name.indexOf(prefix) === 0; })) {
				removeCookie(name);
			}
		});

		try {
			Object.keys(localStorage).forEach(function (key) {
				if (/^(_ym|_ga|_gid|_gcl|_fbp|_fbc|ym_)/.test(key)) {
					localStorage.removeItem(key);
				}
			});
		} catch (error) {
			/* storage can be unavailable */
		}
	}

	function activateCategory(category) {
		document.querySelectorAll('script[type="text/plain"][data-ormas-consent="' + category + '"]').forEach(function (source) {
			if (source.getAttribute('data-ormas-activated') === 'true') return;
			source.setAttribute('data-ormas-activated', 'true');

			var script = document.createElement('script');
			Array.prototype.forEach.call(source.attributes, function (attribute) {
				if (attribute.name === 'type' || attribute.name === 'data-ormas-consent' || attribute.name === 'data-ormas-activated') return;
				script.setAttribute(attribute.name, attribute.value);
			});

			if (source.src) {
				script.src = source.src;
			} else {
				script.text = source.textContent;
			}

			source.parentNode.insertBefore(script, source.nextSibling);
		});
	}

	function applyConsent(state) {
		window.ormasConsent = state;

		if (state.analytics) {
			activateCategory('analytics');
		}

		if (state.marketing) {
			activateCategory('marketing');
		}

		if (!state.analytics) {
			deleteAnalyticsCookies();
		}

		document.dispatchEvent(new CustomEvent('ormas:consent', { detail: state }));
	}

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text) node.textContent = text;
		return node;
	}

	function buildBanner() {
		var root = el('div', 'ormas-cookie');
		root.setAttribute('role', 'region');
		root.setAttribute('aria-label', 'Использование cookie');
		root.setAttribute('aria-live', 'polite');

		var inner = el('div', 'ormas-cookie__inner');
		var content = el('div', 'ormas-cookie__content');
		content.appendChild(el('p', 'ormas-cookie__title', 'Мы используем cookie'));

		var text = el('p', 'ormas-cookie__text');
		text.appendChild(document.createTextNode('Необходимые cookie обеспечивают работу сайта. Аналитические и маркетинговые подключаются только с вашего согласия. Вы можете изменить выбор в любой момент. Подробнее — в '));
		var policyLink = el('a', '', POLICY_LABEL);
		policyLink.href = POLICY_URL;
		text.appendChild(policyLink);
		text.appendChild(document.createTextNode('.'));
		content.appendChild(text);

		var actions = el('div', 'ormas-cookie__actions');
		var accept = el('button', 'ormas-cookie__btn ormas-cookie__btn--primary', 'Принять все');
		accept.type = 'button';
		accept.setAttribute('data-cookie-accept', '');
		var reject = el('button', 'ormas-cookie__btn ormas-cookie__btn--secondary', 'Отклонить');
		reject.type = 'button';
		reject.setAttribute('data-cookie-reject', '');
		var settings = el('button', 'ormas-cookie__btn ormas-cookie__btn--link', 'Настроить');
		settings.type = 'button';
		settings.setAttribute('data-cookie-settings-toggle', '');
		actions.appendChild(accept);
		actions.appendChild(reject);
		actions.appendChild(settings);

		inner.appendChild(content);
		inner.appendChild(actions);
		root.appendChild(inner);

		settingsPanel = el('div', 'ormas-cookie__settings');
		settingsPanel.hidden = true;
		settingsPanel.appendChild(el('p', 'ormas-cookie__settings-title', 'Настройки cookie'));

		var necessary = el('label', 'ormas-cookie__option');
		var necessaryCopy = el('span', 'ormas-cookie__option-copy');
		necessaryCopy.appendChild(el('span', 'ormas-cookie__option-title', 'Необходимые'));
		necessaryCopy.appendChild(el('span', 'ormas-cookie__option-description', 'Работа сайта, безопасность и сохранение вашего выбора. Всегда включены.'));
		var necessaryInput = el('input', 'ormas-cookie__toggle');
		necessaryInput.type = 'checkbox';
		necessaryInput.checked = true;
		necessaryInput.disabled = true;
		necessary.appendChild(necessaryCopy);
		necessary.appendChild(necessaryInput);
		settingsPanel.appendChild(necessary);

		function addOption(title, description, category) {
			var label = el('label', 'ormas-cookie__option');
			var copy = el('span', 'ormas-cookie__option-copy');
			copy.appendChild(el('span', 'ormas-cookie__option-title', title));
			copy.appendChild(el('span', 'ormas-cookie__option-description', description));
			var input = el('input', 'ormas-cookie__toggle');
			input.type = 'checkbox';
			input.setAttribute('data-cookie-category', category);
			label.appendChild(copy);
			label.appendChild(input);
			settingsPanel.appendChild(label);
			return input;
		}

		addOption('Аналитика', 'Яндекс.Метрика: обезличенная статистика посещений.', 'analytics');
		addOption('Маркетинг', 'Google Tag Manager: рекламные и маркетинговые метки.', 'marketing');

		var settingsActions = el('div', 'ormas-cookie__settings-actions');
		var save = el('button', 'ormas-cookie__btn ormas-cookie__btn--primary', 'Сохранить выбор');
		save.type = 'button';
		save.setAttribute('data-cookie-save', '');
		var rejectAll = el('button', 'ormas-cookie__btn ormas-cookie__btn--secondary', 'Отклонить все');
		rejectAll.type = 'button';
		rejectAll.setAttribute('data-cookie-reject', '');
		var acceptAll = el('button', 'ormas-cookie__btn ormas-cookie__btn--link', 'Принять все');
		acceptAll.type = 'button';
		acceptAll.setAttribute('data-cookie-accept', '');
		settingsActions.appendChild(save);
		settingsActions.appendChild(rejectAll);
		settingsActions.appendChild(acceptAll);
		settingsPanel.appendChild(settingsActions);
		root.appendChild(settingsPanel);

		document.body.appendChild(root);
		return root;
	}

	function syncBannerLayout() {
		if (!banner) return;

		var visible = banner.classList.contains('is-visible');
		document.body.classList.toggle('ormas-cookie-open', visible);

		if (visible) {
			var height = Math.ceil(banner.getBoundingClientRect().height);
			document.documentElement.style.setProperty('--ormas-cookie-banner-height', height + 'px');
		} else {
			document.documentElement.style.removeProperty('--ormas-cookie-banner-height');
		}
	}

	function showBanner(mode) {
		if (!banner) banner = buildBanner();

		var consent = readConsent();
		settingsPanel.hidden = mode !== 'settings';
		banner.querySelector('.ormas-cookie__inner').hidden = mode === 'settings';

		var analyticsInput = settingsPanel.querySelector('[data-cookie-category="analytics"]');
		var marketingInput = settingsPanel.querySelector('[data-cookie-category="marketing"]');
		if (analyticsInput) analyticsInput.checked = consent ? consent.analytics : false;
		if (marketingInput) marketingInput.checked = consent ? consent.marketing : false;

		banner.classList.add('is-visible');
		syncBannerLayout();

		if (mode === 'settings') {
			var firstToggle = settingsPanel.querySelector('input:not([disabled])');
			if (firstToggle) firstToggle.focus({ preventScroll: true });
		}
	}

	function hideBanner() {
		if (!banner) return;
		banner.classList.remove('is-visible');
		settingsPanel.hidden = true;
		banner.querySelector('.ormas-cookie__inner').hidden = false;
		syncBannerLayout();
	}

	function commit(state) {
		var saved = saveConsent(state);
		hideBanner();
		applyConsent(saved);
	}

	function bindBanner() {
		if (!banner) return;

		banner.addEventListener('click', function (event) {
			var target = event.target;

			if (target.closest('[data-cookie-accept]')) {
				commit({ analytics: true, marketing: true });
				return;
			}

			if (target.closest('[data-cookie-reject]')) {
				commit({ analytics: false, marketing: false });
				return;
			}

			if (target.closest('[data-cookie-settings-toggle]')) {
				showBanner('settings');
				return;
			}

			if (target.closest('[data-cookie-save]')) {
				var analytics = settingsPanel.querySelector('[data-cookie-category="analytics"]');
				var marketing = settingsPanel.querySelector('[data-cookie-category="marketing"]');
				commit({
					analytics: !!(analytics && analytics.checked),
					marketing: !!(marketing && marketing.checked)
				});
			}
		});

		document.querySelectorAll('[data-cookie-settings]').forEach(function (link) {
			link.addEventListener('click', function (event) {
				event.preventDefault();
				showBanner('settings');
			});
		});

		window.addEventListener('resize', syncBannerLayout);

		document.addEventListener('keydown', function (event) {
			if (event.key !== 'Escape' && event.keyCode !== 27) return;
			if (!banner || !banner.classList.contains('is-visible')) return;
			if (!settingsPanel.hidden) {
				showBanner('first');
			}
		});
	}

	function init() {
		var existing = readConsent();
		banner = buildBanner();
		bindBanner();

		if (existing) {
			applyConsent(existing);
			return;
		}

		// Согласия нет — на всякий случай убираем старые аналитические cookie.
		deleteAnalyticsCookies();
		showBanner('first');
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}

	window.ormasCookie = {
		get: readConsent,
		openSettings: function () { showBanner('settings'); },
		acceptAll: function () { commit({ analytics: true, marketing: true }); },
		rejectAll: function () { commit({ analytics: false, marketing: false }); }
	};
})();
