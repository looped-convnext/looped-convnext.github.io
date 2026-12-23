/* A magnified, schematic information relay for one stride-one 7 × 7 block.
 * The host owns time: setTransition(state, {progress}) animates step-1 → step.
 * No activations are inferred, and no timers, requests, or image assets are used.
 */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const GRID = 56;
  const GRID_SIZES = [28, 56, 112];
  const MAX_GRID = 112;
  const DEFAULT = { blocks: 2, passes: 3, step: 6, row: 28, col: 28, gridSize: GRID, imageSize: 224 };
  const C = { text: '#edf3fa', muted: '#94a5ba', line: '#27374a', cyan: '#71d4e2', gold: '#f4d184', coral: '#f2a38b' };
  const BLOCK_COLORS = ['#71d4e2','#a594f9','#f2a38b','#bad679','#f4d184','#e19bc5'];
  let instance = 0;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const ease = n => { const t = clamp(n, 0, 1); return t*t*(3-2*t); };
  const number = (n, fallback, lo, hi) => clamp(Number.isFinite(Number(n)) ? Math.round(Number(n)) : fallback, lo, hi);
  const fmt = n => Math.round(n*100)/100;
  const extent = b => `${b.right-b.left} × ${b.bottom-b.top}`;

  function normalize(value, previous) {
    const s = value || {};
    const old = previous || DEFAULT;
    const requestedGrid = Number(s.gridSize);
    const gridSize = GRID_SIZES.includes(requestedGrid) ? requestedGrid : old.gridSize;
    const imageSize = number(s.imageSize === undefined
      ? (gridSize !== old.gridSize ? gridSize*4 : old.imageSize) : s.imageSize, gridSize*4, 1, 4096);
    const remap = coordinate => Math.floor((coordinate+.5)*gridSize/old.gridSize);
    const blocks = number(s.blocks === undefined ? old.blocks : s.blocks, old.blocks, 1, 6);
    const passes = number(s.passes === undefined ? old.passes : s.passes, old.passes, 1, 6);
    const changed = s.blocks !== undefined || s.passes !== undefined;
    const step = s.step === undefined || s.step === null ? (changed ? blocks*passes : old.step) : s.step;
    return {
      blocks, passes, gridSize, imageSize, step: number(step, blocks*passes, 0, blocks*passes),
      row: number(s.row === undefined ? remap(old.row) : s.row, remap(old.row), 0, gridSize-1),
      col: number(s.col === undefined ? remap(old.col) : s.col, remap(old.col), 0, gridSize-1)
    };
  }

  function bounds(row, col, radius, gridSize) {
    return { left: Math.max(0, col-radius), right: Math.min(gridSize, col+radius+1),
      top: Math.max(0, row-radius), bottom: Math.min(gridSize, row+radius+1) };
  }

  function wingFor(s) {
    if (global.ButterflyFieldView) return global.ButterflyFieldView.wingReference(s);
    const u=45.5/56, v=21.5/56;
    return { row: Math.floor(v*s.gridSize), col: Math.floor(u*s.gridSize), u, v };
  }

  function neighborFor(s) {
    if (global.ButterflyFieldView) return global.ButterflyFieldView.relayNeighbor(s);
    const wing=wingFor(s);
    const row = s.row+clamp(wing.row-s.row,-3,3);
    let col = s.col+clamp(wing.col-s.col,-3,3);
    if (row === s.row && col === s.col) col = s.col+(s.col+3 < s.gridSize ? 3 : -3);
    return { row, col };
  }

  const containsWing = (b, s) => { const wing=wingFor(s); return wing.row >= b.top && wing.row < b.bottom && wing.col >= b.left && wing.col < b.right; };

  function attributes(node, values) {
    for (const key of Object.keys(values)) node.setAttribute(key, String(values[key]));
    return node;
  }

  function curvePoint(points, t) {
    const u = 1-t;
    return { x: u*u*u*points[0].x + 3*u*u*t*points[1].x + 3*u*t*t*points[2].x + t*t*t*points[3].x,
      y: u*u*u*points[0].y + 3*u*u*t*points[1].y + 3*u*t*t*points[2].y + t*t*t*points[3].y };
  }

  function curvePath(p) {
    return `M${fmt(p[0].x)},${fmt(p[0].y)} C${fmt(p[1].x)},${fmt(p[1].y)} ${fmt(p[2].x)},${fmt(p[2].y)} ${fmt(p[3].x)},${fmt(p[3].y)}`;
  }

  class ButterflyRelayView {
    /** State follows ButterflyFieldView: blocks, passes, step, row, col, gridSize, imageSize.
     * At transition progress 0, step-1 is complete; at 1, step is complete.
     * setState presents a settled diagram and is suitable for reduced motion.
     */
    constructor(container) {
      if (!container || !container.ownerDocument || typeof container.appendChild !== 'function') {
        throw new TypeError('ButterflyRelayView requires a container element.');
      }
      this.container = container;
      this.document = container.ownerDocument;
      this.state = { ...DEFAULT };
      this._settled = true;
      this._progress = 1;
      this._destroyed = false;
      this._geometryKey = '';
      this._id = `bf-relay-${++instance}`;
      this._build();
      this._resize = () => {
        if (this._destroyed) return;
        const width = container.clientWidth || 760;
        const mode = width < 500 ? 'small' : width <= 700 ? 'medium' : 'wide';
        if (this._mode === mode) return;
        this._mode = mode;
        this._geometryKey = '';
        this._render();
      };
      if (typeof global.ResizeObserver === 'function') {
        this._observer = new global.ResizeObserver(this._resize);
        this._observer.observe(container);
      } else {
        global.addEventListener('resize', this._resize);
      }
      this._resize();
    }

    _node(tag, values, parent, text) {
      const node = this.document.createElementNS(NS, tag);
      attributes(node, values || {});
      if (text !== undefined) node.textContent = text;
      (parent || this.svg).appendChild(node);
      return node;
    }

    _text(parent, x, y, size, color, text) {
      return this._node('text', { x, y, 'font-size': size, fill: color, 'text-anchor': 'middle' }, parent, text);
    }

    _build() {
      this.svg = this.document.createElementNS(NS, 'svg');
      attributes(this.svg, { xmlns: NS, viewBox: '0 0 760 252', role: 'img',
        'aria-labelledby': `${this._id}-title ${this._id}-description`, focusable: 'false' });
      this.svg.style.cssText = 'display:block;width:100%;height:auto;overflow:visible;stroke:none;font-family:"Segoe UI",Arial,sans-serif;';
      this._node('title', { id: `${this._id}-title` }, this.svg, 'Local updates and wider context');
      this.description = this._node('desc', { id: `${this._id}-description` });
      const defs = this._node('defs');
      const pattern = this._node('pattern', { id: `${this._id}-padding`, width: 5, height: 5, patternUnits: 'userSpaceOnUse' }, defs);
      this._node('path', { d: 'M-1,1 L1,-1 M0,5 L5,0 M4,6 L6,4', stroke: '#526079', 'stroke-width': .6, opacity: .5 }, pattern);

      this.backgrounds = this._node('g', { 'aria-hidden': 'true' });
      this.cards = Array.from({ length: 3 }, () => this._node('rect', { width: 240, height: 229, rx: 13,
        fill: '#101a28', 'fill-opacity': .55, stroke: '#213044', 'stroke-opacity': .7 }, this.backgrounds));
      this.connections = this._node('g', { fill: 'none', 'aria-hidden': 'true' });
      this.carryPaths = [this._node('path', { stroke: C.cyan, 'stroke-width': 1.3,
        'stroke-dasharray': '3 4', opacity: .5 }, this.connections)];
      this.paths = [this._node('path', { stroke: C.cyan, 'stroke-width': 1.3 }, this.connections)];

      this.panes = Array.from({ length: 3 }, () => this._node('g', { 'aria-hidden': 'true' }));
      const [left, middle, right] = this.panes;
      this.contextTitle = this._text(left, 120, 23, 13, C.text, 'N’s earlier context');
      this.beforeLabel = this._text(left, 120, 42, 11, C.muted, '');
      this._node('rect', { x: 50, y: 60, width: 140, height: 140, rx: 2, fill: '#080f1a', stroke: C.line }, left);
      this.gridLines = Array.from({ length: 2*(MAX_GRID+1) }, () => this._node('line', { stroke: C.line, 'stroke-width': .55, opacity: .65 }, left));
      this.beforeBox = this._node('rect', { fill: 'none', stroke: C.gold, 'stroke-width': 1.1, 'stroke-dasharray': '3 3' }, left);
      this.patchBoxes = [this._node('rect', { fill: C.cyan, 'fill-opacity': .1,
        stroke: C.cyan, 'stroke-width': 2 }, left)];
      this.unionBox = this._node('rect', { fill: C.gold, 'fill-opacity': .14, stroke: C.gold, 'stroke-width': 1.8 }, left);
      this.selected = this._node('circle', { r: 2.4, fill: C.text, stroke: '#08101b', 'stroke-width': 1 }, left);
      this.patchIdentity = this._node('g', {}, left);
      this._node('circle', { r: 8, fill: '#0d2634', stroke: C.cyan, 'stroke-width': 1.2 }, this.patchIdentity);
      this._text(this.patchIdentity, 0, 3.5, 10, C.text, 'N');
      this.wingMarker = this._node('g', {}, left);
      this._node('path', { d: 'M0,-5 L5,0 L0,5 L-5,0 Z', fill: '#2d2022', stroke: C.coral, 'stroke-width': 1.5 }, this.wingMarker);
      this._node('text', { x: -8, y: -7, 'font-size': 9, fill: C.coral, 'text-anchor': 'end' }, this.wingMarker, 'wing');
      this.contextCaption = this._text(left, 120, 218, 10.5, C.muted, 'The cyan patch belongs to N');

      this.windowTitle = this._text(middle, 120, 23, 13, C.text, 'A 7 × 7 local window');
      this.neighborLabel = this._text(middle, 120, 42, 11, C.muted, '');
      this.cells = [];
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 7; col++) {
          const cell = this._node('rect', { x: 65+col*16, y: 75+row*16, width: 14, height: 14, rx: 2,
            stroke: '#2c5260', 'stroke-width': .7, fill: '#163541' }, middle);
          this.cells.push({ node: cell, row: row-3, col: col-3 });
        }
      }
      this._node('rect', { x: 63, y: 73, width: 114, height: 114, rx: 5, fill: 'none', stroke: C.cyan,
        'stroke-width': 1.2, 'stroke-opacity': .7 }, middle);
      this.neighborIdentity = this._node('g', {}, middle);
      this._node('circle', { r: 7, fill: '#0d2634', stroke: C.cyan, 'stroke-width': 1.3 }, this.neighborIdentity);
      this._text(this.neighborIdentity, 0, 3.4, 9.5, C.text, 'N');
      this.pathCaption = this._text(middle, 120, 218, 10.5, C.muted, 'Follow N, then gather every neighbor');

      this.outputTitle = this._text(right, 120, 23, 13, C.text, 'One updated feature');
      this.afterLabel = this._text(right, 120, 42, 11, C.muted, '');
      this.halo = this._node('circle', { cx: 120, cy: 130, r: 38, fill: C.gold, 'fill-opacity': .03,
        stroke: C.gold, 'stroke-opacity': .24, 'stroke-width': 1 }, right);
      this.outputRing = this._node('circle', { cx: 120, cy: 130, r: 25, fill: 'none', stroke: C.gold,
        'stroke-width': 1.3, 'stroke-opacity': .65 }, right);
      this.output = this._node('rect', { x: 111, y: 121, width: 18, height: 18, rx: 4, fill: C.cyan,
        stroke: '#d4f7fc', 'stroke-width': 1.2 }, right);
      this.reachLabel = this._text(right, 120, 188, 17, C.gold, '');
      this.outputCaption = this._text(right, 120, 207, 10.5, C.muted, 'starting-grid positions');
      this.wingStatus = this._text(right, 120, 224, 10, C.coral, '');
      this.dots = [this._node('circle', { r: 3.5, fill: C.cyan,
        stroke: '#c5f4fa', 'stroke-width': .6, 'aria-hidden': 'true' })];
      this.footer = this._text(this.svg, 380, 248, 10, C.muted, 'Schematic dependencies · not measured activations');
      this.container.appendChild(this.svg);
    }

    _layout() {
      const s = this.state;
      const small = this._mode === 'small';
      const medium = this._mode === 'medium';
      // The narrow layout keeps the two explanatory grids side by side and
      // reduces the output to one horizontal readout, never three tall cards.
      this.origins = small ? [{ x: -35, y: 0 }, { x: 145, y: 0 }, { x: 0, y: 245 }]
        : medium ? [{ x: -20, y: 0 }, { x: 200, y: 0 }, { x: 420, y: 0 }]
          : [{ x: 0, y: 0 }, { x: 260, y: 0 }, { x: 520, y: 0 }];
      attributes(this.svg, { viewBox: small ? '0 0 350 326' : medium ? '0 0 640 232' : '0 0 760 232' });
      this.svg.style.maxWidth = small ? '350px' : medium ? '680px' : '840px';
      this.svg.style.marginInline = 'auto';
      this.origins.forEach((p, i) => {
        this.panes[i].setAttribute('transform', `translate(${p.x} ${p.y})`);
        const cardX=small ? (i===1?180:0) : medium ? p.x+20 : p.x;
        attributes(this.cards[i], { x: cardX, y: p.y, width: small ? (i===2?350:170) : medium ? 200 : 240, height: small&&i===2?78:229 });
      });
      // The workspace has a persistent scope caption outside this diagram.
      this.footer.setAttribute('visibility','hidden');
      const headingSize=medium?16:small?14:13;
      const labelSize=medium?14.5:small?13:11;
      [this.contextTitle,this.windowTitle,this.outputTitle].forEach(n=>n.setAttribute('font-size',headingSize));
      [this.beforeLabel,this.neighborLabel,this.afterLabel].forEach(n=>n.setAttribute('font-size',labelSize));
      [this.contextCaption,this.pathCaption,this.outputCaption,this.wingStatus].forEach(n=>n.setAttribute('font-size',medium?14:small?12.5:10.5));
      this.outputCenter=small?{x:180,y:38}:{x:120,y:130};
      attributes(this.outputTitle,{x:small?75:120,y:small?21:23});
      attributes(this.afterLabel,{x:small?75:120,y:small?42:42,'font-size':small?11:labelSize});
      attributes(this.halo,{cx:this.outputCenter.x,cy:this.outputCenter.y});
      attributes(this.outputRing,{cx:this.outputCenter.x,cy:this.outputCenter.y});
      attributes(this.output,{x:this.outputCenter.x-9,y:this.outputCenter.y-9});
      attributes(this.reachLabel,{x:small?285:120,y:small?27:188});
      attributes(this.outputCaption,{x:small?285:120,y:small?46:207});
      attributes(this.wingStatus,{x:small?285:120,y:small?65:224});
      this.outputCaption.textContent=small?'starting positions':'starting-grid positions';

      const radius = 3*Math.max(0, s.step-1);
      this.before = bounds(s.row, s.col, radius, s.gridSize);
      this.after = bounds(s.row, s.col, 3*s.step, s.gridSize);
      // Magnify the relevant area instead of making early supports one-pixel dots.
      const span = Math.min(s.gridSize, Math.max(9, this.after.right-this.after.left+2, this.after.bottom-this.after.top+2));
      const originX = clamp((this.after.left+this.after.right-span)/2, 0, s.gridSize-span);
      const originY = clamp((this.after.top+this.after.bottom-span)/2, 0, s.gridSize-span);
      const scale = 140/span;
      const project = (col, row) => ({ x: 50+(col-originX)*scale, y: 60+(row-originY)*scale });
      const box = (node, b) => {
        const p = project(b.left, b.top);
        attributes(node, { x: fmt(p.x), y: fmt(p.y), width: fmt((b.right-b.left)*scale), height: fmt((b.bottom-b.top)*scale) });
      };
      for (let i = 0; i <= MAX_GRID; i++) {
        const v = this.gridLines[i*2], h = this.gridLines[i*2+1];
        const p = project(i, i);
        attributes(v, { x1: fmt(p.x), x2: fmt(p.x), y1: 60, y2: 200, visibility: i <= s.gridSize && i >= originX && i <= originX+span ? 'visible' : 'hidden' });
        attributes(h, { y1: fmt(p.y), y2: fmt(p.y), x1: 50, x2: 190, visibility: i <= s.gridSize && i >= originY && i <= originY+span ? 'visible' : 'hidden' });
      }
      box(this.beforeBox, this.before);
      box(this.unionBox, this.after);
      const center = project(s.col+.5, s.row+.5);
      attributes(this.selected, { cx: fmt(center.x), cy: fmt(center.y) });

      this.neighbor = neighborFor(s);
      this.carried = bounds(this.neighbor.row, this.neighbor.col, radius, s.gridSize);
      const representatives = [{ row: this.neighbor.row-s.row, col: this.neighbor.col-s.col }];
      this.representatives = representatives;
      const target = { x: this.origins[2].x+this.outputCenter.x, y: this.origins[2].y+this.outputCenter.y };
      this.curves = representatives.map(p => {
        const start = { x: this.origins[1].x+72+(p.col+3)*16, y: this.origins[1].y+82+(p.row+3)*16 };
        return small
          ? [start, { x: start.x+5, y: start.y+78 }, { x: target.x+85, y: target.y-44 }, target]
          : [start, { x: start.x+65, y: start.y }, { x: target.x-65, y: target.y }, target];
      });
      this.curves.forEach((p, i) => this.paths[i].setAttribute('d', curvePath(p)));
      [0].forEach((index, i) => {
        const p = representatives[index];
        const carried = bounds(s.row+p.row, s.col+p.col, radius, s.gridSize);
        box(this.patchBoxes[i], carried);
        const a = project(s.col+p.col+.5, s.row+p.row+.5);
        const start = { x: a.x+this.origins[0].x, y: a.y+this.origins[0].y };
        const end = this.curves[index][0];
        const points = [start, { x: start.x+65, y: start.y }, { x: end.x-65, y: end.y }, end];
        this.carryPaths[i].setAttribute('d', curvePath(points));
        this.patchIdentity.setAttribute('transform', `translate(${fmt(a.x)} ${fmt(a.y)})`);
        this.neighborIdentity.setAttribute('transform', `translate(${72+(p.col+3)*16} ${82+(p.row+3)*16})`);
      });
      const reference = wingFor(s), wingCol=reference.u*s.gridSize, wingRow=reference.v*s.gridSize;
      const wing = project(wingCol,wingRow);
      attributes(this.wingMarker, { transform: `translate(${fmt(wing.x)} ${fmt(wing.y)})`,
        visibility: wingCol >= originX && wingCol <= originX+span && wingRow >= originY && wingRow <= originY+span ? 'visible' : 'hidden' });

      this.validCount = 0;
      this.cells.forEach(cell => {
        cell.valid = s.row+cell.row >= 0 && s.row+cell.row < s.gridSize && s.col+cell.col >= 0 && s.col+cell.col < s.gridSize;
        cell.representative = representatives.some(p => p.row === cell.row && p.col === cell.col);
        if (cell.valid) this.validCount++;
        attributes(cell.node, { fill: cell.valid ? '#183a46' : `url(#${this._id}-padding)`,
          stroke: cell.valid ? (cell.representative ? C.cyan : '#315c6a') : '#3b4454',
          'stroke-width': cell.representative ? 1.15 : .65 });
      });
      this.beforeLabel.textContent = s.step === 0 ? 'No blocks applied' : s.step === 1 ? 'N starts at one position' : `N carries ${extent(this.carried)}`;
      this.neighborLabel.textContent = this.validCount === 49 ? '49 nearby features' : `${this.validCount} real · ${49-this.validCount} padding`;
      this.afterLabel.textContent = s.step ? `After block execution ${s.step}` : 'No update yet';
      this.description.textContent = s.step
        ? `Follow the same neighbor N in the cyan starting-grid patch, the local window, and the path into the output. N already carries ${extent(this.carried)} starting-grid positions after ${s.step-1} earlier block executions. One 7 by 7 block combines all ${this.validCount} valid neighboring features, forming ${extent(this.after)} positions of support for the selected output. N is one example, not the entire union. Padding contributes no image information. These are schematic dependencies, not measured activations.`
        : 'Before any blocks are applied, the selected feature corresponds to one position. Run a block to see neighboring features relay their context into the next update.';
    }

    _render() {
      if (this._destroyed) return;
      const s = this.state;
      const key = `${s.blocks}:${s.passes}:${s.step}:${s.row}:${s.col}:${s.gridSize}:${this._mode}`;
      if (key !== this._geometryKey) { this._layout(); this._geometryKey = key; }
      const active = s.step > 0;
      const p = this._settled ? 1 : this._progress;
      const carry = active ? (this._settled ? 1 : ease(p/.25)) : 0;
      const gather = active ? ease((p-.25)/.47) : 0;
      const gatherAll = active ? (this._settled ? 1 : ease((p-.55)/.17)) : 0;
      const union = active ? (this._settled ? 1 : ease((p-.72)/.28)) : 0;
      this.patchBoxes[0].setAttribute('opacity', active ? carry*(1-.3*union) : 0);
      this.patchIdentity.setAttribute('opacity', carry);
      this.neighborIdentity.setAttribute('opacity', carry);
      this.carryPaths[0].setAttribute('opacity', .65*carry*(1-.35*union));
      this.beforeBox.setAttribute('opacity', active ? .48*(1-.45*union) : 1);
      this.unionBox.setAttribute('opacity', active ? union : 0);
      this.paths[0].setAttribute('opacity', active ? .45*carry*(1-.35*union) : 0);
      this.cells.forEach(cell => {
        cell.node.setAttribute('opacity', active ? (cell.valid ? (cell.representative ? 1 : .3+.7*gatherAll) : .35) : (cell.row === 0 && cell.col === 0 ? 1 : .2));
        if (cell.valid) cell.node.setAttribute('fill', gatherAll > .1 ? '#245262' : '#183a46');
      });
      this.dots.forEach((dot, i) => {
        const t = ease((p-.25)/.30);
        const point = curvePoint(this.curves[i], t);
        attributes(dot, { cx: fmt(point.x), cy: fmt(point.y), opacity: active && !this._settled && p >= .25 && p <= .55 ? Math.sin(Math.PI*t) : 0 });
      });
      attributes(this.output, { opacity: active ? .28+.72*gather : .18,
        fill: (global.ButterflyFieldView ? global.ButterflyFieldView.BLOCK_COLORS : BLOCK_COLORS)[(Math.max(1,s.step)-1)%s.blocks] });
      attributes(this.outputRing, { opacity: union, r: this._mode==='small'?14+3*union:23+3*union });
      attributes(this.halo, { opacity: union, r: this._mode==='small'?22+4*union:34+7*union });
      const forming = active && !this._settled && p < 1;
      this.reachLabel.textContent = !active ? '1 × 1' : forming ? `${extent(this.before)} → ${extent(this.after)}` : extent(this.after);
      this.reachLabel.setAttribute('font-size', this._mode==='medium'?(forming?17:20):forming?14:17);
      this.reachLabel.setAttribute('opacity', 1);
      const block = String.fromCharCode(65+(Math.max(1,s.step)-1)%s.blocks);
      this.afterLabel.textContent = !active ? 'No update yet' : `${forming ? 'Applying' : 'After'} ${block} · step ${s.step}`;
      this.contextCaption.textContent = !active ? 'One starting position' : union > .55 ? 'Gold: all neighbors’ reach' : 'Cyan is N’s earlier patch';
      this.pathCaption.textContent = !active ? 'Play one block to begin' : gatherAll > .8 ? `All ${this.validCount} valid neighbors` : 'Follow the same N';
      this.outputTitle.textContent = !active ? 'Starting feature' : this._mode==='small'?'Updated feature':'One updated feature';
      const wingWithin=containsWing(forming ? this.before : this.after, s);
      this.wingStatus.textContent=this._mode==='small'?`wing: ${wingWithin?'within':'outside'} reach`:`Wing point: ${wingWithin?'within':'outside'} reach`;
    }

    setState(state) {
      if (this._destroyed) return this;
      this.state = normalize(state, this.state);
      this._settled = true;
      this._progress = 1;
      this._render();
      return this;
    }

    setTransition(state, options) {
      if (this._destroyed) return this;
      this.state = normalize(state, this.state);
      const input = Number(options && options.progress);
      this._progress = Number.isFinite(input) ? clamp(input, 0, 1) : 0;
      this._settled = false;
      this._render();
      return this;
    }

    getState() { return { ...this.state }; }

    /** Recheck the layout after a previously hidden container is revealed. */
    resize() {
      if (!this._destroyed) this._resize();
      return this;
    }

    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      if (this._observer) this._observer.disconnect();
      else global.removeEventListener('resize', this._resize);
      this.svg.remove();
    }
  }

  global.ButterflyRelayView = ButterflyRelayView;
})(window);
