(() => {
  'use strict';
  const root = document.getElementById('bf-interactive');
  if (!root || !window.ButterflyFieldView || !window.ButterflyRelayView) return;
  const get = name => root.querySelector(`[data-bf="${name}"]`);
  const canvas = get('canvas');
  const colors = window.ButterflyFieldView.BLOCK_COLORS;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const compact = window.matchMedia('(max-width: 720px)');
  const blockDuration = (step,scope) => scope==='sequence'
    ? (step===2?3600:step===1?2000:1800)
    : (step===2?4800:step===1?2600:2200);
  let state = {blocks:2,passes:3,step:0,row:28,col:28,view:'depth',imageSize:224,gridSize:56};
  let raf = null, motion = null, playing = false, announcement = null, programKey = '';
  let speed = 1, phaseKey = '', pane = 'depth', mode = 'single', notice = 'ready';
  let targetAnchor={u:(state.col+.5)/state.gridSize,v:(state.row+.5)/state.gridSize};
  const relay = new window.ButterflyRelayView(get('relay'));
  const view = new window.ButterflyFieldView(canvas,canvas.dataset.image,(row,col) => {
    stop(); state = {...state,row,col};
    targetAnchor={u:(col+.5)/state.gridSize,v:(row+.5)/state.gridSize};notice='target';render();
  });
  const letter = index => String.fromCharCode(65+index);
  const total = () => state.blocks*state.passes;
  const noun = (n,singular,plural=singular+'s') => `${n} ${n===1?singular:plural}`;
  const gathering = () => Boolean(motion&&!motion.hold);
  const completed = () => gathering() ? Math.max(0,state.step-1) : state.step;
  function progress(input) {
    const n=(Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min)||1);
    input.style.setProperty('--fill',`${Math.max(0,Math.min(1,n))*100}%`);
  }
  function cancelFrame() { if(raf!==null)cancelAnimationFrame(raf);raf=null; }
  function pauseMotion() { cancelFrame();playing=false;if(motion)motion.last=null; }
  function stop() {
    const done=completed();cancelFrame();playing=false;motion=null;
    state={...state,step:done};
  }
  const scopeName = scope => scope==='sequence'?'FULL SEQUENCE':'ONE BLOCK';
  function playbackText() {
    if(motion) {
      if(!playing)return mode==='single'
        ? `Paused · ONE BLOCK · ${motion.hold?`next ${letter(state.step%state.blocks)}`:`stops after ${letter((state.step-1)%state.blocks)}`}`
        : `Paused · FULL SEQUENCE · ${motion.hold?'completed':'execution'} ${state.step}/${total()}`;
      if(motion.scope==='single')return `Playing ONE BLOCK · stops after ${letter((state.step-1)%state.blocks)}`;
      return `Playing FULL SEQUENCE · ${motion.hold?'completed':'execution'} ${state.step}/${total()}`;
    }
    if(notice==='resolution')return `Resolution changed · ready · ${scopeName(mode)}`;
    if(notice==='inspection')return state.step===total()
      ? `Paused inspection · ${state.step}/${total()} · Replay ${scopeName(mode)} from start`
      : `Paused inspection · ${state.step}/${total()} completed · ${scopeName(mode)} selected`;
    if(state.step===total())return `Complete · ${total()}/${total()} · Replay ${scopeName(mode)} from start`;
    if(notice==='mode')return `Ready · ${scopeName(mode)} · ${state.step}/${total()} completed`;
    if(notice==='block-complete')return `ONE BLOCK complete · ${state.step}/${total()} · ready for ${letter(state.step%state.blocks)}`;
    if(notice==='target')return `Target changed · ready · ${scopeName(mode)}`;
    return `Ready · ${scopeName(mode)} · ${mode==='sequence'?`${total()-state.step} executions`:`next ${letter(state.step%state.blocks)}`}`;
  }
  function sequence() {
    const key=`${state.blocks}:${state.passes}`;
    if(key!==programKey) {
      const groups=[];
      for(let p=0;p<state.passes;p++) {
        const group=document.createElement('div');group.className='bf-pass';
        const label=document.createElement('span');label.className='bf-pass-label';label.textContent=`Loop ${p+1}`;group.append(label);
        const blocks=document.createElement('div');blocks.className='bf-block-strip';
        for(let b=0;b<state.blocks;b++) {
          const chip=document.createElement('button');chip.type='button';chip.className='bf-block';
          chip.dataset.step=p*state.blocks+b+1;chip.dataset.weight=letter(b);
          chip.style.setProperty('--block-color',colors[b]);chip.textContent=letter(b);
          chip.setAttribute('aria-label',`Inspect loop ${p+1}, block ${letter(b)}`);blocks.append(chip);
        }
        group.append(blocks);groups.push(group);
      }
      get('sequence').replaceChildren(...groups);
      get('sequence').style.setProperty('--loop-columns',Math.min(3,state.passes));programKey=key;
    }
    for(const chip of get('sequence').querySelectorAll('[data-step]')) {
      const step=Number(chip.dataset.step);
      chip.classList.toggle('is-done',step<=completed());chip.classList.toggle('is-current',step===state.step);
      chip.setAttribute('aria-pressed',String(step===state.step));
    }
  }
  function flowCaption() {
    const p=motion?motion.progress:1;
    const phase=!state.step?'start':!motion?'ready':motion.hold?'combined':p<.25?'context':p<.55?'neighbor':p<.72?'gather':'combine';
    const key=`${phase}:${state.blocks}:${state.passes}:${state.step}:${state.row}:${state.col}:${state.gridSize}:${Boolean(motion&&!playing)}`;
    if(key===phaseKey)return;phaseKey=key;
    const earlier=Math.max(0,state.step-1);
    const neighbor=window.ButterflyFieldView.relayNeighbor(state);
    const carried=window.ButterflyFieldView.bounds({...state,...neighbor,step:earlier});
    const after=window.ButterflyFieldView.bounds(state);
    const beforeWing=window.ButterflyFieldView.referenceStatus({...state,step:earlier}).reached;
    const neighborWing=window.ButterflyFieldView.referenceStatus({...state,...neighbor,step:earlier}).reached;
    const afterWing=window.ButterflyFieldView.referenceStatus(state).reached;
    const local=window.ButterflyFieldView.bounds({...state,step:1});
    const captions={
      start:['Follow the wing point','Choose One block, then Play. Watch when the wing point comes within reach.'],
      context:['1 · Find neighbor N',state.step===1?'N starts at one position.':neighborWing&&!beforeWing?'N’s earlier patch already reaches the coral wing point.':`Match N with its earlier ${carried.width} × ${carried.height} patch.`],
      neighbor:['2 · Follow N','N brings the context outlined in cyan.'],
      gather:['3 · Gather all neighbors',`Now gather all ${local.count}${local.count<49?' valid':''} neighbors.`],
      combine:['4 · Combine their reach',state.step===1?`Gold marks the ${after.width} × ${after.height} starting-grid neighborhood.`:'Gold combines every neighbor’s earlier patch. The kernel stays 7 × 7.'],
      combined:['Update complete',afterWing&&!beforeWing?'The coral wing point can now influence the selected feature.':'This feature now carries the combined context into the next update.'],
      ready:['Selected update',state.step===1?'The first block combines individual starting positions.':`N’s ${carried.width} × ${carried.height} patch belongs to the ${after.width} × ${after.height} union.`]
    };
    const [label,note]=captions[phase];
    get('phase').textContent=motion&&!playing?`Paused · ${label}`:label;
    get('phase').dataset.phase=phase;get('flow-note').textContent=note;
  }
  function draw() {
    if(gathering()) {
      view.setTransition(state,{progress:motion.progress});
      relay.setTransition(state,{progress:motion.progress});
    } else {view.setState(state);relay.setState(state);}
    flowCaption();
  }
  function render() {
    const reach=window.ButterflyFieldView.bounds({...state,step:completed()});
    const wing=window.ButterflyFieldView.referenceStatus({...state,step:completed()});
    const loop=state.step?Math.ceil(state.step/state.blocks):0;
    const active=state.step?letter((state.step-1)%state.blocks):'';
    get('blocks').value=state.blocks;get('passes').value=state.passes;
    get('step').max=total();get('step').value=state.step;
    for(const name of ['blocks','passes','step'])progress(get(name));
    get('block-label').textContent=state.blocks;get('pass-label').textContent=state.passes;
    const imageSize=get('image-size'),gridLabel=get('grid-label');
    if(imageSize)imageSize.value=String(state.imageSize);
    if(gridLabel)gridLabel.textContent=`${state.imageSize}px image → ${state.gridSize} × ${state.gridSize} features`;
    get('blocks').setAttribute('aria-valuetext',noun(state.blocks,'distinct block'));
    get('passes').setAttribute('aria-valuetext',noun(state.passes,'loop'));
    get('step').setAttribute('aria-valuetext',state.step?`Execution ${state.step} of ${total()}, loop ${loop}, block ${active}${gathering()?', in progress':''}`:'Starting features; no blocks applied');
    get('weights').textContent=state.blocks;get('done').textContent=completed();get('total').textContent=total();
    get('extent').textContent=`${reach.width} × ${reach.height}`;
    const wingNote=get('wing-note');
    if(wingNote) {
      wingNote.textContent=`Wing point: ${wing.reached?'within':'outside'} reach.`;
      wingNote.dataset.reached=String(wing.reached);
    }
    get('step-label').textContent=state.step?`Loop ${loop} · block ${active}${gathering()?' · gathering':''}`:'Starting features';
    get('step-count').textContent=`${state.step} / ${total()}`;
    get('program-label').textContent=Array.from({length:state.blocks},(_,i)=>letter(i)).join(' → ')+`, repeated ${noun(state.passes,'time')}`;
    const playLabel=playing?'Pause':motion?'Resume':state.step===total()?'Replay':'Play';
    get('play').textContent=playLabel;
    get('play').dataset.playing=String(playing);
    get('play').setAttribute('aria-pressed',String(playing));
    get('play').setAttribute('aria-label',`${playLabel} ${mode==='sequence'?'the full sequence':'one block'}`);
    get('play').disabled=reduced.matches&&mode==='sequence';
    for(const b of root.querySelectorAll('[data-bf-mode]'))b.setAttribute('aria-pressed',String(b.dataset.bfMode===mode));
    const status=get('playback-status');
    if(status) {status.textContent=playbackText();status.dataset.state=playing?'playing':motion?'paused':notice;}
    const canvasPane=get('canvas-pane'),relayPane=get('relay-pane');
    if(canvasPane) {
      canvasPane.hidden=pane==='relay';
      canvasPane.setAttribute('aria-labelledby',pane==='image'?'bf-tab-image':'bf-tab-depth');
    }
    if(relayPane)relayPane.hidden=pane!=='relay';
    canvas.tabIndex=pane==='relay'?-1:0;
    for(const b of root.querySelectorAll('[data-bf-view]')) {
      const selected=b.dataset.bfView===pane;
      b.setAttribute('aria-selected',String(selected));b.setAttribute('aria-pressed',String(selected));b.tabIndex=selected?0:-1;
    }
    const settingsLabel=get('settings-label');
    if(settingsLabel)settingsLabel.textContent=`${noun(state.blocks,'block')} · ${noun(state.passes,'loop')}`;
    for(const b of root.querySelectorAll('[data-bf-preset]'))b.setAttribute('aria-pressed',String(b.dataset.bfPreset===`${state.blocks},${state.passes}`));
    sequence();
    get('note').textContent=state.step===0
      ? 'Start with one feature. The next 7 × 7 operation gathers information from its neighbors.'
      : reach.full
        ? 'The whole starting grid is within convolutional reach. Further executions keep updating the features, even though the highlighted region cannot grow.'
        : state.step===1
          ? 'The first block uses a fixed 7 × 7 window. Each output feature carries information from its valid neighbors.'
          : `The window stays 7 × 7, but each neighbor already carries earlier context.${loop>1?' Reused weights act on updated features.':''}`;
    canvas.setAttribute('aria-label',`${state.view==='depth'?'3D computational depth':'Butterfly spatial'} view. ${state.imageSize} pixel image, ${state.gridSize} by ${state.gridSize} feature grid. ${noun(state.blocks,'distinct block')}, ${noun(state.passes,'loop')}, ${completed()} of ${total()} completed executions.${gathering()?` Applying block ${active}.`:''} Convolutional reach ${reach.width} by ${reach.height}; selected row ${state.row+1}, column ${state.col+1}. The fixed coral wing point is ${wing.reached?'within':'outside'} that reach.`);
    clearTimeout(announcement);
    announcement=setTimeout(()=>{get('announcement').textContent=`${noun(state.blocks,'weight set')}, ${completed()} of ${total()} completed blocks. Convolutional reach ${reach.width} by ${reach.height}. Wing point ${wing.reached?'within':'outside'} reach.${gathering()?' Update in progress.':''}`;},220);
    draw();
  }
  function startBlock(step,scope=mode) {
    cancelFrame();state={...state,step};
    motion={progress:0,last:null,scope,duration:blockDuration(step,scope)};playing=true;notice='active';render();raf=requestAnimationFrame(tick);
  }
  function tick(time) {
    raf=null;if(!playing||!motion)return;
    if(motion.last!==null)motion.progress=Math.min(1,motion.progress+Math.max(0,time-motion.last)*speed/motion.duration);
    motion.last=time;
    if(motion.progress<1) {draw();raf=requestAnimationFrame(tick);return;}
    const scope=motion.scope;motion=null;playing=false;notice='block-complete';
    if(scope==='sequence'&&state.step<total()) {
      // Hold the exact completed state briefly before the next gather.
      motion={progress:1,last:null,scope,hold:true,elapsed:0};playing=true;
      raf=requestAnimationFrame(hold);
    }
    render();
  }
  function hold(time) {
    raf=null;if(!playing||!motion)return;
    if(motion.last!==null)motion.elapsed+=Math.max(0,time-motion.last)*speed;
    motion.last=time;
    if(motion.elapsed>=(state.step<=2?300:200)){startBlock(state.step+1,motion.scope);return;}
    raf=requestAnimationFrame(hold);
  }
  function configure(blocks,passes,message) {
    stop();state={...state,blocks,passes,step:blocks*passes};notice='inspection';get('insight').textContent=message;render();
  }
  function stepOnce(step,scope=mode) {
    stop();
    if(reduced.matches){state={...state,step};notice='block-complete';render();return;}
    startBlock(step,scope);
  }
  get('blocks').addEventListener('input',()=>configure(Number(get('blocks').value),state.passes,'More distinct blocks add learned weights and computation to every loop.'));
  get('passes').addEventListener('input',()=>configure(state.blocks,Number(get('passes').value),'More loops run the same learned blocks again, using the previous loop’s updated features.'));
  get('step').addEventListener('input',()=>{const step=Number(get('step').value);stop();state={...state,step};notice='inspection';render();});
  get('play').addEventListener('click',()=>{
    if(playing){pauseMotion();render();return;}
    if(motion){
      if(reduced.matches){const step=motion.hold?state.step+1:state.step;stop();state={...state,step};notice='block-complete';render();return;}
      if(motion.hold&&mode==='single'){startBlock(state.step+1,mode);return;}
      cancelFrame();motion.scope=mode;
      playing=true;motion.last=null;render();raf=requestAnimationFrame(motion.hold?hold:tick);return;
    }
    if(reduced.matches&&mode==='sequence')return;
    if(state.step===total())state={...state,step:0};
    stepOnce(state.step+1,mode);
  });
  for(const b of root.querySelectorAll('[data-bf-mode]'))b.addEventListener('click',()=>{
    const next=b.dataset.bfMode;if(next===mode)return;
    pauseMotion();mode=next;notice='mode';render();
  });
  get('reset')?.addEventListener('click',()=>{stop();state={...state,step:0};notice='ready';render();});
  get('speed').value=String(speed);
  get('speed').addEventListener('change',()=>{speed=Number(get('speed').value)||1;});
  get('center').addEventListener('click',()=>{
    stop();const center=Math.floor(state.gridSize/2);state={...state,row:center,col:center};
    targetAnchor={u:(center+.5)/state.gridSize,v:(center+.5)/state.gridSize};notice='target';render();
  });
  get('sequence').addEventListener('click',event=>{const chip=event.target.closest('[data-step]');if(!chip)return;stop();state={...state,step:Number(chip.dataset.step)};notice='inspection';render();});
  get('image-size')?.addEventListener('change',()=>{
    const imageSize=Number(get('image-size').value);if(![112,224,448].includes(imageSize))return;
    stop();const gridSize=imageSize/4;
    state={...state,imageSize,gridSize,step:0,row:Math.min(gridSize-1,Math.floor(targetAnchor.v*gridSize)),col:Math.min(gridSize-1,Math.floor(targetAnchor.u*gridSize))};
    notice='resolution';render();view.resize();relay.resize();
  });
  for(const b of root.querySelectorAll('[data-bf-preset]'))b.addEventListener('click',()=>{
    const [blocks,passes]=b.dataset.bfPreset.split(',').map(Number);
    configure(blocks,passes,'Six executions in every example. The possible reach matches, while the number of learned weight sets changes.');
  });
  const tabs=[...root.querySelectorAll('[data-bf-view]')];
  function selectPane(next,focus=false) {
    pauseMotion();pane=next;
    if(next==='depth'||next==='image')state={...state,view:next};
    render();view.resize();relay.resize();draw();
    if(focus)tabs.find(tab=>tab.dataset.bfView===next)?.focus();
  }
  tabs.forEach((b,index)=>{
    b.addEventListener('click',()=>selectPane(b.dataset.bfView));
    b.addEventListener('keydown',event=>{
      let next=index;
      if(event.key==='ArrowRight')next=(index+1)%tabs.length;
      else if(event.key==='ArrowLeft')next=(index-1+tabs.length)%tabs.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=tabs.length-1;
      else return;
      event.preventDefault();selectPane(tabs[next].dataset.bfView,true);
    });
  });
  const settings=get('settings');
  function arrangeSettings() {
    if(settings)settings.open=!compact.matches;
    view.resize();relay.resize();
  }
  if(settings)settings.addEventListener('toggle',()=>{view.resize();relay.resize();});
  compact.addEventListener('change',arrangeSettings);
  arrangeSettings();
  const disclosure=root.closest('details');
  if(disclosure)disclosure.addEventListener('toggle',()=>{
    if(!disclosure.open)pauseMotion();
    else {view.resize();relay.resize();}
    // Revealing the explorer never resumes its clock. A paused update retains
    // its exact progress, completed-step count, and selected target.
    render();
  });
  reduced.addEventListener('change',()=>{pauseMotion();render();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){pauseMotion();render();}});
  render();
})();
