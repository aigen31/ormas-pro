/* Dev-режим проверки форм (включается в админке, только для администраторов). */
function ormasFormsDevMode() {
	return !!(window.ormasFormSettings && window.ormasFormSettings.devMode);
}

/* Токен SmartCaptcha берётся из виджета конкретной формы и уходит на сервер
   вместе с остальными данными — серверная проверка в inc/mail.php. */
function ormasCaptchaToken(form) {
	if (ormasFormsDevMode()) return '';
	var el = (form && form.jquery) ? form[0] : form;
	if (!el || !el.querySelectorAll || !window.smartCaptcha) return '';
	var captchas = document.querySelectorAll('.smart-captcha');
	var index = Array.prototype.slice.call(captchas).findIndex(function (captcha) {
		return el.contains(captcha);
	});
	if (index < 0) return '';
	try { return window.smartCaptcha.getResponse(index) || ''; } catch (e) { return ''; }
}

function ormasFormData(form) {
	var data = jQuery(form).serialize();
	var token = ormasCaptchaToken(form);
	return token ? data + '&smart_token=' + encodeURIComponent(token) : data;
}

/* ===== Оверлей отправки формы: синий полупрозрачный, по центру спиннер/статус ===== */
var ormasFormOverlayState = null;

function ormasOverlayBuild() {
	var el = document.createElement('div');
	el.className = 'ormas-form-overlay';
	el.setAttribute('role', 'dialog');
	el.setAttribute('aria-modal', 'true');
	el.setAttribute('aria-live', 'polite');
	el.setAttribute('tabindex', '-1');
	el.innerHTML =
		'<button type="button" class="ormas-form-overlay__close" aria-label="Закрыть" hidden>' +
			'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6 6.4 5Z"/></svg>' +
		'</button>' +
		'<div class="ormas-form-overlay__content">' +
			'<div class="ormas-form-overlay__spinner" aria-hidden="true">' +
				'<svg class="ormas-spinner" viewBox="0 0 50 50">' +
					'<circle class="ormas-spinner__track" cx="25" cy="25" r="20" fill="none" stroke="currentColor" stroke-width="4"/>' +
					'<circle class="ormas-spinner__arc" cx="25" cy="25" r="20" fill="none" stroke="currentColor" stroke-width="4"/>' +
				'</svg>' +
			'</div>' +
			'<p class="ormas-form-overlay__title">Отправляем заявку…</p>' +
			'<p class="ormas-form-overlay__text">Это займёт несколько секунд</p>' +
		'</div>';
	el.querySelector('.ormas-form-overlay__close').addEventListener('click', ormasOverlayClose);
	el.addEventListener('click', function (event) {
		if (event.target === el && el.classList.contains('is-result')) {
			ormasOverlayClose();
		}
	});

	return el;
}

/* Палитра оверлея под контейнер формы: если карточка светлая, берём её фон
   и фиолетовый цвет текста формы, иначе оставляем тёмный брендовый вариант. */
function ormasOverlayApplyPalette(el, host, form) {
	if (!el) return;

	var node = host;
	var background = null;

	while (node && node !== document.body && node !== document.documentElement) {
		var color = getComputedStyle(node).backgroundColor;
		var match = color.match(/rgba?\(([^)]+)\)/);

		if (match) {
			var parts = match[1].split(',').map(function (value) { return parseFloat(value); });
			var alpha = parts.length > 3 ? parts[3] : 1;
			if (alpha > 0.5) {
				background = parts;
				break;
			}
		}
		node = node.parentElement;
	}

	if (!background) return;

	var luminance = (0.2126 * background[0] + 0.7152 * background[1] + 0.0722 * background[2]) / 255;
	if (luminance < 0.62) return;

	el.classList.add('ormas-form-overlay--light');
	el.style.setProperty('--ormas-overlay-bg', 'rgb(' + background[0] + ', ' + background[1] + ', ' + background[2] + ')');

	if (form) {
		var formColor = getComputedStyle(form).color;
		if (formColor && formColor !== 'rgb(255, 255, 255)') {
			el.style.setProperty('--ormas-overlay-fg', formColor);
		}
	}
}

/* Высота по getBoundingClientRect() — это border-box. Если у элемента
   content-box, CSS height нужно уменьшить на padding и border, иначе элемент
   станет выше и форма/контейнер прыгнет в момент отправки. */
function ormasOverlayBoxHeight(el) {
	var rect = el.getBoundingClientRect();
	var computed = getComputedStyle(el);
	var height = rect.height;

	if (computed.boxSizing !== 'border-box') {
		height -= (parseFloat(computed.paddingTop) || 0);
		height -= (parseFloat(computed.paddingBottom) || 0);
		height -= (parseFloat(computed.borderTopWidth) || 0);
		height -= (parseFloat(computed.borderBottomWidth) || 0);
	}

	return Math.max(0, Math.round(height));
}

function ormasOverlayLockHeight(el) {
	if (!el) return null;
	return {
		el: el,
		height: ormasOverlayBoxHeight(el),
		prevHeight: el.style.height,
		prevMinHeight: el.style.minHeight
	};
}

function ormasOverlayApplyHeightLock(lock) {
	if (!lock || !lock.el) return;
	lock.el.style.setProperty('height', lock.height + 'px', 'important');
	lock.el.style.setProperty('min-height', lock.height + 'px', 'important');
}

function ormasOverlayUnlockHeight(lock) {
	if (!lock || !lock.el) return;
	lock.el.style.height = lock.prevHeight;
	lock.el.style.minHeight = lock.prevMinHeight;
}

/* Пока идёт отправка, фиксируем размеры формы, чтобы обработчик не «схлопнул» её
   и страница не прыгала под оверлеем. Сами элементы формы не скрываем. */
function ormasOverlayLockForm(form) {
	if (!form || form._ormasOverlayLock) return;

	var computed = getComputedStyle(form);
	var rect = form.getBoundingClientRect();
	var state = {
		display: (!computed.display || computed.display === 'none') ? 'block' : computed.display,
		height: ormasOverlayBoxHeight(form),
		prevInlineDisplay: form.style.display,
		prevInlineMinHeight: form.style.minHeight,
		prevInlineHeight: form.style.height,
		handlerInlineDisplay: null,
		timer: null,
		observer: null
	};

	form._ormasOverlayLock = state;
	form.style.setProperty('display', state.display, 'important');
	if (state.height > 0) {
		form.style.setProperty('min-height', state.height + 'px', 'important');
		form.style.setProperty('height', state.height + 'px', 'important');
	}

	state.enforce = function () {
		if (form._ormasOverlayLock !== state) return;
		if (getComputedStyle(form).display === 'none') {
			if (form.style.display === 'none') {
				state.handlerInlineDisplay = 'none';
			}
			form.style.setProperty('display', state.display, 'important');
		}
	};

	state.timer = setInterval(state.enforce, 50);
	if (window.MutationObserver) {
		state.observer = new MutationObserver(state.enforce);
		state.observer.observe(form, { attributes: true, attributeFilter: ['style', 'class'] });
	}
}

function ormasOverlayUnlockForm(form) {
	if (!form || !form._ormasOverlayLock) return;
	var state = form._ormasOverlayLock;

	if (state.timer) clearInterval(state.timer);
	if (state.observer) state.observer.disconnect();

	form.style.display = state.prevInlineDisplay;
	form.style.minHeight = state.prevInlineMinHeight;
	form.style.height = state.prevInlineHeight;
	delete form._ormasOverlayLock;
}

/* Убираем старые попапы/сообщения обработчиков, чтобы после закрытия оверлея
   не оставалось второго сообщения об успехе и «схлопнутой» формы. */
function ormasOverlayCleanupLegacy(form) {
	if (form) {
		form.removeAttribute('aria-busy');
		form.classList.remove('consultation-hide');
	}

	document.querySelectorAll('.poopup-consultation__poopup, #footer-feedback .footer__popup, #reviews-feedback .reviews__popup, .signup__poopup').forEach(function (node) {
		node.remove();
	});

	document.querySelectorAll('.consultation__text.consultation-hide, .consultation__inputs.consultation-hide').forEach(function (node) {
		node.classList.remove('consultation-hide');
	});
	document.querySelectorAll('.consultation.active, .greeting.active, .consultation .container.active').forEach(function (node) {
		node.classList.remove('active');
	});

}

/* Снимок содержимого формы: значения полей, чекбоксы, классы формы и
   соседних блоков. Нужен, чтобы обработчики не очищали/скрывали контент. */
