(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canUseDialogs = 'HTMLDialogElement' in window &&
    typeof HTMLDialogElement.prototype.showModal === 'function';

  // Keep every enhancement independent: the static figures and native players
  // remain useful when JavaScript or an optional section is unavailable.
  function prepareDialog(dialog) {
    let opener = null;
    dialog.addEventListener('close', () => {
      document.body.classList.remove('modal-open');
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
    return trigger => {
      if (!dialog.open) {
        opener = trigger || document.activeElement;
        dialog.showModal();
        document.body.classList.add('modal-open');
      }
    };
  }

  function setupTabs() {
    document.querySelectorAll('[data-tabs]').forEach(group => {
      const tabs = [...group.querySelectorAll('[role="tab"]')].filter(tab => tab.closest('[data-tabs]') === group);
      const pairs = tabs.map(tab => ({ tab, panel: get(tab.getAttribute('aria-controls') || tab.dataset.panel) }))
        .filter(pair => pair.panel);
      if (!pairs.length) return;
      function activate(index, focus = false) {
        pairs.forEach(({ tab, panel }, current) => {
          const selected = current === index;
          tab.setAttribute('aria-selected', String(selected));
          tab.tabIndex = selected ? 0 : -1;
          panel.hidden = !selected;
          if (selected && focus) tab.focus();
        });
      }
      pairs.forEach(({ tab }, index) => {
        tab.addEventListener('click', () => activate(index));
        tab.addEventListener('keydown', event => {
          let next = index;
          if (event.key === 'ArrowRight') next = (index + 1) % pairs.length;
          else if (event.key === 'ArrowLeft') next = (index + pairs.length - 1) % pairs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = pairs.length - 1;
          else return;
          event.preventDefault();
          activate(next, true);
        });
      });
      const initial = pairs.findIndex(({ tab }) => tab.getAttribute('aria-selected') === 'true');
      activate(initial < 0 ? 0 : initial);
      group.classList.add('is-enhanced');
    });
  }

  function setupFigureViewer() {
    const links = document.querySelectorAll('a[data-enlarge], a[data-zoom]');
    if (!canUseDialogs || !links.length) return;
    let dialog = get('figure-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'figure-dialog';
      document.body.append(dialog);
    }
    dialog.classList.add('figure-dialog');
    dialog.setAttribute('aria-labelledby', 'figure-title');
    dialog.innerHTML = `
      <div class="figure-toolbar row"><h2 id="figure-title">Figure</h2><button type="button" id="figure-close" aria-label="Close enlarged figure">Close</button></div>
      <div class="figure-toolbar figure-zoom"><label for="figure-zoom">Zoom</label><input id="figure-zoom" type="range" min="100" max="300" step="25" value="100"><output for="figure-zoom">100%</output><a class="figure-original" target="_blank" rel="noopener">Open image</a></div>
      <div class="figure-viewer" tabindex="0" role="region" aria-label="Enlarged figure; scroll to explore"><div class="figure-pin" hidden><img alt="Input images, kept visible while scrolling"></div><img id="figure-image" class="figure-full" alt=""></div>
      <p class="figure-caption"></p>`;
    const open = prepareDialog(dialog);
    const title = dialog.querySelector('#figure-title');
    const image = dialog.querySelector('#figure-image');
    const zoom = dialog.querySelector('#figure-zoom');
    const zoomValue = dialog.querySelector('output');
    const viewer = dialog.querySelector('.figure-viewer');
    const pin = dialog.querySelector('.figure-pin');
    const pinImage = pin.querySelector('img');
    const caption = dialog.querySelector('.figure-caption');
    const original = dialog.querySelector('.figure-original');
    get('figure-close').addEventListener('click', () => dialog.close());
    zoom.addEventListener('input', () => {
      image.style.width = `${zoom.value}%`;
      pinImage.style.width = `${zoom.value}%`;
      zoomValue.textContent = `${zoom.value}%`;
    });
    links.forEach(link => link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const source = link.getAttribute('href');
      if (!source) return;
      event.preventDefault();
      const thumbnail = link.querySelector('img');
      title.textContent = link.dataset.title || link.dataset.caption || thumbnail?.alt || 'Enlarged figure';
      caption.textContent = link.dataset.caption || '';
      caption.hidden = !caption.textContent;
      image.alt = thumbnail?.alt || link.dataset.caption || title.textContent;
      const gifToggle = link.closest('[data-gif]')?.querySelector('[data-gif-toggle]');
      const showStill = thumbnail?.dataset.stillSrc && gifToggle?.getAttribute('aria-pressed') === 'false';
      image.src = showStill ? thumbnail.dataset.stillSrc : source;
      original.href = source;
      pin.hidden = !link.dataset.pin;
      if (link.dataset.pin) pinImage.src = link.dataset.pin;
      else pinImage.removeAttribute('src');
      zoom.value = '100';
      zoomValue.textContent = '100%';
      image.style.width = '100%';
      pinImage.style.width = '100%';
      open(link);
      viewer.scrollTo(0, 0);
    }));
  }

  function setupSamplePairs() {
    const pairs = get('pairs');
    if (!pairs || !canUseDialogs) return;
    const subjects = ['Golden retriever', 'Corgi', 'Lion', 'Macaw', 'Bald eagle', 'Hummingbird', 'Butterfly', 'Standing stones'];
    let dialog = document.querySelector('dialog[aria-labelledby="subject"]');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.setAttribute('aria-labelledby', 'subject');
      dialog.innerHTML = '<div class="row"><h2 id="subject"></h2><button type="button" id="close" aria-label="Close sample comparison">Close</button></div><div class="compare"><figure><figcaption>Looped SiT</figcaption><div class="crop" role="img"></div></figure><figure><figcaption>Looped ConvNeXt</figcaption><div class="crop crop-convnext" role="img"></div></figure></div><div class="row"><button type="button" id="prev">Previous pair</button><span id="count" aria-live="polite"></span><button type="button" id="next">Next pair</button></div>';
      document.body.append(dialog);
    }
    dialog.classList.add('sample-dialog');
    const subject = dialog.querySelector('#subject');
    const count = dialog.querySelector('#count');
    const close = dialog.querySelector('#close');
    const previous = dialog.querySelector('#prev');
    const next = dialog.querySelector('#next');
    if (!subject || !count || !close || !previous || !next) return;
    const open = prepareDialog(dialog);
    let selected = 0;
    function position(element, index) {
      element.style.setProperty('--x', `${-(118 + index * 491.15) / 476 * 100}%`);
    }
    function show(index, trigger) {
      selected = (index + subjects.length) % subjects.length;
      position(dialog, selected);
      subject.textContent = subjects[selected];
      count.textContent = `${selected + 1} / ${subjects.length}`;
      dialog.querySelectorAll('.crop').forEach((crop, row) => {
        crop.setAttribute('role', 'img');
        crop.setAttribute('aria-label', `${row === 0 ? 'Looped SiT' : 'Looped ConvNeXt'} generated ${subjects[selected].toLowerCase()}`);
      });
      open(trigger);
    }
    const buttons = subjects.map((name, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sample-pair';
      button.setAttribute('aria-label', `Compare ${name}: Looped SiT above Looped ConvNeXt`);
      button.setAttribute('aria-haspopup', 'dialog');
      const heading = document.createElement('span');
      heading.className = 'sample-name';
      heading.textContent = name;
      button.append(heading);
      ['Looped SiT', 'Looped ConvNeXt'].forEach((model, row) => {
        const label = document.createElement('span');
        label.className = row === 1 ? 'sample-label convnext' : 'sample-label';
        label.textContent = model;
        const crop = document.createElement('span');
        crop.className = row === 0 ? 'crop' : 'crop crop-convnext';
        crop.setAttribute('aria-hidden', 'true');
        button.append(label, crop);
      });
      position(button, index);
      button.addEventListener('click', () => show(index, button));
      return button;
    });
    pairs.replaceChildren(...buttons);
    const hint = get('hint');
    if (hint) hint.textContent = 'Choose a named pair to enlarge; use the arrow keys to compare more.';
    close.addEventListener('click', () => dialog.close());
    previous.addEventListener('click', () => show(selected - 1));
    next.addEventListener('click', () => show(selected + 1));
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      show(selected + (event.key === 'ArrowRight' ? 1 : -1));
    });
  }

  function setupGifs() {
    document.querySelectorAll('[data-gif]').forEach(figure => {
      const image = figure.querySelector('img[data-animated-src]');
      const source = figure.querySelector('source');
      const controls = figure.querySelector('.gif-controls');
      const toggle = figure.querySelector('[data-gif-toggle]');
      if (!image || !controls || !toggle) return;
      let playing = !reducedMotion.matches;
      function update() {
        const src = playing ? image.dataset.animatedSrc : image.dataset.stillSrc;
        if (source) source.srcset = src;
        image.src = src;
        toggle.textContent = playing ? 'Stop animation' : 'Play animation';
        toggle.setAttribute('aria-pressed', String(playing));
      }
      toggle.addEventListener('click', () => { playing = !playing; update(); });
      reducedMotion.addEventListener('change', event => {
        if (event.matches) { playing = false; update(); }
      });
      controls.hidden = false;
      update();
    });
  }

  function setupVideos() {
    document.querySelectorAll('.animation').forEach(figure => {
      const video = figure.querySelector('video');
      const controls = figure.querySelector('.playback');
      if (!video || !controls) return;
      const toggle = controls.querySelector('.toggle');
      const replay = controls.querySelector('.restart');
      const slider = controls.querySelector('input[type="range"]');
      const seekButton = controls.querySelector('[data-seek-noise], .pause-target');
      if (!toggle || !replay || !slider) return;
      let pendingSeek = null;
      video.autoplay = false;
      video.removeAttribute('autoplay');
      const loopRequested = figure.dataset.loop === 'true';
      video.loop = loopRequested && !reducedMotion.matches;
      video.pause();
      video.controls = false;
      controls.hidden = false;
      slider.disabled = !Number.isFinite(video.duration);
      const hasDuration = () => Number.isFinite(video.duration) && video.duration > 0;
      function update() {
        toggle.textContent = video.paused || video.ended ? 'Play' : 'Pause';
        toggle.setAttribute('aria-label', `${video.paused || video.ended ? 'Play' : 'Pause'} animation`);
        if (hasDuration()) {
          slider.disabled = false;
          slider.value = String(video.currentTime / video.duration * Number(slider.max || 1000));
          slider.setAttribute('aria-valuetext', `${video.currentTime.toFixed(1)} of ${video.duration.toFixed(1)} seconds`);
        }
      }
      async function play() {
        try { await video.play(); }
        catch (error) {
          // Native controls remain available if a browser rejects custom playback.
          // A quick Pause can intentionally interrupt a pending play request.
          if (error.name !== 'AbortError') video.controls = true;
        }
        update();
      }
      toggle.addEventListener('click', () => {
        if (video.paused || video.ended) {
          pendingSeek = null;
          if (video.ended) video.currentTime = 0;
          play();
        } else video.pause();
      });
      replay.addEventListener('click', () => {
        pendingSeek = null;
        video.currentTime = 0;
        play();
      });
      slider.addEventListener('input', () => {
        if (!hasDuration()) return;
        video.pause();
        video.currentTime = video.duration * Number(slider.value) / Number(slider.max || 1000);
        update();
      });
      function applySeek() {
        if (!pendingSeek || !hasDuration()) return;
        const time = pendingSeek.seconds === null ? video.duration * pendingSeek.fraction : pendingSeek.seconds;
        video.currentTime = Math.min(video.duration, Math.max(0, time));
        video.pause();
        pendingSeek = null;
        update();
      }
      if (seekButton) seekButton.addEventListener('click', () => {
        const seconds = seekButton.dataset.seekTime;
        const fraction = Number(seekButton.dataset.timeFraction || 0.4);
        pendingSeek = { seconds: seconds === undefined ? null : Number(seconds), fraction };
        video.pause();
        if (hasDuration()) applySeek();
        else {
          video.preload = 'metadata';
          video.load();
        }
      });
      video.addEventListener('loadedmetadata', () => { update(); applySeek(); });
      ['play', 'pause', 'timeupdate', 'ended', 'durationchange'].forEach(event => video.addEventListener(event, update));
      video.addEventListener('error', () => { video.controls = true; });
      reducedMotion.addEventListener('change', event => {
        video.loop = loopRequested && !event.matches;
        if (event.matches) video.pause();
      });
      document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
      update();
    });
  }

  function setupCitation() {
    const button = get('copy');
    const code = document.querySelector('#citation code');
    if (!button || !code) return;
    let reset;
    button.addEventListener('click', async () => {
      window.clearTimeout(reset);
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = 'Copied!';
      } catch {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = 'Selected — copy with your keyboard';
      }
      reset = window.setTimeout(() => { button.textContent = 'Copy BibTeX'; }, 2500);
    });
  }

  setupTabs();
  setupFigureViewer();
  setupSamplePairs();
  setupGifs();
  setupVideos();
  setupCitation();
})();
