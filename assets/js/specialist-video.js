(function () {
	'use strict';

	var card = document.querySelector('[data-specialist-video]');
	if (!card) return;

	var video = card.querySelector('video');
	var playButton = card.querySelector('[data-video-toggle]');
	var muteButton = card.querySelector('[data-video-mute]');
	var expandButton = card.querySelector('[data-video-expand]');
	var closeButton = card.querySelector('[data-video-close]');
	var status = card.querySelector('[data-video-status]');
	var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	var expanded = false;

	function setPlaying(playing) {
		if (!video) return;
		card.classList.toggle('is-playing', playing);
		card.classList.toggle('is-paused', !playing);
		if (playButton) {
			playButton.setAttribute('aria-label', playing ? 'Поставить видео на паузу' : 'Воспроизвести видео');
		}
	}

	function setMuted(muted) {
		if (!video) return;
		video.muted = muted;
		card.classList.toggle('is-muted', muted);
		if (muteButton) {
			muteButton.setAttribute('aria-label', muted ? 'Включить звук видео' : 'Выключить звук видео');
		}
	}

	function setExpanded(next) {
		expanded = next;
		card.classList.toggle('is-expanded', expanded);
		if (expandButton) {
			expandButton.setAttribute('aria-expanded', expanded ? 'true' : 'false');
			expandButton.setAttribute('aria-label', expanded ? 'Уменьшить видео' : 'Увеличить видео');
		}
	}

	function setStatus(text) {
		if (status) status.textContent = text;
	}

	if (expandButton) {
		expandButton.addEventListener('click', function () {
			setExpanded(!expanded);
		});
	}

	if (closeButton) {
		closeButton.addEventListener('click', function () {
			if (video) video.pause();
			card.hidden = true;
			closeButton.blur();
		});
	}

	if (video) {
		if (reduceMotion) {
			video.autoplay = false;
			video.removeAttribute('autoplay');
			video.pause();
			setPlaying(false);
		}

		if (playButton) {
			playButton.addEventListener('click', function () {
				if (video.paused) {
					var promise = video.play();
					if (promise && promise.catch) {
						promise.catch(function () {
							setStatus('Не удалось запустить видео');
						});
					}
				} else {
					video.pause();
				}
			});
		}

		if (muteButton) {
			muteButton.addEventListener('click', function () {
				setMuted(!video.muted);
			});
		}

		video.addEventListener('play', function () {
			setPlaying(true);
			setStatus('');
		});
		video.addEventListener('pause', function () {
			setPlaying(false);
		});
		video.addEventListener('error', function () {
			card.hidden = true;
		});

		setMuted(video.muted);
		setPlaying(!video.paused);

		if (video.paused && !reduceMotion) {
			var autoPlay = video.play();
			if (autoPlay && autoPlay.catch) {
				autoPlay.catch(function () {
					setPlaying(false);
					setStatus('Нажмите, чтобы включить видео');
				});
			}
		}
	}

	setExpanded(false);
})();
