/* Native, framework-free rendering of a schematic convolutional receptive field.
 * A configurable feature grid is shown over a butterfly spatial reference. The tilted
 * plane is presentation geometry, not physical scene depth or an activation map.
 */
(function (global) {
  'use strict';

  const GRID = 56;
  const GRID_SIZES = Object.freeze([28, 56, 112]);
  const WING_REFERENCE = Object.freeze({ row: 21, col: 45 });
  const WING_UV = Object.freeze({ u: 45.5/56, v: 21.5/56 });
  const DEFAULT = { blocks: 2, passes: 3, step: 6, row: 28, col: 28, gridSize: GRID, imageSize: 224, view: 'depth' };
  const BLOCK_COLORS = ['#71d4e2','#a594f9','#f2a38b','#bad679','#f4d184','#e19bc5'];
  const COLORS = {
    background: '#05090f', cyan: '#75b9ed', gold: '#f2cb66', white: '#f5f3ec', coral: '#f2a38b'
  };
  const EYE = [-2.7, 1.9, 12];
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const smooth = value => { const q=clamp(value,0,1); return q*q*(3-2*q); };
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = a => { const n = Math.hypot(...a); return a.map(x => x/n); };
  const FORWARD = unit(EYE.map(x => -x));
  const RIGHT = unit(cross(FORWARD, [0, 1, 0]));
  const UP = unit(cross(RIGHT, FORWARD));

  function integer(value, fallback, lo, hi) {
    const n = Number(value);
    return clamp(Number.isFinite(n) ? Math.round(n) : fallback, lo, hi);
  }

  function normalize(state, previous = DEFAULT) {
    const value = state || {};
    const requestedGrid = Number(value.gridSize);
    const gridSize = GRID_SIZES.includes(requestedGrid) ? requestedGrid : previous.gridSize;
    const changedGrid = gridSize !== previous.gridSize;
    const imageSize = integer(value.imageSize === undefined
      ? (changedGrid ? gridSize*4 : previous.imageSize) : value.imageSize, gridSize*4, 1, 4096);
    const remap = coordinate => Math.floor((coordinate+.5)*gridSize/previous.gridSize);
    const blocks = integer(value.blocks === undefined ? previous.blocks : value.blocks, previous.blocks, 1, 6);
    const passes = integer(value.passes === undefined ? previous.passes : value.passes, previous.passes, 1, 6);
    const total = blocks*passes;
    const changedSchedule = value.blocks !== undefined || value.passes !== undefined;
    const step = value.step === undefined || value.step === null
      ? (changedSchedule ? total : previous.step) : value.step;
    return {
      blocks, passes, gridSize, imageSize, step: integer(step,total,0,total),
      row: integer(value.row === undefined ? remap(previous.row) : value.row, remap(previous.row), 0, gridSize-1),
      col: integer(value.col === undefined ? remap(previous.col) : value.col, remap(previous.col), 0, gridSize-1),
      view: value.view === 'image' || value.view === 'depth' ? value.view : previous.view
    };
  }

  function path(ctx, points, reverse = false) {
    const p = reverse ? points.slice().reverse() : points;
    ctx.moveTo(p[0].x, p[0].y);
    for (let i=1; i<p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.closePath();
  }

  class ButterflyFieldView {
    /**
     * @param {HTMLCanvasElement} canvas A responsive, focusable canvas.
     * @param {string} imageUrl Same-origin butterfly reference image URL.
     * @param {function(number, number):void} onSelect Called for user selections.
     * Programmatic setState calls never invoke onSelect. Keyboard Home chooses
     * the middle cell; arrow keys move one cell. Other keys retain their native behavior.
     */
    constructor(canvas, imageUrl, onSelect) {
      if (!canvas || typeof canvas.getContext !== 'function') {
        throw new TypeError('ButterflyFieldView requires a canvas element.');
      }
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      if (!this.ctx) throw new Error('A Canvas 2D context is unavailable.');
      this.onSelect = typeof onSelect === 'function' ? onSelect : function () {};
      this._state = { ...DEFAULT };
      this._transition = null;
      this._destroyed = false;
      this._loaded = false;
      this._pointer = null;
      this._raf = null;
      this._cache = canvas.ownerDocument.createElement('canvas');
      this._cacheCtx = this._cache.getContext('2d');
      this._sample = canvas.ownerDocument.createElement('canvas');
      this._sampleCtx = this._sample.getContext('2d');
      this._sampleSize = 0;
      this._oldTouchAction = canvas.style.touchAction;
      canvas.style.touchAction = 'none';
      if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
      if (!canvas.hasAttribute('role')) canvas.setAttribute('role', 'img');
      if (!canvas.hasAttribute('aria-label')) {
        canvas.setAttribute('aria-label', 'Interactive butterfly feature grid');
      }
      this._handlers = {
        pointerdown: event => this._pointerDown(event),
        pointermove: event => this._pointerMove(event),
        pointerup: event => this._pointerEnd(event),
        pointercancel: event => this._pointerEnd(event),
        lostpointercapture: event => this._pointerEnd(event),
        keydown: event => this._keyDown(event)
      };
      Object.entries(this._handlers).forEach(([type, handler]) => canvas.addEventListener(type, handler));
      this._resizeHandler = () => this._scheduleResize();
      if (typeof global.ResizeObserver === 'function') {
        this._observer = new global.ResizeObserver(this._resizeHandler);
        this._observer.observe(canvas);
      } else {
        global.addEventListener('resize', this._resizeHandler);
      }
      // Resolves true on image load, false on load failure. It never creates an
      // unhandled rejection if the page chooses not to await this optional API.
      this.ready = new Promise(resolve => { this._resolveReady = resolve; });
      this._image = new global.Image();
      this._image.decoding = 'async';
      this._image.onload = () => {
        if (this._destroyed) return;
        this._loaded = true;
        this._buildCache();
        this.render();
        this._resolveReady(true);
      };
      this._image.onerror = () => {
        if (this._destroyed) return;
        this._resolveReady(false);
        canvas.dispatchEvent(new global.CustomEvent('butterflyfielderror', { detail: { imageUrl } }));
      };
      this.resize();
      this._image.src = imageUrl;
    }

    /**
     * Pure support calculation. Bounds are HALF-OPEN grid boundaries:
     * [left,right) × [top,bottom), with cell indices 0..gridSize-1 (default56).
     * Each executed stride-one 7×7 block adds radius 3. With step omitted, all
     * blocks*passes executions are included. Blocks defaults to 2 for old calls.
     * At step zero only the selected cell is included.
     */
    static bounds(state) {
      const s = normalize(state);
      const radius = 3*s.step;
      const left = Math.max(0, s.col-radius);
      const top = Math.max(0, s.row-radius);
      const right = Math.min(s.gridSize, s.col+radius+1);
      const bottom = Math.min(s.gridSize, s.row+radius+1);
      const width = right-left;
      const height = bottom-top;
      return { left, top, right, bottom, width, height, count: width*height, full: width === s.gridSize && height === s.gridSize };
    }

    /** Same physical wing point at every resolution; row/col identify its cell.
     * u/v are unit-image coordinates and deliberately do not snap to cell centers.
     */
    static wingReference(state) {
      const s = normalize(state);
      return { row: Math.floor(WING_UV.v*s.gridSize), col: Math.floor(WING_UV.u*s.gridSize), ...WING_UV };
    }

    /** A fixed spatial reference, evaluated against an integer completed step. */
    static referenceStatus(state) {
      const s = normalize(state), b = ButterflyFieldView.bounds(s), wing = ButterflyFieldView.wingReference(s);
      const firstStep = Math.ceil(Math.max(Math.abs(s.row-wing.row), Math.abs(s.col-wing.col))/3);
      return { ...wing, firstStep,
        reached: wing.col >= b.left && wing.col < b.right && wing.row >= b.top && wing.row < b.bottom };
    }

    /** Neighbor N is one valid incoming feature, chosen toward the wing point.
     * Its identity is shared with the magnified relay, not a learned block name.
     */
    static relayNeighbor(state) {
      const s = normalize(state), wing = ButterflyFieldView.wingReference(s);
      let row = s.row+clamp(wing.row-s.row,-3,3);
      let col = s.col+clamp(wing.col-s.col,-3,3);
      if (row === s.row && col === s.col) col = s.col+ (s.col+3 < s.gridSize ? 3 : -3);
      return { row, col };
    }

    getState() { return { ...this._state }; }

    /** Update immediately; no tween or timer, and no onSelect callback. */
    setState(next) {
      if (this._destroyed) return this;
      this._transition = null;
      this._assignState(next);
      this.render();
      return this;
    }

    /**
     * Draw the last single block, (target.step-1) → target.step. The controller
     * supplies progress 0..1; no internal RAF or playback clock is started.
     * State and public bounds remain the integer TARGET throughout. Progress 0
     * has exactly the preceding support; progress 1 is the final snapped view.
     * Phases: 0–.25 carried context, .25–.72 neighbor flow, .72–1 union growth.
     * setState cancels a transition. The controller owns reduced-motion policy.
     */
    setTransition(next, options = {}) {
      if (this._destroyed) return this;
      this._assignState(next);
      const number=Number(options.progress);
      const progress=Number.isFinite(number) ? clamp(number,0,1) : 1;
      this._transition=this._state.step>0 && progress<1 ? {progress} : null;
      this.render();
      return this;
    }

    _assignState(next) {
      const old = this._state;
      this._state = normalize(next, this._state);
      if (old.view !== this._state.view || old.blocks*old.passes !== this._state.blocks*this._state.passes
          || old.gridSize !== this._state.gridSize || old.imageSize !== this._state.imageSize) {
        this._configureProjection();
        this._buildCache();
      }
    }

    // Fractional geometry is private presentation state, never an execution
    // count or a claim that the local kernel itself changes size.
    _visualBounds(execution = 0) {
      const s=this._state;
      const after=ButterflyFieldView.bounds({...s,step:Math.max(0,s.step-execution)});
      if (!this._transition) return after;
      const before=ButterflyFieldView.bounds({...s,step:Math.max(0,s.step-1-execution)});
      const q=smooth((this._transition.progress-.72)/.28);
      const result={};
      for (const key of ['left','top','right','bottom']) result[key]=before[key]+(after[key]-before[key])*q;
      result.width=result.right-result.left;result.height=result.bottom-result.top;
      result.count=result.width*result.height;result.full=result.width===this._state.gridSize && result.height===this._state.gridSize;
      return result;
    }

    _outputReveal() {
      return this._transition ? smooth((this._transition.progress-.25)/.75) : 1;
    }

    setView(view) { return this.setState({view}); }

    _scheduleResize() {
      if (this._raf !== null || this._destroyed) return;
      this._raf = global.requestAnimationFrame(() => {
        this._raf = null;
        this.resize();
      });
    }

    /** Recalculate projection and its cached image after a CSS size change. */
    resize() {
      if (this._destroyed) return;
      const rect = this.canvas.getBoundingClientRect();
      const width = Math.max(1, rect.width || this.canvas.clientWidth || 640);
      const height = Math.max(1, rect.height || this.canvas.clientHeight || width);
      const dpr = clamp(global.devicePixelRatio || 1, 1, 3);
      if (width === this.width && height === this.height && dpr === this.dpr) return;
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.width = Math.round(width*dpr);
      this.canvas.height = Math.round(height*dpr);
      this._cache.width = this.canvas.width;
      this._cache.height = this.canvas.height;
      this._configureProjection();
      this._buildCache();
      this.render();
    }

    _configureProjection() {
      const { width, height } = this;
      if (!width || !height) return;
      const depth = this._state.view === 'depth';
      this._wideLayout = depth && width/height >= 2.6;
      this._eye = depth ? (this._wideLayout ? [0,1.6,24] : [-3.5,5.5,15]) : EYE;
      const target = depth ? (this._wideLayout ? [2,0,-1.5] : [.5,0,-2.5]) : [0,0,0];
      this._forward = unit(target.map((x,i) => x-this._eye[i]));
      this._right = unit(cross(this._forward,[0,1,0]));
      this._up = unit(cross(this._right,this._forward));
      this._inputCenter = depth ? (this._wideLayout ? [-5.7,0,0] : [-3.6,-.15,.2]) : [0,0,0];
      this._inputSize = depth ? 3.8 : 3;
      this._mobile = width < 560;
      this._maxPlanes = Math.min(this._state.blocks*this._state.passes+1, this._mobile ? 3 : width < 900 ? 7 : 9);
      // Fit an expanded plane so a full local 7×7 window is still visible at
      // every edge. Out-of-grid parts are padding, not additional input cells.
      // Fit the coarsest supported grid once so changing resolution keeps the camera fixed.
      const margin = 3.5/GRID_SIZES[0];
      const quad = [[-margin,-margin], [1+margin,-margin], [1+margin,1+margin], [-margin,1+margin]];
      const points = quad.map(([u,v]) => this._normalizedProjection(u,v));
      if (depth) {
        for (let slot=1; slot<this._maxPlanes; slot++) {
          const plane = this._featurePlane(slot);
          for (const [u,v] of [[0,0],[1,0],[1,1],[0,1]]) {
            points.push(this._normalizedWorld(this._worldOnPlane(u,v,plane)));
          }
        }
      }
      const minX = Math.min(...points.map(p => p.x));
      const maxX = Math.max(...points.map(p => p.x));
      const minY = Math.min(...points.map(p => p.y));
      const maxY = Math.max(...points.map(p => p.y));
      const padding = Math.min(width,height)*(depth ? .045 : .025);
      const top = depth ? (this._wideLayout ? 24 : 28) : padding;
      const bottom = depth ? (this._wideLayout ? 36 : 54) : padding;
      this._focal = Math.min((width-2*padding)/(maxX-minX), (height-top-bottom)/(maxY-minY));
      this._centerX = width/2 - this._focal*(minX+maxX)/2;
      this._centerY = (height+top-bottom)/2 - this._focal*(minY+maxY)/2;
      this._plane = this._quad(0,0,1,1);
    }

    _normalizedProjection(u,v) {
      return this._normalizedWorld(this._worldOnPlane(u,v,{center:this._inputCenter,size:this._inputSize}));
    }

    _normalizedWorld(world) {
      const relative = world.map((x,i) => x-this._eye[i]);
      const depth = dot(relative,this._forward);
      return {x:dot(relative,this._right)/depth, y:-dot(relative,this._up)/depth};
    }

    _worldOnPlane(u,v,plane) {
      return [plane.center[0]+plane.size*(u-.5), plane.center[1]+plane.size*(.5-v), plane.center[2]];
    }

    _featurePlane(slot) {
      const q = this._maxPlanes <= 2 ? .5 : (slot-1)/(this._maxPlanes-2);
      if (this._wideLayout) return {center:[-.1+10.5*q,0,-1.2-2.6*q],size:2.8};
      return {center:[.9+3.8*q,0,-2.4-5.2*q],size:3};
    }

    _projectOn(u,v,plane) {
      const p=this._normalizedWorld(this._worldOnPlane(u,v,plane));
      return {x:this._centerX+this._focal*p.x,y:this._centerY+this._focal*p.y};
    }

    _quadOn(bounds,plane) {
      return [[bounds.left,bounds.top],[bounds.right,bounds.top],[bounds.right,bounds.bottom],[bounds.left,bounds.bottom]]
        .map(([u,v]) => this._projectOn(u/this._state.gridSize,v/this._state.gridSize,plane));
    }

    /** Project unit-plane coordinates into CSS-local canvas pixels. */
    project(u,v) {
      const p = this._normalizedProjection(u,v);
      return { x: this._centerX+this._focal*p.x, y: this._centerY+this._focal*p.y };
    }

    _quad(left,top,right,bottom) {
      return [this.project(left,top), this.project(right,top), this.project(right,bottom), this.project(left,bottom)];
    }

    /** Exact ray/plane inversion; no affine approximation in hit testing. */
    _inverse(x,y) {
      const horizontal = (x-this._centerX)/this._focal;
      const vertical = (this._centerY-y)/this._focal;
      const ray = this._forward.map((n,i) => n+this._right[i]*horizontal+this._up[i]*vertical);
      if (Math.abs(ray[2]) < 1e-9) return null;
      const distance = (this._inputCenter[2]-this._eye[2])/ray[2];
      if (distance <= 0) return null;
      const px = this._eye[0]+distance*ray[0];
      const py = this._eye[1]+distance*ray[1];
      return { u: (px-this._inputCenter[0])/this._inputSize+.5, v: .5-(py-this._inputCenter[1])/this._inputSize };
    }

    /** Return null outside the photo, unless clampToEdge is true (dragging). */
    cellAtPoint(x,y,clampToEdge = false) {
      const uv = this._inverse(x,y);
      // Numerical inversion may put an exact projected border a few ulps out.
      const tolerance = 1e-9;
      if (!uv || (!clampToEdge && (uv.u < -tolerance || uv.u > 1+tolerance || uv.v < -tolerance || uv.v > 1+tolerance))) return null;
      return { row: clamp(Math.floor(uv.v*this._state.gridSize),0,this._state.gridSize-1), col: clamp(Math.floor(uv.u*this._state.gridSize),0,this._state.gridSize-1) };
    }

    /** CSS-local center of a grid cell; useful for integration and verification. */
    pointForCell(row,col) {
      return this.project((clamp(col,0,this._state.gridSize-1)+.5)/this._state.gridSize, (clamp(row,0,this._state.gridSize-1)+.5)/this._state.gridSize);
    }

    _eventPoint(event) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: (event.clientX-rect.left)*this.width/rect.width, y: (event.clientY-rect.top)*this.height/rect.height };
    }

    _select(row,col,force = false) {
      const next = normalize({row,col}, this._state);
      if (!force && next.row === this._state.row && next.col === this._state.col) return;
      this._transition = null;
      this._state = next;
      this.render();
      this.onSelect(next.row,next.col);
    }

    _pointerDown(event) {
      if (this._pointer !== null || event.button !== 0 || event.isPrimary === false) return;
      const p = this._eventPoint(event);
      const cell = this.cellAtPoint(p.x,p.y);
      if (!cell) return;
      event.preventDefault();
      this._pointer = event.pointerId;
      this.canvas.focus({ preventScroll: true });
      if (this.canvas.setPointerCapture) this.canvas.setPointerCapture(event.pointerId);
      this._select(cell.row,cell.col,true);
    }

    _pointerMove(event) {
      if (event.pointerId !== this._pointer) return;
      event.preventDefault();
      const p = this._eventPoint(event);
      const cell = this.cellAtPoint(p.x,p.y,true);
      if (cell) this._select(cell.row,cell.col);
    }

    _pointerEnd(event) {
      if (event.pointerId !== this._pointer) return;
      this._pointer = null;
      if (this.canvas.hasPointerCapture && this.canvas.hasPointerCapture(event.pointerId)) {
        this.canvas.releasePointerCapture(event.pointerId);
      }
    }

    _keyDown(event) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      let { row, col } = this._state;
      if (event.key === 'ArrowLeft') col--;
      else if (event.key === 'ArrowRight') col++;
      else if (event.key === 'ArrowUp') row--;
      else if (event.key === 'ArrowDown') row++;
      else if (event.key === 'Home') { row = Math.floor(this._state.gridSize/2); col = row; }
      else return;
      event.preventDefault();
      this._select(row,col,true);
    }

    // Canvas2D has affine image transforms. A dense mesh approximates the
    // projective texture while all borders, grids, and pointer mapping use the
    // exact camera projection. This one-time work is cached until resize.
    _imageTriangle(ctx, source, destination) {
      const [p,q,r] = source;
      const [a,b,c] = destination;
      const denominator = p.x*(q.y-r.y)+q.x*(r.y-p.y)+r.x*(p.y-q.y);
      if (Math.abs(denominator) < 1e-9) return;
      const solve = key => [
        (a[key]*(q.y-r.y)+b[key]*(r.y-p.y)+c[key]*(p.y-q.y))/denominator,
        (a[key]*(r.x-q.x)+b[key]*(p.x-r.x)+c[key]*(q.x-p.x))/denominator,
        (a[key]*(q.x*r.y-r.x*q.y)+b[key]*(r.x*p.y-p.x*r.y)+c[key]*(p.x*q.y-q.x*p.y))/denominator
      ];
      const [m00,m01,m02] = solve('x');
      const [m10,m11,m12] = solve('y');
      const cx = (a.x+b.x+c.x)/3;
      const cy = (a.y+b.y+c.y)/3;
      // Expand subpixel triangle edges to avoid antialiasing hairline seams.
      const expanded = destination.map(point => {
        const dx = point.x-cx, dy = point.y-cy;
        const length = Math.hypot(dx,dy) || 1;
        return { x: point.x+.5*dx/length, y: point.y+.5*dy/length };
      });
      ctx.save();
      ctx.beginPath();
      path(ctx,expanded);
      ctx.clip();
      ctx.transform(m00,m10,m01,m11,m02,m12);
      ctx.drawImage(this._sample,0,0);
      ctx.restore();
    }

    // Downsample the same reference photograph, never a feature activation.
    // This cache changes only when the requested reference image size changes.
    _prepareTexture() {
      const size = this._state.imageSize;
      if (!this._loaded || this._sampleSize === size) return;
      this._sample.width = size;
      this._sample.height = size;
      this._sampleCtx.imageSmoothingEnabled = true;
      this._sampleCtx.imageSmoothingQuality = 'high';
      this._sampleCtx.drawImage(this._image,0,0,size,size);
      this._sampleSize = size;
    }

    _buildCache() {
      if (!this._focal || this._destroyed) return;
      this._prepareTexture();
      const ctx = this._cacheCtx;
      ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
      ctx.clearRect(0,0,this.width,this.height);
      if (this._state.view === 'image') {
        ctx.fillStyle = COLORS.background;
        ctx.fillRect(0,0,this.width,this.height);
      }
      ctx.save();
      ctx.beginPath();
      path(ctx,this._plane);
      ctx.fillStyle = '#15202a';
      ctx.shadowColor = 'rgba(0,0,0,.4)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 9;
      ctx.fill();
      ctx.restore();
      if (this._loaded) {
        ctx.save();
        ctx.beginPath();
        path(ctx,this._plane);
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const divisions = 18;
        const iw = this._sample.width, ih = this._sample.height;
        for (let row=0; row<divisions; row++) {
          for (let col=0; col<divisions; col++) {
            const u0=col/divisions, v0=row/divisions, u1=(col+1)/divisions, v1=(row+1)/divisions;
            const source = [{x:u0*iw,y:v0*ih}, {x:u1*iw,y:v0*ih}, {x:u1*iw,y:v1*ih}, {x:u0*iw,y:v1*ih}];
            const dest = this._quad(u0,v0,u1,v1);
            this._imageTriangle(ctx,[source[0],source[1],source[2]],[dest[0],dest[1],dest[2]]);
            this._imageTriangle(ctx,[source[0],source[2],source[3]],[dest[0],dest[2],dest[3]]);
          }
        }
        ctx.restore();
      }
      ctx.beginPath();
      for (let i=1; i<this._state.gridSize; i++) {
        const q = i/this._state.gridSize;
        for (const [a,b] of [[this.project(q,0),this.project(q,1)],[this.project(0,q),this.project(1,q)]]) {
          ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y);
        }
      }
      ctx.strokeStyle = 'rgba(210,228,230,.10)';
      ctx.lineWidth = .65;
      ctx.stroke();
      ctx.beginPath(); path(ctx,this._plane);
      ctx.strokeStyle = 'rgba(210,222,230,.62)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    render() {
      if (this._destroyed || !this._focal) return;
      if (this._state.view === 'depth') { this._renderDepth(); return; }
      const ctx = this.ctx;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
      ctx.drawImage(this._cache,0,0);
      ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
      const s = this._state;
      const now = this._visualBounds();
      const before = ButterflyFieldView.bounds({ ...s, step: Math.max(0,s.step-1) });
      const rectangle = b => this._quad(b.left/this._state.gridSize,b.top/this._state.gridSize,b.right/this._state.gridSize,b.bottom/this._state.gridSize);
      const current = rectangle(now), previous = rectangle(before);
      ctx.beginPath(); path(ctx,current);
      ctx.fillStyle = 'rgba(242,203,102,.055)';
      ctx.fill();
      if (s.step > 0 && now.count > before.count) {
        ctx.beginPath(); path(ctx,current); path(ctx,previous,true);
        ctx.fillStyle = 'rgba(242,203,102,.15)';
        ctx.fill('evenodd');
      }
      if (s.step > 1) {
        ctx.beginPath(); path(ctx,previous);
        ctx.setLineDash([4,4]);
        ctx.strokeStyle = 'rgba(242,203,102,.68)';
        ctx.lineWidth = 1.45;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath(); path(ctx,current);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2.25;
      ctx.stroke();
      // Preserve all 7×7 positions of the single-block local footprint. Its
      // part outside the finite grid indicates padding and is drawn dashed.
      const local = this._quad((s.col-3)/this._state.gridSize,(s.row-3)/this._state.gridSize,(s.col+4)/this._state.gridSize,(s.row+4)/this._state.gridSize);
      ctx.beginPath(); path(ctx,local);
      ctx.fillStyle = 'rgba(117,185,237,.075)';
      ctx.fill();
      ctx.setLineDash([3,3]);
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.save();
      ctx.beginPath(); path(ctx,this._plane); ctx.clip();
      ctx.beginPath(); path(ctx,local);
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.restore();
      const point = this.pointForCell(s.row,s.col);
      ctx.beginPath(); ctx.arc(point.x,point.y,5,0,Math.PI*2);
      ctx.fillStyle = COLORS.background; ctx.fill();
      ctx.beginPath(); ctx.arc(point.x,point.y,3.3,0,Math.PI*2);
      ctx.fillStyle = COLORS.white; ctx.fill();
      ctx.strokeStyle = COLORS.cyan; ctx.lineWidth = 1.25; ctx.stroke();
      if (this._transition) {
        this._carriedContext(ctx,{center:this._inputCenter,size:this._inputSize});
        this._supportGlow(ctx,current);
      }
      this._wingReference(ctx,{center:this._inputCenter,size:this._inputSize});
    }

    _visibleSteps() {
      const s=this._state, total=s.blocks*s.passes, count=this._maxPlanes;
      if (count >= total+1) return Array.from({length:total+1},(_,i)=>i);
      if (this._mobile) {
        return [...new Set(s.step >= 2 ? [0,s.step-1,s.step] : [0,1,total])].sort((a,b)=>a-b);
      }
      const chosen=new Set([0,total]);
      if (s.step > 0) chosen.add(s.step);
      if (s.step > 1) chosen.add(s.step-1);
      for (let i=1;i<count-1 && chosen.size<count;i++) chosen.add(Math.round(i*total/(count-1)));
      for (let i=1;i<total && chosen.size<count;i++) chosen.add(i);
      return [...chosen].sort((a,b)=>a-b);
    }

    _blockColor(step) { return BLOCK_COLORS[(Math.max(1,step)-1)%this._state.blocks]; }

    _alpha(hex,alpha) {
      return `rgba(${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)},${alpha})`;
    }

    _localWindow(ctx,plane) {
      const s=this._state;
      const windowBounds={left:s.col-3,top:s.row-3,right:s.col+4,bottom:s.row+4};
      const quad=this._quadOn(windowBounds,plane);
      const grid=this._quadOn({left:0,top:0,right:this._state.gridSize,bottom:this._state.gridSize},plane);
      ctx.beginPath();path(ctx,quad);
      ctx.fillStyle='rgba(117,185,237,.08)';ctx.fill();
      ctx.strokeStyle=COLORS.cyan;ctx.lineWidth=1.8;ctx.setLineDash([3,3]);ctx.stroke();ctx.setLineDash([]);
      ctx.save();ctx.beginPath();path(ctx,grid);ctx.clip();
      ctx.beginPath();path(ctx,quad);ctx.strokeStyle=COLORS.cyan;ctx.lineWidth=2;ctx.stroke();ctx.restore();
    }

    _point(ctx,point,color=COLORS.cyan,radius=3.5) {
      ctx.beginPath();ctx.arc(point.x,point.y,radius+1.7,0,Math.PI*2);ctx.fillStyle=COLORS.background;ctx.fill();
      ctx.beginPath();ctx.arc(point.x,point.y,radius,0,Math.PI*2);ctx.fillStyle=COLORS.white;ctx.fill();
      ctx.strokeStyle=color;ctx.lineWidth=1.3;ctx.stroke();
    }

    _wingReference(ctx,plane) {
      const step=this._transition ? Math.max(0,this._state.step-1) : this._state.step;
      const status=ButterflyFieldView.referenceStatus({...this._state,step});
      const p=this._projectOn(status.u,status.v,plane);
      ctx.save();
      ctx.beginPath();
      path(ctx,[{x:p.x,y:p.y-7},{x:p.x+7,y:p.y},{x:p.x,y:p.y+7},{x:p.x-7,y:p.y}]);
      ctx.fillStyle=status.reached ? 'rgba(242,163,139,.28)' : 'rgba(5,9,15,.8)';ctx.fill();
      ctx.strokeStyle=COLORS.coral;ctx.lineWidth=1.8;ctx.stroke();
      if (this._state.row!==status.row || this._state.col!==status.col) {
        ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fillStyle=COLORS.coral;ctx.fill();
      }
      ctx.font='600 10px system-ui, -apple-system, sans-serif';
      ctx.textAlign='left';ctx.textBaseline='middle';
      const label='wing point', width=ctx.measureText(label).width+10;
      const x=clamp(p.x+11,4,this.width-width-4),y=clamp(p.y-12,28,this.height-18);
      ctx.fillStyle='rgba(5,9,15,.88)';ctx.fillRect(x-4,y-8,width,16);
      ctx.fillStyle=COLORS.coral;ctx.fillText(label,x+1,y);
      ctx.restore();
    }

    _representativeNeighbors() {
      // Follow one named feature. The support calculation still includes every
      // valid member of the fixed 7×7 window; padding never carries information.
      return [ButterflyFieldView.relayNeighbor(this._state)];
    }

    _carriedContext(ctx,input) {
      if (!this._transition || this._state.step<1) return;
      const p=this._transition.progress;
      const envelope=smooth(p/.10)*(1-.65*smooth((p-.72)/.28));
      if (envelope<=0) return;
      const neighbor=this._representativeNeighbors()[0];
      // This is the existing support of ONE incoming neighbor before the new
      // block, not the growing kernel and not a measured activation strength.
      const support=ButterflyFieldView.bounds({...this._state,...neighbor,step:this._state.step-1});
      const quad=this._quadOn(support,input);
      ctx.save();ctx.globalAlpha=envelope;
      ctx.beginPath();path(ctx,quad);ctx.fillStyle='rgba(117,185,237,.045)';ctx.fill();
      ctx.strokeStyle=COLORS.cyan;ctx.lineWidth=1.9;
      ctx.shadowColor='rgba(117,185,237,.28)';ctx.shadowBlur=5;ctx.stroke();
      ctx.shadowBlur=0;ctx.setLineDash([]);
      const point=this._projectOn((neighbor.col+.5)/this._state.gridSize,(neighbor.row+.5)/this._state.gridSize,input);
      this._neighborBadge(ctx,point);
      ctx.restore();
    }

    _neighborBadge(ctx,point) {
      ctx.save();
      ctx.beginPath();ctx.arc(point.x,point.y,7,0,Math.PI*2);
      ctx.fillStyle='#0d2634';ctx.fill();ctx.strokeStyle=COLORS.cyan;ctx.lineWidth=1.2;ctx.stroke();
      ctx.fillStyle=COLORS.white;ctx.font='600 9px system-ui, -apple-system, sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('N',point.x,point.y+.2);
      ctx.restore();
    }

    _supportGlow(ctx,quad) {
      if (!this._transition) return;
      const q=clamp((this._transition.progress-.72)/.28,0,1);
      const alpha=Math.sin(Math.PI*q)*.25;
      if (alpha<=0) return;
      ctx.save();ctx.beginPath();path(ctx,quad);
      ctx.strokeStyle=this._alpha(COLORS.gold,alpha);ctx.lineWidth=4;
      ctx.shadowColor=this._alpha(COLORS.gold,alpha);ctx.shadowBlur=10;ctx.stroke();ctx.restore();
    }

    _neighborFlow(ctx,sourcePlane,targetPlane) {
      if (!this._transition) return;
      const time=(this._transition.progress-.25)/.47;
      if (time<=0 || time>=1) return;
      const neighbors=this._representativeNeighbors();
      const s=this._state;
      const endpoint=this._worldOnPlane((s.col+.5)/this._state.gridSize,(s.row+.5)/this._state.gridSize,targetPlane);
      const screen=world=>{
        const p=this._normalizedWorld(world);
        return {x:this._centerX+this._focal*p.x,y:this._centerY+this._focal*p.y};
      };
      const finish=screen(endpoint);
      const envelope=smooth(time/.12)*(1-smooth((time-.88)/.12));
      ctx.save();ctx.globalAlpha=envelope;
      neighbors.forEach((neighbor,index)=>{
        const startWorld=this._worldOnPlane((neighbor.col+.5)/this._state.gridSize,(neighbor.row+.5)/this._state.gridSize,sourcePlane);
        const start=screen(startWorld);
        ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(finish.x,finish.y);
        ctx.strokeStyle='rgba(117,185,237,.16)';ctx.lineWidth=.85;ctx.stroke();
        this._neighborBadge(ctx,start);
        const travel=smooth(time/.7);
        const interpolate=q=>screen(startWorld.map((x,i)=>x+(endpoint[i]-x)*q));
        const particle=interpolate(travel),tail=interpolate(Math.max(0,travel-.11));
        ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(particle.x,particle.y);
        ctx.strokeStyle='rgba(117,185,237,.66)';ctx.lineWidth=1.7;ctx.stroke();
        ctx.shadowColor=COLORS.cyan;ctx.shadowBlur=5;
        ctx.beginPath();ctx.arc(particle.x,particle.y,this._mobile?2.2:2.8,0,Math.PI*2);
        ctx.fillStyle=COLORS.cyan;ctx.fill();ctx.shadowBlur=0;
        ctx.beginPath();ctx.arc(particle.x,particle.y,1.1,0,Math.PI*2);ctx.fillStyle=COLORS.white;ctx.fill();
      });
      ctx.restore();
    }

    _renderDepth() {
      const ctx=this.ctx,s=this._state;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
      ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
      ctx.fillStyle=COLORS.background;ctx.fillRect(0,0,this.width,this.height);
      const input={center:this._inputCenter,size:this._inputSize};
      const indices=this._visibleSteps();
      const stages=indices.map((execution,slot)=>({execution,plane:slot ? this._featurePlane(slot) : input}));
      const whole={left:0,top:0,right:this._state.gridSize,bottom:this._state.gridSize};
      const reached=stages.filter(stage=>stage.execution<=s.step).map(stage=>({
        ...stage, bounds:this._visualBounds(stage.execution)
      }));
      // Four translucent faces connect exact receptive-field cross-sections.
      // They are schematic dependency regions, never measured activations.
      for (let i=reached.length-2;i>=0;i--) {
        const a=this._quadOn(reached[i].bounds,reached[i].plane);
        const b=this._quadOn(reached[i+1].bounds,reached[i+1].plane);
        for (let corner=0;corner<4;corner++) {
          const next=(corner+1)%4;
          ctx.beginPath();path(ctx,[a[corner],a[next],b[next],b[corner]]);
          const reveal=reached[i+1].execution===s.step ? this._outputReveal() : 1;
          ctx.fillStyle=this._alpha(COLORS.gold,.032*reveal);ctx.fill();
        }
      }
      // Far planes first. Repeated letter/color is the shared block identity.
      for (let i=stages.length-1;i>=1;i--) {
        const {execution,plane}=stages[i];
        const current=execution===s.step, complete=execution<=s.step;
        const reveal=current ? this._outputReveal() : 1;
        const previousCurrent=this._transition && execution===s.step-1;
        const color=this._blockColor(execution);
        const quad=this._quadOn(whole,plane);
        ctx.beginPath();path(ctx,quad);ctx.fillStyle=this._alpha(color,current ? .018+.047*reveal : .018);ctx.fill();
        const stroke=current ? .17+.66*reveal : previousCurrent ? .40+.43*(1-this._outputReveal()) : complete ? .40 : .17;
        ctx.strokeStyle=this._alpha(color,stroke);ctx.lineWidth=current?1+ .8*reveal:1;ctx.stroke();
        ctx.beginPath();
        for (let grid=1;grid<s.gridSize;grid++) {
          const q=grid/s.gridSize;
          for (const [a,b] of [[this._projectOn(q,0,plane),this._projectOn(q,1,plane)],[this._projectOn(0,q,plane),this._projectOn(1,q,plane)]]) {
            ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
          }
        }
        ctx.strokeStyle=this._alpha(color,complete?.12:.055);ctx.lineWidth=.65;ctx.stroke();
        if (complete) {
          const support=this._visualBounds(execution);
          ctx.beginPath();path(ctx,this._quadOn(support,plane));
          ctx.fillStyle=this._alpha(COLORS.gold,.025*reveal);ctx.fill();
          ctx.strokeStyle=this._alpha(COLORS.gold,.37*reveal);ctx.lineWidth=1.1;ctx.stroke();
        }
        // This is the actual 7×7 footprint read by the last executed block.
        if (s.step>0 && execution===s.step-1) this._localWindow(ctx,plane);
        if (current || previousCurrent) {
          ctx.save();ctx.globalAlpha=current ? reveal : 1-this._outputReveal();
          this._point(ctx,this._projectOn((s.col+.5)/this._state.gridSize,(s.row+.5)/this._state.gridSize,plane),color,3.8);
          ctx.restore();
        }
      }
      // Preserve the prominent source photograph over the schematic surfaces.
      ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(this._cache,0,0);
      ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
      const now=this._visualBounds();
      const before=ButterflyFieldView.bounds({...s,step:Math.max(0,s.step-1)});
      const currentQuad=this._quadOn(now,input),previousQuad=this._quadOn(before,input);
      ctx.beginPath();path(ctx,currentQuad);ctx.fillStyle='rgba(242,203,102,.055)';ctx.fill();
      if (s.step>0 && now.count>before.count) {
        ctx.beginPath();path(ctx,currentQuad);path(ctx,previousQuad,true);
        ctx.fillStyle='rgba(242,203,102,.17)';ctx.fill('evenodd');
      }
      if (s.step>1) {
        ctx.beginPath();path(ctx,previousQuad);ctx.setLineDash([4,4]);
        ctx.strokeStyle='rgba(242,203,102,.62)';ctx.lineWidth=1.2;ctx.stroke();ctx.setLineDash([]);
      }
      ctx.beginPath();path(ctx,currentQuad);ctx.strokeStyle=COLORS.gold;ctx.lineWidth=2.2;ctx.stroke();
      // The cone's four edges are drawn over the transparent grids. Dashed
      // spans explicitly mark omitted executions in a compressed depth view.
      for (let i=0;i<reached.length-1;i++) {
        const a=this._quadOn(reached[i].bounds,reached[i].plane);
        const b=this._quadOn(reached[i+1].bounds,reached[i+1].plane);
        ctx.setLineDash(reached[i+1].execution-reached[i].execution>1 ? [4,4] : []);
        ctx.beginPath();
        for (let corner=0;corner<4;corner++) {ctx.moveTo(a[corner].x,a[corner].y);ctx.lineTo(b[corner].x,b[corner].y);}
        const reveal=reached[i+1].execution===s.step ? this._outputReveal() : 1;
        ctx.strokeStyle=this._alpha(COLORS.gold,.42*reveal);ctx.lineWidth=1;ctx.stroke();
      }
      ctx.setLineDash([]);
      if (s.step<=1) this._localWindow(ctx,input);
      this._point(ctx,this.pointForCell(s.row,s.col),COLORS.cyan,3);
      if (this._transition) {
        this._carriedContext(ctx,input);
        this._supportGlow(ctx,currentQuad);
        const source=stages.find(stage=>stage.execution===s.step-1);
        const target=stages.find(stage=>stage.execution===s.step);
        if (source && target) {
          const n=ButterflyFieldView.relayNeighbor(s);
          this._neighborBadge(ctx,this._projectOn((n.col+.5)/this._state.gridSize,(n.row+.5)/this._state.gridSize,source.plane));
          this._neighborFlow(ctx,source.plane,target.plane);
        }
      }
      this._wingReference(ctx,input);
      // Upright labels retain legibility while the actual planes recede in 3D.
      ctx.textAlign='center';ctx.textBaseline='middle';
      const fontSize=this.width<560 ? 11 : 12;
      ctx.font=`600 ${fontSize}px system-ui, -apple-system, sans-serif`;
      const labels=stages.map(({execution,plane})=>{
        const q=this._quadOn(whole,plane);
        const cx=q.reduce((sum,p)=>sum+p.x,0)/4;
        const y=Math.max(...q.map(p=>p.y))+14;
        return {execution,cx,y,width:execution?46:64};
      });
      // Consecutive far planes become close in perspective. Keep the upright
      // badges separated instead of letting readable text inherit that overlap.
      for (let i=labels.length-2;i>=1;i--) {
        for (let j=i+1;j<labels.length;j++) {
          if (Math.abs(labels[i].cx-labels[j].cx)<(labels[i].width+labels[j].width)/2+3) {
            labels[i].y=Math.max(labels[i].y,labels[j].y+23);
          }
        }
      }
      for (const {execution,cx,y,width} of labels) {
        const color=execution ? this._blockColor(execution) : '#c5ced7';
        const label=execution ? `${String.fromCharCode(65+(execution-1)%s.blocks)} · ${execution}` : 'Input · 0';
        ctx.fillStyle='rgba(5,9,15,.96)';ctx.fillRect(cx-width/2,y-10,width,20);
        ctx.fillStyle=execution>s.step ? this._alpha(color,.46) : color;
        ctx.fillText(label,cx,y);
      }
      ctx.textAlign='left';ctx.font='600 11px system-ui, -apple-system, sans-serif';ctx.fillStyle='#9caeba';
      ctx.fillText('COMPUTATION DEPTH',16,15);
      ctx.textAlign='right';ctx.font='11px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${this._transition?'Applying':'Step'} ${s.step} / ${s.blocks*s.passes}`,this.width-16,15);
      ctx.textAlign='center';ctx.font='11px system-ui, -apple-system, sans-serif';ctx.fillStyle='#8a9ca9';
      const compressed=indices.length<s.blocks*s.passes+1;
      if (!this._wideLayout) ctx.fillText(compressed ? 'Depth compressed · actual step labels' : 'Abstract feature grids · actual step labels',this.width/2,this.height-16);
    }

    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      if (this._raf !== null) global.cancelAnimationFrame(this._raf);
      if (this._observer) this._observer.disconnect();
      else global.removeEventListener('resize',this._resizeHandler);
      Object.entries(this._handlers).forEach(([type,handler]) => this.canvas.removeEventListener(type,handler));
      this.canvas.style.touchAction = this._oldTouchAction;
      this._image.onload = this._image.onerror = null;
      this._resolveReady(false);
    }
  }

  ButterflyFieldView.GRID_SIZE = GRID;
  ButterflyFieldView.WING_REFERENCE = WING_REFERENCE;
  ButterflyFieldView.GRID_SIZES = GRID_SIZES;
  ButterflyFieldView.BLOCK_COLORS = Object.freeze(BLOCK_COLORS.slice());
  global.ButterflyFieldView = ButterflyFieldView;
})(typeof window !== 'undefined' ? window : globalThis);