function ormasOverlaySnapshot(form) {
	var fields = [];
	if (form) {
		form.querySelectorAll('input, textarea, select').forEach(function (field) {
			fields.push({
				el: field,
				type: field.type,
				value: field.value,
				checked: field.checked,
				disabled: field.disabled
			});
		});
	}

	var related = [];
	var relatedSelectors = ['.consultation__text', '.container-consultation', '.consultation .container', '.greeting', '.signup__text'];
	relatedSelectors.forEach(function (selector) {
		document.querySelectorAll(selector).forEach(function (node) {
			related.push({ el: node, className: node.className });
		});
	});

	return {
		form: form,
		formClassName: form ? form.className : '',
		fields: fields,
		related: related
	};
}

function ormasOverlayRestoreContent(form, snapshot, skipFieldValues) {
	if (!form || !snapshot) return;

	if (form.classList.contains('consultation-hide')) form.classList.remove('consultation-hide');
	if (form.classList.contains('hidden')) form.classList.remove('hidden');

	if (!skipFieldValues) {
		snapshot.fields.forEach(function (saved) {
			var field = saved.el;
			if (!field || !document.contains(field)) return;
			if (saved.type === 'checkbox' || saved.type === 'radio') {
				field.checked = saved.checked;
			} else {
				field.value = saved.value;
			}
			field.disabled = saved.disabled;
		});
	}

	snapshot.related.forEach(function (saved) {
		if (saved.el && document.contains(saved.el)) {
			saved.el.className = saved.className;
		}
	});

	form.className = snapshot.formClassName;
}

/* После успешной отправки очищаем только пользовательские поля:
   скрытые action/nonce/type/title остаются для следующей заявки. */
function ormasOverlayClearFields(form) {
	if (!form) return;
	form.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select').forEach(function (field) {
		if (field.tagName === 'SELECT') {
			field.selectedIndex = 0;
			return;
		}
		if (field.type === 'checkbox' || field.type === 'radio') {
			field.checked = false;
			return;
		}
		field.value = '';
	});
}

/* Оверлей накрывает контейнер формы (тёмную панель консультации, колонку
   футера, обёртку формы, попап), а не только сам <form> и не весь экран. */
function ormasOverlayGetContainer(form) {
	if (!form) return null;

	var explicitSelectors = [
		'.poopup',
		'.container-consultation',
		'#footer-feedback',
		'#reviews-feedback',
		'.servise-form__wrapper',
		'.materials-form__item',
		'.banner_form'
	];

	for (var i = 0; i < explicitSelectors.length; i++) {
		var explicit = form.closest ? form.closest(explicitSelectors[i]) : null;
		if (explicit) return explicit;
	}

	// У этих форм заголовок и описание лежат внутри самой формы —
	// контейнером выступает сама форма.
	if (form.classList.contains('useful-main-form') || form.classList.contains('form-help-book')) {
		return form;
	}

	var node = form.parentElement;
	for (var depth = 0; depth < 5 && node && node !== document.body && node !== document.documentElement; depth++) {
		var marker = ((node.className || '') + ' ' + (node.id || '')).toLowerCase();
		if (/(^|[\s_-])(form|feedback|poopup|consultation|signup)([\s_-]|$)/.test(marker)) {
			return node;
		}
		node = node.parentElement;
	}

	return form.parentElement || form;
}

function ormasOverlayStart(form, snapshot) {
	if (!form || ormasFormOverlayState) return false;

	var el = ormasOverlayBuild();
	el.classList.remove('is-result', 'is-error');
	el.classList.add('is-visible');
	el.querySelector('.ormas-form-overlay__title').textContent = 'Отправляем заявку…';
	el.querySelector('.ormas-form-overlay__text').textContent = 'Это займёт несколько секунд';
	el.querySelector('.ormas-form-overlay__close').hidden = true;

	var container = ormasOverlayGetContainer(form);
	var containerPositionStatic = false;
	var prevContainerPosition = null;
	var containerHeightLock = null;

	if (container) {
		prevContainerPosition = container.style.position;
		if (getComputedStyle(container).position === 'static') {
			container.style.position = 'relative';
			containerPositionStatic = true;
		}
		container.appendChild(el);
	} else {
		form.appendChild(el);
	}

	var overlayHost = container || form;
	ormasOverlayApplyPalette(el, overlayHost, form);
	var overlayWidth = overlayHost ? overlayHost.getBoundingClientRect().width : 0;
	if (overlayWidth && overlayWidth < 420) {
		el.classList.add('ormas-form-overlay--compact');
	}

	form.setAttribute('aria-busy', 'true');
	ormasOverlayLockForm(form);

	// Контейнер тоже фиксируем по высоте: обработчики скрывают заголовок/текст/форму,
	// и без этого контейнер скачет в момент отправки.
	if (container && container !== form) {
		containerHeightLock = ormasOverlayLockHeight(container);
		ormasOverlayApplyHeightLock(containerHeightLock);
	}

	var popup = form.closest ? form.closest('.poopup') : null;
	if (popup) {
		popup.classList.add('ormas-popup-overlay-active');
	}

	ormasFormOverlayState = {
		el: el,
		form: form,
		snapshot: snapshot || null,
		container: container,
		containerHeightLock: containerHeightLock,
		containerPositionStatic: containerPositionStatic,
		prevContainerPosition: prevContainerPosition,
		popup: popup,
		trigger: document.activeElement,
		startedAt: Date.now(),
		minDuration: 600,
		result: false,
		doneTimer: null
	};

	// Не фокусируем оверлей в момент появления: даже preventScroll в некоторых
	// браузерах прокручивает страницу, и форма визуально «съезжает».
	// Фокус переносим на кнопку закрытия только вместе со статусом.

	// Обработчики успевают очистить поля/скрыть блоки сразу после $.ajax —
	// возвращаем содержимое в исходное состояние в следующем тике.
	setTimeout(function () {
		ormasOverlayRestoreContent(form, ormasFormOverlayState && ormasFormOverlayState.snapshot);
	}, 0);

	return true;
}

function ormasOverlayShowResult(ok) {
	var state = ormasFormOverlayState;
	if (!state || state.result) return;
	state.result = true;

	var el = state.el;
	var title = el.querySelector('.ormas-form-overlay__title');
	var text = el.querySelector('.ormas-form-overlay__text');
	var close = el.querySelector('.ormas-form-overlay__close');

	el.classList.add('is-result');
	el.classList.toggle('is-error', !ok);

	if (ok) {
		title.textContent = 'Заявка отправлена';
		text.textContent = 'Спасибо! Мы свяжемся с вами в ближайшее время.';
	} else {
		title.textContent = 'Не удалось отправить заявку';
		text.textContent = 'Попробуйте ещё раз или позвоните нам.';
	}

	close.hidden = false;
	ormasOverlayFocus(close);

	ormasOverlayCleanupLegacy(state.form);
	ormasOverlayRestoreContent(state.form, state.snapshot);

	if (ok) {
		state.fieldsCleared = true;
		ormasOverlayClearFields(state.form);
	}
}

function ormasOverlayResult(form, ok) {
	var state = ormasFormOverlayState;
	if (!state || state.form !== form || state.result) return;

	var left = Math.max(0, state.minDuration - (Date.now() - state.startedAt));
	if (state.doneTimer) clearTimeout(state.doneTimer);
	state.doneTimer = setTimeout(function () {
		ormasOverlayShowResult(ok);
	}, left);
}

/* Фокус иногда всё равно прокручивает страницу (даже с preventScroll).
   Если позиция скролла изменилась из-за фокуса — возвращаем её назад. */
function ormasOverlayFocus(el) {
	if (!el || !el.focus) return;

	var x = window.scrollX;
	var y = window.scrollY;
	el.focus({ preventScroll: true });

	if (Math.abs(window.scrollX - x) > 1 || Math.abs(window.scrollY - y) > 1) {
		var root = document.documentElement;
		var prevBehavior = root.style.scrollBehavior;
		root.style.scrollBehavior = 'auto';
		window.scrollTo(x, y);
		root.style.scrollBehavior = prevBehavior;
	}
}

function ormasOverlayClose() {
	var state = ormasFormOverlayState;
	if (!state || !state.result) return;

	if (state.doneTimer) clearTimeout(state.doneTimer);
	ormasOverlayCleanupLegacy(state.form);
	ormasOverlayRestoreContent(state.form, state.snapshot, state.fieldsCleared);

	if (state.el && state.el.parentNode) {
		state.el.remove();
	}

	if (state.form) {
		ormasOverlayUnlockForm(state.form);
	}

	if (state.containerHeightLock) {
		ormasOverlayUnlockHeight(state.containerHeightLock);
	}

	if (state.container && state.containerPositionStatic) {
		state.container.style.position = state.prevContainerPosition;
	}

	if (state.popup) {
		state.popup.classList.remove('ormas-popup-overlay-active');
		state.popup.classList.add('hidden');
		document.querySelectorAll('.consultation-overlay').forEach(function (node) {
			node.classList.add('hidden');
		});
		document.body.style.removeProperty('overflow');
	}

	if (state.trigger && state.trigger.focus && document.contains(state.trigger)) {
		ormasOverlayFocus(state.trigger);
	}

	ormasFormOverlayState = null;
}

