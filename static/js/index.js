const get = id => document.getElementById(id);
const subjects = ['Golden retriever', 'Corgi', 'Lion', 'Macaw', 'Bald eagle', 'Hummingbird', 'Butterfly', 'Standing stones'];
const dialog = document.querySelector('dialog');
let selected = 0;

// The original figure contains two rows of 480px samples, with labels on the left.
function position(element, index) {
  element.style.setProperty('--x', -(118 + index * 491.15) / 476 * 100 + '%');
}
function show(index) {
  selected = (index + subjects.length) % subjects.length;
  position(dialog, selected);
  get('subject').textContent = subjects[selected];
  get('count').textContent = (selected + 1) + ' / ' + subjects.length;
  if (!dialog.open) dialog.showModal();
}
const pairs = get('pairs');
pairs.replaceChildren(...subjects.map((subject, index) => {
  const button = document.createElement('button');
  button.setAttribute('aria-label', 'Compare ' + subject);
  position(button, index);
  button.innerHTML = '<span class="crop"></span><span class="crop"></span>';
  button.onclick = () => show(index);
  return button;
}));
get('hint').textContent = 'Select a pair to enlarge.';
get('close').onclick = () => dialog.close();
get('prev').onclick = () => show(selected - 1);
get('next').onclick = () => show(selected + 1);
dialog.onkeydown = event => {
  if (event.key === 'ArrowLeft') show(selected - 1);
  if (event.key === 'ArrowRight') show(selected + 1);
};
dialog.onclick = event => {
  if (event.target === dialog && !dialog.matches(':hover')) dialog.close();
};

const passes = get('passes');
for (let i = 1; i <= 6; i++) {
  const button = document.createElement('button');
  button.textContent = i;
  button.onclick = () => {
    const size = Math.min(56, 1 + 12 * i);
    get('coverage').textContent = size + ' × ' + size + ' of 56 × 56 cells';
    get('field').classList.toggle('full', size === 56);
    get('field').style.width = size / 56 * 100 + '%';
    for (const b of passes.children) b.setAttribute('aria-pressed', b === button);
  };
  passes.append(button);
}
passes.children[2].click();

const copy = get('copy');
copy.onclick = async () => {
  const code = document.querySelector('code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    copy.textContent = 'Copied!';
  } catch {
    window.getSelection().selectAllChildren(code);
    copy.textContent = 'Selected for copying';
  }
  setTimeout(() => copy.textContent = 'Copy citation', 2200);
};

// Keep controls below the predictions so they never cover the second row.
for (const figure of document.querySelectorAll('.animation')) {
  const video = figure.querySelector('video');
  const controls = figure.querySelector('.playback');
  const toggle = controls.querySelector('.toggle');
  const slider = controls.querySelector('input');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let pausedByUser = false;
  const play = () => video.play().catch(() => {
    if (video.error) video.controls = true;
  });
  video.onplay = () => toggle.textContent = 'Pause';
  video.onpause = () => toggle.textContent = 'Play';
  video.ontimeupdate = () => {
    if (video.duration) slider.value = video.currentTime / video.duration * slider.max;
  };
  toggle.onclick = () => {
    pausedByUser = !video.paused;
    if (pausedByUser) video.pause();
    else play();
  };
  controls.querySelector('.restart').onclick = () => {
    pausedByUser = false;
    video.currentTime = 0;
    play();
  };
  slider.oninput = () => {
    pausedByUser = true;
    video.pause();
    video.currentTime = video.duration * slider.value / slider.max;
  };
  video.onloadedmetadata = () => {
    video.controls = false;
    controls.hidden = false;
  };
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        video.pause();
        return;
      }
      video.preload = 'auto';
      if (!pausedByUser && !reduced.matches) play();
    }, {threshold: 0.25}).observe(video);
  }
}
