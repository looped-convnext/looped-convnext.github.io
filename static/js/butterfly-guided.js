/* Explicit playback scope for the recorded explanation. */
(() => {
  'use strict';
  const root = document.querySelector('[data-bf-guided]');
  if (!root) return;
  const video = root.querySelector('video');
  const get = name => root.querySelector(`[data-bf-film-${name}]`);
  const controls = root.querySelector('.bf-guided-controls');
  const buttons = [...root.querySelectorAll('[data-bf-chapter]')];
  const modes = [...root.querySelectorAll('[data-bf-film-mode]')];
  const toggle = get('toggle'), reset = get('reset'), pace = get('speed');
  const repeat = get('repeat'), status = get('status');
  const caption = root.querySelector('[data-bf-guided-caption]');
  if (!video || !buttons.length || !controls || !toggle || !reset || !pace || !repeat || !status || !caption) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const chapters = buttons.map(button => ({
    start: Number(button.dataset.start), end: Number(button.dataset.end),
    still: Number(button.dataset.still), caption: button.dataset.caption
  }));
  if (chapters.some(c => ![c.start,c.end,c.still].every(Number.isFinite) || c.end <= c.start)) return;
  let selected = 0, mode = 'step', phase = 'ready', pending = null, loading = false;
  let animationFrame = null, requestId = 0, lastStatus = '', uiKey = '';
  const speed = () => Number(pace.value) || 1;
  const currentChapter = () => {
    if (mode === 'step') return selected;
    let index = 0;
    chapters.forEach((chapter, i) => { if (video.currentTime >= chapter.start) index = i; });
    return index;
  };
  const scope = () => mode === 'step' ? chapters[selected] : {
    start: 0, end: repeat.checked && !reduced.matches && Number.isFinite(video.duration)
      ? video.duration : chapters[chapters.length-1].end,
    still: chapters[chapters.length-1].still
  };
  video.autoplay = false; video.loop = false; video.controls = false;
  video.defaultPlaybackRate = speed(); video.playbackRate = speed();
  controls.hidden = false;

  function update() {
    const playing = !video.paused, waiting = Boolean(pending && pending.play);
    const index = currentChapter();
    const stateLabel = waiting ? 'Loading' : playing ? 'Playing' : phase === 'complete' ? 'Complete' : phase === 'paused' ? 'Paused' : 'Ready';
    const key = [mode,selected,index,stateLabel,phase,repeat.checked,reduced.matches,speed()].join(':');
    if(key===uiKey)return;uiKey=key;
    modes.forEach(button => button.setAttribute('aria-pressed',String(button.dataset.bfFilmMode === mode)));
    buttons.forEach((button,i) => {
      button.setAttribute('aria-pressed',String(mode === 'step' && i === selected));
      if (mode === 'full' && i === index) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
    caption.textContent = chapters[index].caption;
    toggle.textContent = playing || waiting ? 'Pause' : phase === 'paused' ? 'Resume' : phase === 'complete' ? 'Replay' : 'Play';
    toggle.setAttribute('aria-label',`${toggle.textContent} ${mode === 'step' ? 'this step' : 'full film'}`);
    toggle.setAttribute('aria-pressed',String(playing || waiting));
    const scopeLabel = mode === 'step' ? 'ONE STEP' : 'FULL FILM';
    const behavior = mode === 'step' ? `stops after step ${selected+1}` : repeat.checked && !reduced.matches ? 'continues through film · repeats' : 'continues to the end · then stops';
    const text = `${stateLabel} · ${scopeLabel} · ${behavior}`;
    if (text !== lastStatus) {status.textContent=text; lastStatus=text;}
    root.dataset.playbackMode=mode; root.dataset.playbackState=stateLabel.toLowerCase();
    repeat.disabled=mode !== 'full' || reduced.matches;
    video.loop=mode === 'full' && repeat.checked && !reduced.matches;
  }
  function stopFrame() {if(animationFrame!==null)cancelAnimationFrame(animationFrame);animationFrame=null;}
  function checkEnd() {
    animationFrame=null;
    if(video.paused)return;
    const range=scope();
    if(!video.loop && video.currentTime>=range.end) {
      phase='complete'; video.pause(); video.currentTime=range.still; update(); return;
    }
    update(); animationFrame=requestAnimationFrame(checkEnd);
  }
  function pause() {
    requestId++; pending=null;
    phase='paused'; video.pause(); stopFrame(); update();
  }
  async function play(id) {
    try {await video.play();}
    catch(error) {if(id===requestId && error.name!=='AbortError'){phase='paused';video.controls=true;}}
    if(id===requestId)update();
  }
  function applyPending() {
    if(!pending || !Number.isFinite(video.duration) || video.duration<=0)return;
    const request=pending; pending=null;
    video.defaultPlaybackRate=speed();video.playbackRate=speed();
    video.currentTime=Math.max(0,Math.min(video.duration,request.time));
    phase=request.rest;
    if(request.play)play(request.id);
    update();
  }
  function seek(time,shouldPlay=false,rest='ready') {
    const id=++requestId;
    pending={time,play:shouldPlay,rest,id};phase=rest;
    video.pause();stopFrame();
    if(Number.isFinite(video.duration)&&video.duration>0)applyPending();
    else if(!loading){loading=true;video.preload='metadata';video.load();}
    update();
  }
  buttons.forEach((button,i)=>button.addEventListener('click',()=>{
    selected=i;mode='step';seek(chapters[i].still);
  }));
  modes.forEach(button=>button.addEventListener('click',()=>{
    if(mode===button.dataset.bfFilmMode)return;
    pause();
    mode=button.dataset.bfFilmMode;
    if(mode==='step') {
      const index=chapters.findIndex(chapter=>video.currentTime<chapter.end);
      selected=index<0?chapters.length-1:index;
    }
    const range=scope();
    phase=video.currentTime>=range.start && video.currentTime<range.end && video.currentTime>0?'paused':'ready';
    update();
  }));
  toggle.addEventListener('click',()=>{
    if(!video.paused || pending?.play){pause();return;}
    const range=scope();
    const resume=phase==='paused'&&video.currentTime>=range.start&&video.currentTime<range.end;
    seek(resume?video.currentTime:range.start,true,'paused');
  });
  reset.addEventListener('click',()=>seek(scope().start));
  pace.addEventListener('change',()=>{video.defaultPlaybackRate=speed();video.playbackRate=speed();update();});
  repeat.addEventListener('change',()=>{
    const range=scope();
    if(video.paused && phase==='paused' && (video.currentTime<range.start || video.currentTime>=range.end))phase='ready';
    update();
  });
  video.addEventListener('loadedmetadata',()=>{loading=false;applyPending();});
  video.addEventListener('play',()=>{phase='playing';stopFrame();animationFrame=requestAnimationFrame(checkEnd);update();});
  video.addEventListener('pause',()=>{stopFrame();if(phase==='playing')phase='paused';update();});
  video.addEventListener('ended',()=>{phase='complete';stopFrame();update();});
  video.addEventListener('error',()=>{loading=false;pending=null;phase='paused';video.controls=true;update();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && (!video.paused || pending))pause();});
  reduced.addEventListener('change',()=>{
    pause();repeat.checked=false;
    const range=scope();
    if(video.currentTime<range.start || video.currentTime>=range.end)phase='ready';
    update();
  });
  update();
})();