document.addEventListener('keydown', function (event) {
	if (event.key !== 'Escape' && event.keyCode !== 27) return;
	if (!ormasFormOverlayState || !ormasFormOverlayState.result) return;
	ormasOverlayClose();
});

/* Сервер отвечает JSON true/false; 429 и сетевые ошибки — неуспех. */
function ormasFormRequestSucceeded(xhr) {
	if (!xhr || xhr.status < 200 || xhr.status >= 300) return false;
	var text = (xhr.responseText || '').trim();
	if (!text) return true;
	if (/^true$/i.test(text)) return true;
	if (/^false$/i.test(text) || /^null$/i.test(text) || text === '0') return false;
	try {
		var parsed = JSON.parse(text);
		return parsed !== false && parsed !== null;
	} catch (error) {
		return false;
	}
}

jQuery(document).ready(function ($) {

	// Единый CSS-класс на всех формах сайта — стабильный хук для Директа/аналитики.
	function ormasMarkForms() {
		document.querySelectorAll('form:not(.ormas-form)').forEach(function (form) {
			form.classList.add('ormas-form');
		});
	}
	ormasMarkForms();
	if (window.MutationObserver) {
		new MutationObserver(ormasMarkForms).observe(document.body, { childList: true, subtree: true });
	}

	// Старые success/error-эффекты обработчиков (очистка полей, попапы, скрытие
	// формы) не нужны: статус показывает наш оверлей. Сами запросы не трогаем.
	var ormasAjaxOriginal = $.ajax;
	$.ajax = function (settings) {
		if (ormasPendingForm && settings && typeof settings === 'object') {
			var originalSuccess = settings.success;
			var originalError = settings.error;

			// jQuery клонирует settings, поэтому флаг на исходном объекте в success
			// не виден. Проверяем глобальное состояние оверлея: пока он есть,
			// старые попапы обработчиков не показываем (иначе они сдвигают форму).
			settings.success = function () {
				if (!ormasFormOverlayState && typeof originalSuccess === 'function') {
					originalSuccess.apply(this, arguments);
				}
			};
			settings.error = function () {
				if (!ormasFormOverlayState && typeof originalError === 'function') {
					originalError.apply(this, arguments);
				}
			};
		}
		return ormasAjaxOriginal.apply(this, arguments);
	};

	// Оверлей отправки включаем только когда реально стартовал AJAX
	// (валидация/капча могли не пропустить отправку).
	var ormasPendingForm = null;
	var ormasPendingSnapshot = null;
	document.addEventListener('submit', function (event) {
		var form = event.target;
		if (!form || form.tagName !== 'FORM' || !form.classList.contains('ormas-form')) return;
		if (ormasFormOverlayState) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		ormasPendingForm = form;
		ormasPendingSnapshot = ormasOverlaySnapshot(form);
		setTimeout(function () {
			if (ormasPendingForm === form && !ormasFormOverlayState) {
				ormasPendingForm = null;
				ormasPendingSnapshot = null;
			}
		}, 2500);
	}, true);

	$(document).on('ajaxSend', function (event, xhr, settings) {
		if (!ormasPendingForm) return;
		settings.ormasForm = ormasPendingForm;
		var snapshot = ormasPendingSnapshot;
		ormasPendingForm = null;
		ormasPendingSnapshot = null;

		var started = false;
		try {
			started = ormasOverlayStart(settings.ormasForm, snapshot);
		} catch (error) {
			if (window.console && console.error) console.error('ORMAS overlay:', error);
		}
		settings.ormasOverlayActive = !!started;
	});

	$(document).on('ajaxComplete', function (event, xhr, settings) {
		if (!settings || !settings.ormasForm) return;
		var form = settings.ormasForm;
		settings.ormasForm = null;
		ormasOverlayResult(form, ormasFormRequestSucceeded(xhr));
	});

	function chechCaptcha(form) {
		if (ormasFormsDevMode()) return true;
		var smartCaptchas = document.querySelectorAll('.smart-captcha');
		var indexCaptcha = Array.from(smartCaptchas).findIndex(captcha => {
			return form.contains(captcha);
		});
		
		var token = window.smartCaptcha.getResponse(indexCaptcha);		
		if (!token) {
			alert('Для защиты от спама требуется подтверждение. Пожалуйста, пройдите проверку.');
			return false;
		} 
		return true;
	}

	if ($(".post__list")[0]) {
		$(".post__list").not(".slick-initialized").slick({
			infinite: true,
			slidesToShow: 3,
			slidesToScroll: 1,
			arrows: true,
			dots: true,
			appendDots: $(".s-post .slick-arrows"),
			prevArrow: document.querySelector(".s-post .slick-prev"),
			nextArrow: document.querySelector(".s-post .slick-next"),
			responsive: [
				{
					breakpoint: 768,
					settings: { slidesToShow: 2, slidesToScroll: 1 }
				},
				{
					breakpoint: 450,
					settings: { slidesToShow: 1, slidesToScroll: 1 }
				}
			]
		});
	}

	if ($(".news-slider")[0]) {
		$(".news-slider").slick({
			infinite: true,
			slidesToShow: 1,
			slidesToScroll: 1,
			arrows: true,
			dots: false,
			prevArrow: document.querySelector(".news-text .slick-prev"),
			nextArrow: document.querySelector(".news-text .slick-next")
		});
	}

	if ($(".party__list")[0]) {
		$(".party__list").not(".slick-initialized").slick({
			infinite: true,
			slidesToShow: 1,
			slidesToScroll: 1,
			centerMode: true,
			arrows: true,
			dots: true,
			prevArrow: document.querySelector(".party .slick-prev"),
			nextArrow: document.querySelector(".party .slick-next")
		});
	}

	if ($(".party__list-item-text-more")[0]) {
		$(".party__list-item-text-more").on("click", function () {
			$(".party__poopup:nth-child(" + $(this).data("number") + ")").removeClass("hidden");
			$(document).mouseup(function (e) {
				var div = $(".party__poopup");
				if (!div.is(e.target) && div.has(e.target).length === 0) {
					div.addClass("hidden");
				}
			});
		});
	}

	if ($(".neuropsychology-slider__list")[0]) {
		$(".neuropsychology-slider__list").not(".slick-initialized").slick({
			infinite: false,
			slidesToShow: 3,
			slidesToScroll: 1,
			centerMode: false,
			arrows: true,
			dots: true,
			prevArrow: document.querySelector(".neuropsychology-slider .slick-prev"),
			nextArrow: document.querySelector(".neuropsychology-slider .slick-next"),
			responsive: [
				{
					breakpoint: 680,
					settings: { slidesToShow: 1, slidesToScroll: 1 }
				}
			]
		});
	}

	if ($(".reviews__list")[0]) {
		$(".reviews__list").slick({
			infinite: true,
			slidesToShow: 3,
			slidesToScroll: 1,
			arrows: true,
			dots: true,
			prevArrow: document.querySelector(".reviews .slick-prev"),
			nextArrow: document.querySelector(".reviews .slick-next"),
			responsive: [
				{
					breakpoint: 768,
					settings: { slidesToShow: 2, slidesToScroll: 1 }
				},
				{
					breakpoint: 450,
					settings: { slidesToShow: 1, slidesToScroll: 1 }
				}
			]
		});
	}

	if ($(".image-popup-vertical-fit")[0]) {
		$(".image-popup-vertical-fit").magnificPopup({
			type: "image",
			closeOnContentClick: true,
			closeBtnInside: false,
			fixedContentPos: true,
			mainClass: "mfp-no-margins mfp-with-zoom",
			image: { verticalFit: true },
			zoom: {
				enabled: true,
				duration: 300
			}
		});
	}

	function eyeIconClick() {
		$(".icon__eye").click(function () {
			$(this).hide();
			$(this).prev().prev().hide();
		});
	}
	eyeIconClick();

	$(".reviews__list").on("breakpoint", function () {
		eyeIconClick();
	});



	$(".services__list-item-right-button").on("click", function () {
		$(".how-work__poopup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$("body").css({ overflow: "hidden" });
		$(".how-work__poopup").find(".poopup__inputs").show();
		$(".how-work__poopup").find(".poopup__title").html("Записаться");
		$(".how-work__poopup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(".services-type").val($(this).data("type"));
		$(".services-type-email_title").val($(this).data("email"));
		$(document).click(function (e) {
			var div = $(".how-work__poopup");
			var divsvg = $(".how-work__poopup-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".services__inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;

		$(".services__inputs .poopup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".services__inputs .poopup__inputs-checkbox input").prop("checked") === false) {
			$(".services__inputs .poopup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".services__inputs .poopup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".services__inputs .poopup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".services__inputs .poopup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			});
			$(".how-work__poopup").find(".poopup__inputs").hide();
			$(".how-work__poopup").find(".poopup__title").html("Спасибо за обращение!");
			$(".how-work__poopup").find(".poopup__description").html("Наш администратор вскоре с Вами свяжется!");
		}
	});

	$(".how-work__poopup-svg").click(function () {
		$(".how-work__poopup").addClass("hidden");
		$(".consultation-overlay").addClass("hidden");
		$("body").css({ overflow: "auto" });
	});
	$(".consultation-overlay").click(function () {
		$(".how-work__poopup").addClass("hidden");
		$(".consultation-overlay").addClass("hidden");
		$("body").css({ overflow: "auto" });
	});

	$(".icon__close ").on("click", function () {
		$(this).parent().addClass("hidden");
	});
	$(".signup__poopup-svg").click(function () {
		$(".signup__poopup").addClass("hidden");
	});

	function ensureForeignPhonePopup() {
		if ($(".phone-country-popup").length && $(".phone-country-popup-overlay").length) {
			return;
		}

		$("body").append(`
			<div class="phone-country-popup-overlay hidden"></div>
			<div class="phone-country-popup poopup hidden" role="dialog" aria-modal="true" aria-labelledby="phone-country-popup-title">
				<button type="button" class="phone-country-popup__close" aria-label="Закрыть"></button>
				<div class="phone-country-popup__title" id="phone-country-popup-title">Если Вы находитесь не в России, пожалуйста, напишите нам</div>
				<div class="phone-country-popup__socials">
					<a href="https://api.whatsapp.com/send/?phone=79266699546" target="_blank" rel="noopener" aria-label="WhatsApp">
						<svg width="44" height="44" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
							<path fill-rule="evenodd" clip-rule="evenodd" d="M15.17 4.80163C13.7983 3.42913 11.9742 2.67246 10.0308 2.67163C6.025 2.67163 2.76583 5.92913 2.765 9.9333C2.76333 11.2075 3.0975 12.46 3.73416 13.5641L2.70333 17.3275L6.555 16.3175C7.62083 16.8975 8.81417 17.2016 10.0275 17.2016H10.0308C14.035 17.2016 17.2942 13.9433 17.2958 9.93913C17.2967 7.99913 16.5417 6.17496 15.17 4.80163Z" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
							<path d="M10.9125 11.2999L11.2508 10.9641C11.5617 10.6558 12.0533 10.6166 12.4117 10.8683C12.7583 11.1116 13.0717 11.3299 13.3633 11.5333C13.8267 11.8549 13.8825 12.5149 13.4833 12.9133L13.1842 13.2124" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
							<path d="M6.7875 6.81583L7.08667 6.51666C7.485 6.11833 8.145 6.17416 8.46667 6.63666C8.66917 6.92833 8.8875 7.24166 9.13167 7.58833C9.38333 7.94666 9.345 8.43833 9.03583 8.74916L8.7 9.08749" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
							<path d="M13.1842 13.2126C11.95 14.4409 9.87583 13.3976 8.23833 11.7593" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
							<path d="M8.24 11.7618C6.6025 10.1234 5.55917 8.05008 6.7875 6.81592" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
							<path d="M8.7 9.0874C8.96584 9.50657 9.30667 9.92157 9.69167 10.3066L9.69334 10.3082C10.0783 10.6932 10.4933 11.0341 10.9125 11.2999" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					</a>
					<a href="https://t.me/ormas_center" target="_blank" rel="noopener" aria-label="Telegram">
						<svg width="44" height="44" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
							<path d="M21.1453 6.41983L18.2478 19.6583C18.0291 20.5925 17.4592 20.8251 16.6493 20.3852L12.2342 17.2332L10.1041 19.2185C9.8682 19.4471 9.67138 19.6378 9.2167 19.6378L9.53422 15.2818L17.7163 8.11875C18.0723 7.81179 17.6389 7.64103 17.1636 7.94866L7.04824 14.1198L2.69349 12.7989C1.74642 12.5125 1.72928 11.8813 2.891 11.4408L19.9239 5.08303C20.7125 4.79666 21.4025 5.25312 21.1453 6.4205V6.41983Z" fill="#FFFFFF" />
						</svg>
					</a>
				</div>
			</div>
		`);
	}

	function openForeignPhonePopup() {
		ensureForeignPhonePopup();
		$(".phone-country-popup").removeClass("hidden");
		$(".phone-country-popup-overlay").removeClass("hidden");
	}

	function closeForeignPhonePopup() {
		$(".phone-country-popup").addClass("hidden");
		$(".phone-country-popup-overlay").addClass("hidden");
	}

	var activeIntlTelInput = null;

	function getIntlSelectedCountry(input) {
		var phoneInstance = $(input).data("intlTelInput");

		if (!phoneInstance) {
			return null;
		}

		if (typeof phoneInstance.getSelectedCountry === "function") {
			return phoneInstance.getSelectedCountry();
		}

		if (typeof phoneInstance.getSelectedCountryData === "function") {
			return phoneInstance.getSelectedCountryData();
		}

		return null;
	}

	function maybeOpenForeignPhonePopup(input) {
		var countryData = getIntlSelectedCountry(input);

		if (countryData && countryData.iso2 && countryData.iso2 !== "ru") {
			openForeignPhonePopup();
		}
	}

	function updateIntlPhoneValue(input) {
		var phoneInstance = $(input).data("intlTelInput");

		if (!phoneInstance) {
			return;
		}

		var phoneNumber = typeof phoneInstance.getNumber === "function" ? phoneInstance.getNumber() : "";

		if (phoneNumber) {
			input.value = phoneNumber;
		}
	}

	function initPhoneCountryFields(context) {
		$(context).find(".phone-mask").addBack(".phone-mask").each(function () {
			var $input = $(this);
			var input = this;

			if ($input.data("phoneCountryReady") || typeof window.intlTelInput === "undefined") {
				return;
			}

			$input.data("phoneCountryReady", true);
			$input.attr({
				type: "tel",
				inputmode: "tel",
				autocomplete: "tel"
			});

			var phoneInstance = window.intlTelInput(input, {
				initialCountry: "ru",
				separateDialCode: true,
				formatAsYouType: true
			});

			$input.data("intlTelInput", phoneInstance);

			$input.on("focus.intlTelInput click.intlTelInput", function () {
				activeIntlTelInput = input;
			});

			input.addEventListener("countrychange", function () {
				activeIntlTelInput = input;
				maybeOpenForeignPhonePopup(input);
			});

			var $form = $input.closest("form");

			if ($form.length && !$form.data("intlTelInputSubmitReady")) {
				$form.data("intlTelInputSubmitReady", true);
				$form.on("submit.intlTelInput", function () {
					$(this).find(".phone-mask").each(function () {
						updateIntlPhoneValue(this);
					});
				});
			}
		});
	}

	document.addEventListener("countrychange", function (event) {
		if (event.target && event.target.classList && event.target.classList.contains("phone-mask")) {
			activeIntlTelInput = event.target;
			maybeOpenForeignPhonePopup(event.target);
		}
	}, true);

	document.addEventListener("submit", function (event) {
		$(event.target).find(".phone-mask").each(function () {
			updateIntlPhoneValue(this);
		});
	}, true);

	initPhoneCountryFields(document);

	if (window.MutationObserver) {
		new MutationObserver(function (mutations) {
			mutations.forEach(function (mutation) {
				mutation.addedNodes.forEach(function (node) {
					if (node.nodeType === 1) {
						initPhoneCountryFields(node);
					}
				});
			});
		}).observe(document.body, { childList: true, subtree: true });
	}

	if (typeof window.intlTelInput === "undefined") {
		setTimeout(function () {
			initPhoneCountryFields(document);
		}, 500);
	}

	$(document).on("focus click", ".phone-mask", function () {
		activeIntlTelInput = this;
	});

	$(document).on("mousedown click", ".iti__selected-country", function () {
		var input = $(this).closest(".iti").find(".phone-mask")[0];

		if (input) {
			activeIntlTelInput = input;
		}
	});

	$(document).on("click", ".iti__country", function () {
		var input = activeIntlTelInput;

		setTimeout(function () {
			maybeOpenForeignPhonePopup(input);
		}, 0);
	});

	$(document).on("click", ".phone-country-popup__close, .phone-country-popup-overlay", function () {
		closeForeignPhonePopup();
	});

	$(document).on("keyup", function (event) {
		if (event.key === "Escape" || event.keyCode === 27) {
			closeForeignPhonePopup();
		}
	});
	$(".signup__inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;

		$(".signup__inputs .signup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if (!$("#signupCheckbox").prop("checked")) {
			$(".signup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".signup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".signup__inputs .signup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".signup__inputs-checkbox input").prop("checked", false);
			// Здесь отправка на request.php
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			});
			$(".signup__poopup").removeClass("hidden");
		}

		$(document).click(function (e) {
			var div = $(".signup__poopup");
			var divsvg = $(".signup__poopup-svg");
			if ((!div.is(e.target) && div.has(e.target).length === 0) || divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".useful-main-form").submit(function (event) {
		event.preventDefault();
		var formData = ormasFormData(this);

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		if ($(this).find(".useful__right-input").val().length === 0) {
			$(this).find(".useful__right-input").addClass("error");
		} else {
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					$(this).find("input").removeClass("error");
					$(this).find("input").val("");
					$(".useful__right-button--more").text(mailResult ? "Мы отправим Вам материалы в ближайшее время!" : "Произошла ошибка при отправке");
					$(".useful__right-button--more").prop("disabled", true);
					setTimeout(function () {
						$(".useful__right-button--more").text("Скачать");
						$(".useful__right-button--more").prop("disabled", false);
					}, 5000);
				},
				error: function () {
					$(".useful__right-button--more").text("Произошла ошибка при отправке");
				}
			});
		}
	});

	// Certificates
	if ($(".certificates")[0]) {
		if ($(".certificates__list")[0]) {
			$(".certificates__list").not(".slick-initialized").slick({
				infinite: true,
				slidesToShow: 3,
				slidesToScroll: 1,
				arrows: true,
				dots: true,
				appendDots: $("body.home").length ? $(".certificates .slick-arrows") : $(".certificates__list"),
				prevArrow: document.querySelector(".certificates .slick-prev"),
				nextArrow: document.querySelector(".certificates .slick-next"),
				responsive: [
					{
						breakpoint: 768,
						settings: { slidesToShow: 2, slidesToScroll: 1 }
					},
					{
						breakpoint: 450,
						settings: { slidesToShow: 1, slidesToScroll: 1 }
					}
				]
			});
		}
	}

	if ($(".image-popup-vertical-fit")[0]) {
		$(".image-popup-vertical-fit").magnificPopup({
			type: "image",
			closeOnContentClick: true,
			closeBtnInside: false,
			fixedContentPos: true,
			mainClass: "mfp-no-margins mfp-with-zoom",
			image: { verticalFit: true },
			zoom: {
				enabled: true,
				duration: 300
			}
		});
	}

	function eyeIconClickSecond() {
		if ($(".icon__eye-second")[0]) {
			$(".icon__eye-second").click(function () {
				$(this).hide();
				$(this).prev().prev().hide();
			});
		}
	}
	eyeIconClickSecond();

	if ($(".certificates__list")[0]) {
		$(".certificates__list").on("breakpoint", function () {
			eyeIconClickSecond();
		});
	}

	$(".consultation__inputs").submit(function (event) {
		function displayFeedbackMessage(result) {
			$(".container-consultation").prepend(`
				<div class="poopup-consultation__poopup">
						<div class="poopup-consultation__poopup-wrapper">
								<div class="poopup-consultation__title">${result ? 'Спасибо за обращение!' : 'Произошла ошибка при отправке'}</div>
								<div class="poopup-consultation__description">${result ? 'Мы перезвоним Вам, как только освободится один из специалистов' : 'Произошла ошибка на стороне сайта. Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>, телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'}</div>
						</div>
						<div class="poopup-consultation__close-wrapper">
								<div class="poopup-consultation__close"></div>
						</div>
				</div>
			`);
		}
		event.preventDefault();
		var error = 0;
		var checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		$(".consultation__inputs .consultation__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".signup__inputs-checkbox input").prop("checked") === false) {
			$(".signup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".signup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".consultation__inputs .consultation__inputs-input").each(function () {
				$(this).val("");
			});
			$(".signup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					displayFeedbackMessage(mailResult);
					$(".poopup-consultation__close").click(function () {
						$(".poopup-consultation__poopup").addClass("consultation-hide");
						$(".consultation__inputs").removeClass("consultation-hide");
						$(".consultation__text").removeClass("consultation-hide");
						$(".greeting").removeClass("active");
						$(".container").removeClass("active");
						$(".consultation").removeClass("active");
					});
				},
				error: function () {
					displayFeedbackMessage(false)
				}
			});
			$(".consultation__inputs").addClass("consultation-hide");
			$(".consultation__text").addClass("consultation-hide");
			$(".greeting").addClass("active");
			$(".container").addClass("active");
			$(".consultation").addClass("active");
		}
	});

	$(".reviews__top-line-column-inputs-material").submit(function (event) {
		function displayFeedbackMessage(result) {
			$('#reviews-feedback').prepend(`
			<div class="reviews__popup poopup hidden">
				<svg style="cursor: pointer;" class="reviews__popup-svg" width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
					<path clip-rule="evenodd" d="M7.29289 8.6957L10.6194 12L7.29289 15.3043C6.90237 15.6922 6.90237 16.3212 7.29289 16.7091C7.68342 17.097 8.31658 17.097 8.70711 16.7091L12 13.4382L15.2929 16.7091C15.6834 17.097 16.3166 17.097 16.7071 16.7091C17.0976 16.3212 17.0976 15.6922 16.7071 15.3043L13.3806 12L16.7071 8.6957C17.0976 8.30778 17.0976 7.67885 16.7071 7.29094C16.3166 6.90302 15.6834 6.90302 15.2929 7.29094L12 10.5618L8.70711 7.29094C8.31658 6.90302 7.68342 6.90302 7.29289 7.29094C6.90237 7.67885 6.90237 8.30778 7.29289 8.6957Z" />
				</svg>
				<div class="poopup__title">${result ? 'Спасибо за обращение!' : 'Произошла ошибка при отправке'}</div>
				<div class="poopup__description">${result ? 'Наш администратор вскоре с Вами свяжется!' : 'Произошла ошибка на стороне сайта. Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>, телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'}</div>
			</div>`)
		}

		event.preventDefault();
		var error = 0;
		var checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		if ($(".reviews_page_form .reviews__top-line-column-inputs-textarea").val().length === 0) {
			$(".reviews_page_form .reviews__top-line-column-inputs-textarea").addClass("error");
		} else {
			$(".reviews_page_form .reviews__top-line-column-inputs-textarea").removeClass("error");
		}

		$(".reviews .reviews__top-line-column-inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".reviews_page_form .reviews__top-line-column-inputs-checkbox input").prop("checked") === false) {
			$(".reviews_page_form .reviews__top-line-column-inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".reviews_page_form .reviews__top-line-column-inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					$(".reviews_page_form .reviews__top-line-column-inputs-input").each(function () {
						$(this).val("");
					});
					$(".reviews_page_form .reviews__top-line-column-inputs-textarea").val("");
					$(".reviews_page_form .reviews__top-line-column-inputs-checkbox input").prop("checked", false);
					displayFeedbackMessage(mailResult);
					$(".reviews__popup").removeClass("hidden");
				},
				done: function () {
					$(".reviews_page_form .reviews__popup-svg").click(function () {
						$(".reviews_page_form .reviews__popup").addClass("hidden");
					});
				},
				error: function () {
					displayFeedbackMessage(false);
				}
			});
		}

		$(document).click(function (e) {
			var div = $(".reviews_page_form .reviews__popup");
			var divsvg = $(".reviews_page_form .reviews__popup-svg");
			if ((!div.is(e.target) && div.has(e.target).length === 0) || divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".footer__top-line-column-inputs").submit(function (event) { 
		function displayFeedbackMessage(result) {
			$('#footer-feedback').prepend(`
			<div class="footer__popup poopup hidden">
				<svg style="cursor: pointer;" class="footer__popup-svg" width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
					<path clip-rule="evenodd" d="M7.29289 8.6957L10.6194 12L7.29289 15.3043C6.90237 15.6922 6.90237 16.3212 7.29289 16.7091C7.68342 17.097 8.31658 17.097 8.70711 16.7091L12 13.4382L15.2929 16.7091C15.6834 17.097 16.3166 17.097 16.7071 16.7091C17.0976 16.3212 17.0976 15.6922 16.7071 15.3043L13.3806 12L16.7071 8.6957C17.0976 8.30778 17.0976 7.67885 16.7071 7.29094C16.3166 6.90302 15.6834 6.90302 15.2929 7.29094L12 10.5618L8.70711 7.29094C8.31658 6.90302 7.68342 6.90302 7.29289 7.29094C6.90237 7.67885 6.90237 8.30778 7.29289 8.6957Z" />
				</svg>
				<div class="poopup__title">${result ? 'Спасибо за обращение!' : 'Произошла ошибка при отправке'}</div>
				<div class="poopup__description">${result ? 'Наш администратор вскоре с Вами свяжется!' : 'Произошла ошибка на стороне сайта. Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>, телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'}</div>
			</div>`)
		}

		event.preventDefault();
		var error = 0;
		var checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		if ($(".footer .footer__top-line-column-inputs-textarea").val().length === 0) {
			$(".footer .footer__top-line-column-inputs-textarea").addClass("error");
		} else {
			$(".footer .footer__top-line-column-inputs-textarea").removeClass("error");
		}

		$(".footer .footer__top-line-column-inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".footer .footer__top-line-column-inputs-checkbox input").prop("checked") === false) {
			$(".footer .footer__top-line-column-inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".footer .footer__top-line-column-inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					$(".footer .footer__top-line-column-inputs-input").each(function () {
						$(this).val("");
					});
					$(".footer .footer__top-line-column-inputs-textarea").val("");
					$(".footer .footer__top-line-column-inputs-checkbox input").prop("checked", false);
					displayFeedbackMessage(mailResult);
					$(".footer__popup").removeClass("hidden");
				},
				done: function () {
					$(".footer .footer__popup-svg").click(function () {
						$(".footer .footer__popup").addClass("hidden");
					});
				},
				error: function () {
					displayFeedbackMessage(false);
				}
			});
		}

		$(document).click(function (e) {
			var div = $(".footer .footer__popup");
			var divsvg = $(".footer .footer__popup-svg");
			if ((!div.is(e.target) && div.has(e.target).length === 0) || divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	// Логика бургер-меню
	$(".header__burger").click(function () {
		$(".header__burger-poopup").addClass("active");
		$(".header__separate").addClass("active");
	});

	var defaultNavigationHtml = $(".header__nav-burger").html();
	var prevNavigationListHtml;

	function allNavigationItems() {
		$(".header__burger-poopup a").click(function (e) {
			if (e.target.classList.contains("button-back") || e.target.classList.contains("button-back-svg")) {
				e.preventDefault();
				if (e.target.innerText === "Наши услуги") {
					$(".header__nav-burger").html(defaultNavigationHtml);
				} else {
					$(".header__nav-burger").html(prevNavigationListHtml);
				}
				allNavigationItems();
				return;
			}
			var firstElementList = e.target.parentElement.querySelector(".sub-menu");
			if (!firstElementList) {
				$(".header__burger-poopup").removeClass("active");
				$(".header__separate").removeClass("active");
				return;
			}
			e.preventDefault();
			var firstLevelList = Array.from(firstElementList.querySelectorAll("li")).filter(function (node) {
				return node.parentNode === firstElementList;
			});
			var buttonBackHtml =
				'<li class="menu-item menu-item-type-custom menu-item-object-custom button-back-wrapper">' +
				'<a href="/" class="button-back">' +
				'<svg class="button-back-svg" width="11" height="18" viewBox="0 0 11 18" fill="none" xmlns="http://www.w3.org/2000/svg">' +
				'<path d="M9.5 17L1.5 9L9.5 1" stroke="#2E1AB0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
				"</svg>" +
				e.target.innerText +
				"</a>" +
				"</li>";

			var nextNavigationListHtml = buttonBackHtml;
			firstLevelList.forEach(function (li) {
				nextNavigationListHtml += li.outerHTML;
			});

			prevNavigationListHtml = $(".header__nav-burger").html();
			$(".header__nav-burger").html(nextNavigationListHtml);
			allNavigationItems();
		});
	}

	allNavigationItems();

	$(".header__burger-poopup .icon__close").on("click", function () {
		$(".header__burger-poopup").toggleClass("active");
		$(".header__separate").toggleClass("active");
	});

	var headerNode = $("#header");
	var headerNodeHeight = headerNode.height();
	$(window).scroll(function () {
		if ($(window).scrollTop() > headerNodeHeight) {
			headerNode.addClass("active");
		} else {
			headerNode.removeClass("active");
		}
	});

	$(".close-btn").click(function () {
		$(".header__burger-poopup").removeClass("active");
		$(".header__separate").removeClass("active");
	});

	document.addEventListener("DOMContentLoaded", function () {
		var link = document.querySelector(".target-link");
		if (link) {
			link.addEventListener("click", function (e) {
				e.preventDefault();
				var href = link.getAttribute("href").substring(1);
				var scrollTarget = document.getElementById(href);
				var topOffset = 0;
				if (window.innerWidth <= 800) {
					topOffset = 290;
				} else {
					topOffset = 220;
				}
				if (scrollTarget) {
					var elementPosition = scrollTarget.getBoundingClientRect().top;
					var offsetPosition = elementPosition - topOffset;
					window.scrollBy({ top: offsetPosition });
				}
			});
		}
	});

	var listNavigationItems = document.querySelectorAll(".menu-item");
	if (listNavigationItems) {
		listNavigationItems.forEach(function (item) {
			item.addEventListener("click", function (e) {
				if (e.target.href && e.target.href.match("none")) {
					e.preventDefault();
					return;
				}
			});
			item.addEventListener("mouseover", function () {
				if (window.innerWidth <= 1024) return;
				var subList = item.querySelector(".sub-menu");
				var link = item.querySelector("a");
				if (subList) {
					subList.classList.add("active");
					link.classList.add("active");
				}
				if (!subList && link.innerText !== "Наши услуги") {
					var allItems = document.querySelectorAll(".menu-item");
					if (allItems) {
						allItems.forEach(function (elem) {
							var subMenu = elem.querySelector(".sub-menu");
							var linkMenu = elem.querySelector("a");
							if (subMenu) subMenu.classList.remove("active");
							if (linkMenu) linkMenu.classList.remove("active");
						});
					}
				}
			});
		});

		var headerNav = document.querySelector(".header__nav");
		var subList = headerNav.querySelector(".sub-menu");
		var links = headerNav.querySelectorAll("a");
		document.addEventListener("mouseover", function (ev) {
			if (!headerNav.contains(ev.target)) {
				if (subList) subList.classList.remove("active");
				links.forEach(function (item) {
					item.classList.remove("active");
				});
			}
		});
	}

	var forms = document.querySelectorAll(".form-help-book");
	if (forms) {
		forms.forEach(function (form) {
			form.addEventListener("submit", function (e) {
				function displayFeedbackMessage(result) {
					var buttonSend = form.querySelector(".useful__right-button");
					if (buttonSend) {
						buttonSend.innerText = result ? "Мы отправим Вам материалы в ближайшее время!" : "Произошла ошибка при отправке";
						buttonSend.setAttribute("disabled", "disabled");
						setTimeout(function () {
							buttonSend.innerText = "Скачать";
							buttonSend.removeAttribute("disabled");
						}, 5000);
					}
				}
				e.preventDefault();
				var error = 0;
				var checked = false;
				var inputs = form.querySelectorAll(".useful__right-input");
				if (inputs) {
					inputs.forEach(function (input) {
						if (input.value.length === 0) {
							input.classList.add("error");
							error++;
						} else {
							input.classList.remove("error");
						}
					});
				}
				var checkbox = form.querySelector(".useful__checkbox");
				var visibleCheckbox = form.querySelector(".site-checkbox__checkbox");
				if (checkbox) {
					if (!checkbox.checked) {
						visibleCheckbox.classList.add("error");
						checked = false;
					} else {
						visibleCheckbox.classList.remove("error");
						checked = true;
					}
				}
				if (error === 0 && checked) {
					var formData = ormasFormData(form);
					if (inputs) {
						inputs.forEach(function (input) {
							input.value = "";
							input.classList.remove("error");
						});
					}
					checkbox.checked = false;
					visibleCheckbox.classList.remove("error");
					$.ajax({
						type: "POST",
						url: "/wp-admin/admin-post.php",
						data: formData,
						success: function (data) {
							var mailResult = JSON.parse(data);
							displayFeedbackMessage(mailResult);
						},
						error: function () {
							displayFeedbackMessage(false);
						}
					});
				}
			});
		});
	}

	$(".materials-form__item .footer__top-line-column-inputs-material").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;

		if ($(this).find(".footer__top-line-column-inputs-textarea").val().length === 0) {
			$(this).find(".footer__top-line-column-inputs-textarea").addClass("error");
		} else {
			$(this).find(".footer__top-line-column-inputs-textarea").removeClass("error");
		}

		$(this).find(".footer__top-line-column-inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(this).find(".footer__top-line-column-inputs-checkbox input").prop("checked") === false) {
			$(this).find(".footer__top-line-column-inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(this).find(".footer__top-line-column-inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(this).find(".footer__top-line-column-inputs-input").each(function () {
				$(this).val("");
			});
			$(this).find(".footer__top-line-column-inputs-textarea").val("");
			$(this).find(".footer__top-line-column-inputs-checkbox input").prop("checked", false);

			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			}).then(() => {
				$(this).find(".footer__popup").removeClass("hidden");
				setTimeout(() => {
					$(this).find(".footer__popup").addClass("hidden");
				}, 5000);
			});
		}
	});

	$(".how-work__button").on("click", function () {
		$(".how-work__poopup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".how-work__poopup .poopup__inputs-input").removeClass("error");
		$(".how-work__poopup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".how-work__poopup").find(".poopup__inputs").show();
		$(".how-work__poopup").find(".poopup__title").html("Записаться");
		$(".how-work__poopup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".how-work__poopup");
			var divsvg = $(".how-work__poopup-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".how-work__inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  
		
		$(".how-work__inputs .poopup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".how-work__inputs .poopup__inputs-checkbox input").prop("checked") === false) {
			$(".how-work__inputs .poopup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".how-work__inputs .poopup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		function displayFeedbackMessage(result) {
			$(".how-work__poopup").find(".poopup__inputs").hide();
			$(".how-work__poopup").find(".poopup__title").html(result ? "Спасибо за обращение!" : "Произошла ошибка при отправке");
			$(".how-work__poopup").find(".poopup__description").html(
				result ? "Наш администратор вскоре с Вами свяжется!" : 'Произошла ошибка на стороне сайта. Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>, телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'
			);
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".how-work__inputs .poopup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".how-work__inputs .poopup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					displayFeedbackMessage(mailResult);
				},
				error: function () {
					displayFeedbackMessage(false);
				}
			});
		}
	});

	$(".page-service__inputs").submit(function (event) {
		function displayFeedbackMessage(result) {
			$(".servise-form").prepend(`
				<div class="servise-form__send-form show">
					<p class="servise-form__close"></p>
					<p class="servise-form__title">${result ? 'Спасибо <br> за обращение!' : 'Произошла ошибка при отправке'}</p>
					<p class="servise-form__des">${result ? 'Мы перезвоним Вам, <br> как только освободится один из специалистов' : 'Произошла ошибка на стороне сайта. Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>, телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'}</p>
				</div>`)
		}
		event.preventDefault();
		var error = 0;
		var checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		$(".page-service__inputs .page-service__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".page-service__inputs-checkbox input").prop("checked") === false) {
			$(".page-service__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".page-service__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".page-service__inputs .page-service__inputs-input").each(function () {
				$(this).val("");
			});
			$(".page-service__inputs-checkbox input").prop("checked", false);
			// $(".servise-form__send-form").addClass("show");
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					var mailResult = JSON.parse(data);
					displayFeedbackMessage(mailResult);
				},
				done: function () {
					$(".servise-form__close").click(function () {
						$(".servise-form__send-form").removeClass("show");
						$(".page-service__inputs-checkbox").removeClass("error");
						$(".page-service__inputs .page-service__inputs-input").each(function () {
							$(this).removeClass("error");
						});
					});
				},
				error: function () {
					displayFeedbackMessage(false);
				}
			});
			setTimeout(function () {
				$(".page-service__inputs-checkbox").removeClass("error");
				$(".page-service__inputs .page-service__inputs-input").each(function () {
					$(this).removeClass("error");
				});
				$(".servise-form__send-form").removeClass("show");
			}, 5000);
		}
	});

	// frequent-questions

	$(".frequent-questions__button").on("click", function () {
		$(".frequent-questions__poopup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".frequent-questions__poopup .poopup__inputs-input").removeClass("error");
		$(".frequent-questions__poopup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".frequent-questions__poopup").find(".poopup__inputs").show();
		$(".frequent-questions__poopup").find(".poopup__title").html("Остались вопросы?");
		$(".frequent-questions__poopup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".frequent-questions__poopup");
			var divsvg = $(".how-work__poopup-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	// Повторяющиеся .how-work__button -> психологическая поддержка
	$(".how-work__button").on("click", function () {
		$(".psychological-support-popup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".psychological-support-popup .poopup__inputs-input").removeClass("error");
		$(".psychological-support-popup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".psychological-support-popup").find(".poopup__inputs").show();
		$(".psychological-support-popup").find(".poopup__title").html("Записаться");
		$(".psychological-support-popup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".psychological-support-popup");
			var divsvg = $(".psychological-support-popup-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".psychological-support__inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;
		$(".psychological-support__inputs .poopup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".psychological-support__inputs .poopup__inputs-checkbox input").prop("checked") === false) {
			$(".psychological-support__inputs .poopup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".psychological-support__inputs .poopup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".psychological-support__inputs .poopup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".psychological-support__inputs .poopup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			});
			$(".psychological-support-popup").find(".poopup__inputs").hide();
			$(".psychological-support-popup").find(".poopup__title").html("Спасибо за обращение!");
			$(".psychological-support-popup").find(".poopup__description").html(
				"Наш администратор вскоре с Вами свяжется!"
			);
		}
	});

	// ps-services-and-prices
	$(".ps-services-and-prices-btn").on("click", function () {
		$(".ps-services-and-prices-popup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".ps-services-and-prices-popup .poopup__inputs-input").removeClass("error");
		$(".ps-services-and-prices-popup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".ps-services-and-prices-popup").find(".poopup__inputs").show();
		$(".ps-services-and-prices-popup").find(".poopup__title").html("Записаться");
		$(".ps-services-and-prices-popup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".ps-services-and-prices-popup");
			var divsvg = $(".ps-services-and-prices-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".how-work__button").on("click", function () {
		$(".ps-services-and-prices-popup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".ps-services-and-prices-popup .poopup__inputs-input").removeClass("error");
		$(".ps-services-and-prices-popup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".ps-services-and-prices-popup").find(".poopup__inputs").show();
		$(".ps-services-and-prices-popup").find(".poopup__title").html("Записаться");
		$(".ps-services-and-prices-popup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".ps-services-and-prices-popup");
			var divsvg = $(".ps-services-and-prices-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".ps-services-and-prices-inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;
		$(".ps-services-and-prices-inputs .poopup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		if ($(".ps-services-and-prices-inputs .poopup__inputs-checkbox input").prop("checked") === false) {
			$(".ps-services-and-prices-inputs .poopup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".ps-services-and-prices-inputs .poopup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".ps-services-and-prices-inputs .poopup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".ps-services-and-prices-inputs .poopup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			});
			$(".ps-services-and-prices-popup").find(".poopup__inputs").hide();
			$(".ps-services-and-prices-popup").find(".poopup__title").html("Спасибо за обращение!");
			$(".ps-services-and-prices-popup").find(".poopup__description").html(
				"Наш администратор вскоре с Вами свяжется!"
			);
		}
	});

	$(".psychological-support-how-work-button").on("click", function () {
		$(".psychological-support-how-work-popup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".psychological-support-how-work-popup .poopup__inputs-input").removeClass("error");
		$(".psychological-support-how-work-popup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".psychological-support-how-work-popup").find(".poopup__inputs").show();
		$(".psychological-support-how-work-popup").find(".poopup__title").html("Записаться");
		$(".psychological-support-how-work-popup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".psychological-support-how-work-popup");
			var divsvg = $(".psychological-support-how-work-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".how-work__button").on("click", function () {
		$(".psychological-support-how-work-popup").removeClass("hidden");
		$(".consultation-overlay").removeClass("hidden");
		$(".psychological-support-how-work-popup .poopup__inputs-input").removeClass("error");
		$(".psychological-support-how-work-popup .site-checkbox").removeClass("error");
		$("body").css({ overflow: "hidden" });
		$(".psychological-support-how-work-popup").find(".poopup__inputs").show();
		$(".psychological-support-how-work-popup").find(".poopup__title").html("Записаться");
		$(".psychological-support-how-work-popup").find(".poopup__description").html(
			"Оставьте ваши контактные данные, и наш администратор вскоре с Вами свяжется!"
		);
		$(document).click(function (e) {
			var div = $(".psychological-support-how-work-popup");
			var divsvg = $(".psychological-support-how-work-svg");
			if (divsvg.is(e.target)) {
				div.addClass("hidden");
			}
		});
	});

	$(".psychological-support-how-work-inputs").submit(function (event) {
		event.preventDefault();
		var error = 0;
		var checked = false;
		$(".psychological-support-how-work-inputs .poopup__inputs-input").each(function () {
			if ($(this).val().length === 0) {
				$(this).addClass("error");
				error++;
			} else {
				$(this).removeClass("error");
			}
		});

		// В оригинале здесь, скорее всего, точка пропущена:
		if ($(".psychological-support-how-work-inputs .poopup__inputs-checkbox input").prop("checked") === false) {
			$(".psychological-support-how-work-inputs .poopup__inputs-checkbox").addClass("error");
			checked = false;
		} else {
			$(".psychological-support-how-work-inputs .poopup__inputs-checkbox").removeClass("error");
			checked = true;
		}

		if (error === 0 && checked) {
			var formData = ormasFormData(this);
			$(".psychological-support-how-work-inputs .poopup__inputs-input").each(function () {
				$(this).val("");
			});
			$(".psychological-support-how-work-inputs .poopup__inputs-checkbox input").prop("checked", false);
			$.ajax({
				type: "POST",
				url: "/wp-admin/admin-post.php",
				data: formData,
				success: function (data) {
					console.log(data);
				}
			});
			$(".psychological-support-how-work-popup").find(".poopup__inputs").hide();
			$(".psychological-support-how-work-popup").find(".poopup__title").html("Спасибо за обращение!");
			$(".psychological-support-how-work-popup").find(".poopup__description").html(
				"Наш администратор вскоре с Вами свяжется!"
			);
		}
	});

	// Анимации при скролле
	var animItems = document.querySelectorAll("._anim-items");
	if (animItems.length > 0) {
		function animOnScroll() {
			for (var i = 0; i < animItems.length; i++) {
				var animItem = animItems[i];
				var animItemHeight = animItem.offsetHeight;

				function offset(el) {
					var rect = el.getBoundingClientRect(),
						scrollLeft = window.pageXOffset || document.documentElement.scrollLeft,
						scrollTop = window.pageYOffset || document.documentElement.scrollTop;
					return { top: rect.top + scrollTop, left: rect.left + scrollLeft };
				}
				var animItemOffset = offset(animItem).top;
				var animStart = 10;
				var animItemPoint = window.innerHeight - animItemHeight / animStart;
				if (animItemHeight > window.innerHeight) {
					animItemPoint = window.innerHeight - window.innerHeight / animStart;
				}
				if (
					pageYOffset > animItemOffset - animItemPoint &&
					pageYOffset < animItemOffset + animItemHeight
				) {
					animItem.classList.add("_active-anim");
				} else {
					if (!animItem.classList.contains("_stop-anim")) {
						animItem.classList.remove("_active-anim");
					}
				}
			}
		}

		window.addEventListener("scroll", animOnScroll);
		setTimeout(function () {
			animOnScroll();
		}, 800);
	}

	window.addEventListener("scroll", function () {
		var contentItems = document.querySelectorAll(".servise-page-table__content-item");
		if (contentItems.length > 0) {
			var count = -370;
			var allItem = document.querySelectorAll(".services-page__item");
			var client = document.documentElement.clientHeight;
			var height = allItem[0].offsetHeight + 177;
			contentItems.forEach(function (item) {
				count += item.offsetHeight;
			});
			var form = document.querySelector(".servise-form");
			if (document.documentElement.scrollTop >= count) {
				form.style.position = "absolute";
				form.style.bottom = "0";
			} else {
				if (count > 0) {
					form.style.position = "fixed";
					form.style.bottom = "auto";
				}
			}
		}
	});

	if ($(".how_work_slider")) {
		$(".how_work_slider").slick({
			infinite: false,
			slidesToShow: 2,
			slidesToScroll: 1,
			arrows: true,
			variableWidth: true,
			dots: false,
			prevArrow: document.querySelector('.how_work2 .slick-prev'),
			nextArrow: document.querySelector('.how_work2 .slick-next'),
			responsive: [{
				breakpoint: 1024,
				settings: {
					variableWidth: false,
				}
			},
			{
				breakpoint: 768,
				settings: {
					slidesToShow: 1,
					slidesToScroll: 1,
				}
			},
			]
		});
	}

	$('.banner_form .site-inputs').submit(function (event) {
		function displayFeedbackMessage(result) {
			$('.banner_form').prepend(`
			<div class="banner__popup poopup">
				<svg style="cursor: pointer;" class="banner__popup-svg" width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
					<path clip-rule="evenodd" d="M7.29289 8.6957L10.6194 12L7.29289 15.3043C6.90237 15.6922 6.90237 16.3212 7.29289 16.7091C7.68342 17.097 8.31658 17.097 8.70711 16.7091L12 13.4382L15.2929 16.7091C15.6834 17.097 16.3166 17.097 16.7071 16.7091C17.0976 16.3212 17.0976 15.6922 16.7071 15.3043L13.3806 12L16.7071 8.6957C17.0976 8.30778 17.0976 7.67885 16.7071 7.29094C16.3166 6.90302 15.6834 6.90302 15.2929 7.29094L12 10.5618L8.70711 7.29094C8.31658 6.90302 7.68342 6.90302 7.29289 7.29094C6.90237 7.67885 6.90237 8.30778 7.29289 8.6957Z"></path>
				</svg>
				<div class="poopup__title">${result ? 'Спасибо за обращение!' : 'Произошла ошибка при отправке'}</div>
				<div class="poopup__description">${result ? 'Наш администратор вскоре с Вами свяжется!' : 'Произошла ошибка на стороне сайта.<br/> Обратитесь к нам по адресу <a href="mailto:info@ormas.pro">info@ormas.pro</a>,<br/>телефону <a href="tel:+74991137650">+7 (499) 113-76-50</a> или Whatsapp <a href="https://api.whatsapp.com/send/?phone=79266699546">+7 (926) 669-95-46</a>'}</div>
			</div>`)
		}
		event.preventDefault()

		let error = 0;
		let checked = false;

		if (!ormasFormsDevMode() && !window.smartCaptcha) {
			alert('Капча не загрузилась. Обновите страницу.');
			return false;
		}  

		if(chechCaptcha(this)==false) {
			return false;
		}  

		$('.banner_form .site-input').each(function () {
			if ($(this).val().length == 0) {
				$(this).addClass('error')
				error++
			} else {
				$(this).removeClass('error')
			}
		})

		if ($('.banner_form .site-checkbox input').prop('checked') == false) {
			$('.banner_form .site-checkbox').addClass('error')
			checked = false
		} else {
			$('.banner_form .site-checkbox').removeClass('error')
			checked = true
		}

		if (error == 0 && checked) {
			let formData = ormasFormData(this)
			$('.banner_form .site-input').each(function () {
				$(this).val('')
			})
			$('.banner_form .site-checkbox input').prop('checked', false)
			setTimeout(function () {
				$('.banner__popup').addClass('hidden');
			}, 5000);
			$.ajax({
				type: 'POST',
				url: `/wp-admin/admin-post.php`,
				data: formData,
				success: function (result) {
					var mailResult = JSON.parse(result);
					displayFeedbackMessage(mailResult);
				},
				error: function () {
					displayFeedbackMessage(false);
				}
			})
		}

		$(document).click(function (e) {
			var div = $('.banner__popup')
			var divsvg = $('.banner__popup .banner__popup-svg')

			if (!div.is(e.target) &&
				div.has(e.target).length === 0 || divsvg.is(e.target)) {
				div.addClass('hidden')
			}
		});
	})

	var sliders = $('.party__reviews-slider')

	sliders.each(function () {
		$(this).slick({
			infinite: false,
			slidesToShow: 1,
			slidesToScroll: 1,
			arrows: true,
			dots: true,
			adaptiveHeight: true,
			appendArrows: $(this).siblings('.party__reviews-controls'),
			appendDots: $(this).siblings('.party__reviews-controls'),
		});
	})
	

	$('.party__more-btn').click(function () {
		var duration = 300;
		$(this).siblings('.party__more').slideToggle(duration);
		setTimeout(function () {
			sliders.slick('setPosition');
		}, duration)
		$(this).toggleClass('active');

		if ($(this).hasClass('active')) {
			$(this).text('Скрыть');
		} else {
			$(this).text('Подробнее');
		}
	})
});

