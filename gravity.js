// Constants
const G = 6.67430e-11;
const SCALE = 1e9; // 1e9 meters per pixel at zoom 1
const TIMESTEP = 86400; // 1 day in seconds
const MIN_RADIUS = 3;
const MIN_MASS = 1e20;
const MAX_BODIES = 100; // Limit to prevent performance issues
const MIN_FRAGMENT_MASS = 1e26; // Only bodies above this mass can produce fragments
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4.0;
const MAX_TRAIL_LENGTH = 50;

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function isEditableElement(target) {
    if (!target || typeof target !== 'object') {
        return false;
    }

    const tagName = String(target.tagName || '').toUpperCase();
    return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || Boolean(target.isContentEditable);
}

class Body {
    constructor(x, y, vx, vy, mass, radius, color) {
        this.x = x;
        this.y = y;
        this.vx = vx;
        this.vy = vy;
        this.mass = mass;
        this.radius = radius;
        this.color = color;
        this.dead = false;
        this.trail = [];
        this.maxTrailLength = MAX_TRAIL_LENGTH;
    }

    draw(ctx, width, height, cameraX, cameraY, zoom = 1) {
        const effectiveScale = SCALE / zoom;
        const x = width / 2 + (this.x - cameraX) / effectiveScale;
        const y = height / 2 - (this.y - cameraY) / effectiveScale;
        const drawRadius = Math.max(1.5, this.radius * zoom);

        // Draw Trail
        if (this.trail.length > 1) {
            ctx.beginPath();
            ctx.strokeStyle = this.color;
            ctx.lineWidth = Math.max(0.75, Math.min(1.5, zoom));
            ctx.globalAlpha = 0.5;
            for (let i = 0; i < this.trail.length - 1; i++) {
                const p1 = this.trail[i];
                const p2 = this.trail[i + 1];
                ctx.moveTo(
                    width / 2 + (p1.x - cameraX) / effectiveScale,
                    height / 2 - (p1.y - cameraY) / effectiveScale
                );
                ctx.lineTo(
                    width / 2 + (p2.x - cameraX) / effectiveScale,
                    height / 2 - (p2.y - cameraY) / effectiveScale
                );
            }
            ctx.stroke();
            ctx.globalAlpha = 1.0;
        }

        ctx.beginPath();
        ctx.arc(x, y, drawRadius, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();
        ctx.closePath();
    }

    updatePosition() {
        this.trail.push({ x: this.x, y: this.y });
        if (this.trail.length > this.maxTrailLength) {
            this.trail.shift();
        }
    }

    distanceTo(other) {
        const dx = other.x - this.x;
        const dy = other.y - this.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    collidesWith(other) {
        const distance = this.distanceTo(other);
        const scaledRadius1 = this.radius * SCALE;
        const scaledRadius2 = other.radius * SCALE;
        return distance <= scaledRadius1 + scaledRadius2;
    }
}

class GravitySimulation {
    constructor(canvasId, options = {}) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.container = options.containerId ? document.getElementById(options.containerId) : this.canvas.parentElement;
        this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

        this.bodies = [];
        this.isRunning = false;
        this.isPaused = false;
        this.mode = 'launch'; // 'launch' | 'pan'
        this.animationFrameId = null;
        this.resizeObserver = null;

        this.viewportWidth = window.innerWidth;
        this.viewportHeight = window.innerHeight;
        this.pixelRatio = 1;

        // World-space camera & zoom
        this.cameraX = 0;
        this.cameraY = 0;
        this.zoom = 1;

        // Pointer / Touch Interaction State
        this.activePointers = new Map();
        this.isDragging = false;
        this.dragPointerId = null;
        this.isPanning = false;
        this.panPointerId = null;
        this.wasMultiTouch = false;
        this.startX = 0;
        this.startY = 0;
        this.currentX = 0;
        this.currentY = 0;
        this.lastPanX = 0;
        this.lastPanY = 0;
        this.lastPinchMidX = 0;
        this.lastPinchMidY = 0;
        this.lastPinchDistance = 0;
        this.lastNotifiedBodyCount = -1;

        this.keys = {
            ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false,
            w: false, a: false, s: false, d: false,
            W: false, A: false, S: false, D: false
        };

        this.resizeCanvas = this.resizeCanvas.bind(this);
        this.handlePointerDown = this.handlePointerDown.bind(this);
        this.handlePointerMove = this.handlePointerMove.bind(this);
        this.handlePointerUp = this.handlePointerUp.bind(this);
        this.handlePointerCancel = this.handlePointerCancel.bind(this);
        this.handleWheel = this.handleWheel.bind(this);
        this.handleContextMenu = this.handleContextMenu.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleKeyUp = this.handleKeyUp.bind(this);
        this.loop = this.loop.bind(this);

        this.init();
    }

    init() {
        window.addEventListener('resize', this.resizeCanvas);
        window.addEventListener('orientationchange', this.resizeCanvas);
        window.addEventListener('keydown', this.handleKeyDown);
        window.addEventListener('keyup', this.handleKeyUp);

        if (typeof ResizeObserver !== 'undefined' && this.container) {
            this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
            this.resizeObserver.observe(this.container);
        }

        this.canvas.addEventListener('pointerdown', this.handlePointerDown);
        this.canvas.addEventListener('pointermove', this.handlePointerMove);
        this.canvas.addEventListener('pointerup', this.handlePointerUp);
        this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
        this.canvas.addEventListener('lostpointercapture', this.handlePointerCancel);
        this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
        this.canvas.addEventListener('contextmenu', this.handleContextMenu);

        this.resizeCanvas();
        this.reset();
    }

    getDefaultZoom() {
        const minDimension = Math.min(this.viewportWidth, this.viewportHeight);
        return clamp(minDimension / 500, 0.45, 1);
    }

    getEffectiveScale() {
        return SCALE / this.zoom;
    }

    screenToWorld(sx, sy) {
        const effectiveScale = this.getEffectiveScale();
        return {
            x: this.cameraX + (sx - this.viewportWidth / 2) * effectiveScale,
            y: this.cameraY - (sy - this.viewportHeight / 2) * effectiveScale
        };
    }

    getPointerPosition(e) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
    }

    getState() {
        return {
            mode: this.mode,
            isPaused: this.isPaused,
            zoom: this.zoom,
            bodyCount: this.bodies.length
        };
    }

    notifyState() {
        this.lastNotifiedBodyCount = this.bodies.length;
        if (this.onStateChange) {
            this.onStateChange(this.getState());
        }
    }

    clearKeys() {
        for (const key of Object.keys(this.keys)) {
            this.keys[key] = false;
        }
    }

    cancelInteractions() {
        this.isDragging = false;
        this.dragPointerId = null;
        this.isPanning = false;
        this.panPointerId = null;
        this.activePointers.clear();
        this.wasMultiTouch = false;
        this.lastPinchDistance = 0;
    }

    setMode(mode) {
        if (mode !== 'launch' && mode !== 'pan') {
            return;
        }
        this.mode = mode;
        this.isDragging = false;
        this.dragPointerId = null;
        this.isPanning = false;
        this.panPointerId = null;
        this.notifyState();
    }

    setPaused(paused) {
        this.isPaused = Boolean(paused);
        this.notifyState();
    }

    togglePause() {
        this.setPaused(!this.isPaused);
    }

    zoomAt(targetZoom, screenX, screenY) {
        const clampedZoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
        if (clampedZoom === this.zoom) {
            return;
        }

        const before = this.screenToWorld(screenX, screenY);
        this.zoom = clampedZoom;
        const afterScale = this.getEffectiveScale();
        this.cameraX = before.x - (screenX - this.viewportWidth / 2) * afterScale;
        this.cameraY = before.y + (screenY - this.viewportHeight / 2) * afterScale;
        this.notifyState();
    }

    zoomBy(factor) {
        this.zoomAt(this.zoom * factor, this.viewportWidth / 2, this.viewportHeight / 2);
    }

    recenter() {
        this.cameraX = 0;
        this.cameraY = 0;
        this.zoom = this.getDefaultZoom();
        this.notifyState();
    }

    reset() {
        this.cancelInteractions();
        this.clearKeys();

        // Initial Bodies
        const sun = new Body(0, 0, 0, 0, 1.989e30, 30, 'rgb(255, 255, 0)');
        const earth = new Body(1.496e11, 0, 0, 29783, 5.972e24, 10, 'rgb(59, 130, 246)');
        this.bodies = [sun, earth];

        this.cameraX = 0;
        this.cameraY = 0;
        this.zoom = this.getDefaultZoom();
        this.notifyState();
    }

    resizeCanvas() {
        if (!this.canvas) {
            return;
        }

        const bounds = this.container ? this.container.getBoundingClientRect() : this.canvas.getBoundingClientRect();
        const nextWidth = Math.floor(bounds.width);
        const nextHeight = Math.floor(bounds.height);
        if (nextWidth <= 0 || nextHeight <= 0) {
            return;
        }

        this.viewportWidth = nextWidth;
        this.viewportHeight = nextHeight;
        this.pixelRatio = window.devicePixelRatio || 1;

        this.canvas.width = Math.floor(this.viewportWidth * this.pixelRatio);
        this.canvas.height = Math.floor(this.viewportHeight * this.pixelRatio);

        // Reset transform before applying DPI scaling to avoid compounding scales on resize.
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.scale(this.pixelRatio, this.pixelRatio);
    }

    start() {
        if (!this.isRunning) {
            this.isRunning = true;
            this.resizeCanvas();
            this.loop();
        }
    }

    stop() {
        this.isRunning = false;
        this.clearKeys();
        this.cancelInteractions();
        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    destroy() {
        this.stop();
        window.removeEventListener('resize', this.resizeCanvas);
        window.removeEventListener('orientationchange', this.resizeCanvas);
        window.removeEventListener('keydown', this.handleKeyDown);
        window.removeEventListener('keyup', this.handleKeyUp);

        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
        }

        this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
        this.canvas.removeEventListener('pointermove', this.handlePointerMove);
        this.canvas.removeEventListener('pointerup', this.handlePointerUp);
        this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
        this.canvas.removeEventListener('lostpointercapture', this.handlePointerCancel);
        this.canvas.removeEventListener('wheel', this.handleWheel);
        this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    }

    handleContextMenu(e) {
        e.preventDefault();
    }

    handleKeyDown(e) {
        if (!this.isRunning || isEditableElement(e.target)) {
            return;
        }

        if (Object.prototype.hasOwnProperty.call(this.keys, e.key)) {
            this.keys[e.key] = true;
            if (e.key.startsWith('Arrow')) {
                e.preventDefault();
            }
        }
    }

    handleKeyUp(e) {
        if (Object.prototype.hasOwnProperty.call(this.keys, e.key)) {
            this.keys[e.key] = false;
        }
    }

    beginPinchGesture() {
        const pointers = Array.from(this.activePointers.values());
        if (pointers.length < 2) {
            return;
        }

        const p1 = pointers[0];
        const p2 = pointers[1];
        this.lastPinchMidX = (p1.x + p2.x) / 2;
        this.lastPinchMidY = (p1.y + p2.y) / 2;
        this.lastPinchDistance = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    }

    handlePointerDown(e) {
        if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) {
            return;
        }

        const pos = this.getPointerPosition(e);
        this.activePointers.set(e.pointerId, pos);

        if (typeof this.canvas.setPointerCapture === 'function') {
            try {
                this.canvas.setPointerCapture(e.pointerId);
            } catch (_err) {
                // Ignore if pointer cannot be captured (e.g., synthetic event).
            }
        }

        if (this.activePointers.size >= 2) {
            // Cancel single-finger slingshot when entering multi-touch pinch/pan
            this.isDragging = false;
            this.dragPointerId = null;
            this.isPanning = false;
            this.panPointerId = null;
            this.wasMultiTouch = true;
            this.beginPinchGesture();
            return;
        }

        const shouldPan = this.mode === 'pan' || (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2));
        if (shouldPan) {
            this.isPanning = true;
            this.panPointerId = e.pointerId;
            this.lastPanX = pos.x;
            this.lastPanY = pos.y;
            this.isDragging = false;
            this.dragPointerId = null;
        } else {
            this.isDragging = true;
            this.dragPointerId = e.pointerId;
            this.startX = pos.x;
            this.startY = pos.y;
            this.currentX = pos.x;
            this.currentY = pos.y;
            this.isPanning = false;
            this.panPointerId = null;
        }
    }

    handlePointerMove(e) {
        if (!this.activePointers.has(e.pointerId)) {
            return;
        }

        const pos = this.getPointerPosition(e);
        this.activePointers.set(e.pointerId, pos);

        if (this.activePointers.size >= 2) {
            const pointers = Array.from(this.activePointers.values());
            const p1 = pointers[0];
            const p2 = pointers[1];
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y);

            if (this.lastPinchDistance > 0) {
                // Two-finger pan
                const effectiveScale = this.getEffectiveScale();
                this.cameraX -= (midX - this.lastPinchMidX) * effectiveScale;
                this.cameraY += (midY - this.lastPinchMidY) * effectiveScale;

                // Pinch zoom anchored at midpoint
                if (distance > 1) {
                    const ratio = distance / this.lastPinchDistance;
                    this.zoomAt(this.zoom * ratio, midX, midY);
                }
            }

            this.lastPinchMidX = midX;
            this.lastPinchMidY = midY;
            this.lastPinchDistance = distance;
            return;
        }

        if (this.isPanning && e.pointerId === this.panPointerId) {
            const effectiveScale = this.getEffectiveScale();
            const dx = pos.x - this.lastPanX;
            const dy = pos.y - this.lastPanY;
            this.cameraX -= dx * effectiveScale;
            this.cameraY += dy * effectiveScale;
            this.lastPanX = pos.x;
            this.lastPanY = pos.y;
            return;
        }

        if (this.isDragging && e.pointerId === this.dragPointerId) {
            this.currentX = pos.x;
            this.currentY = pos.y;
        }
    }

    spawnBody(startX, startY, endX, endY) {
        const startWorld = this.screenToWorld(startX, startY);

        // Velocity scaling: 1 screen pixel drag = 1000 m/s
        const velX = -(endX - startX) * 1000;
        const velY = (endY - startY) * 1000;

        // Enforce body limit by removing the smallest non-dominant body if full
        if (this.bodies.length >= MAX_BODIES) {
            let removeIndex = -1;
            let smallestMass = Infinity;
            for (let i = 1; i < this.bodies.length; i++) {
                if (this.bodies[i].mass < smallestMass) {
                    smallestMass = this.bodies[i].mass;
                    removeIndex = i;
                }
            }
            if (removeIndex !== -1) {
                this.bodies.splice(removeIndex, 1);
            }
        }

        const newMass = (Math.random() * (1e30 - 1e28)) + 1e28;
        const newRadius = Math.floor(Math.random() * 11) + 10; // 10 to 20
        const color = `rgb(${Math.floor(Math.random() * 156) + 100}, ${Math.floor(Math.random() * 156) + 100}, ${Math.floor(Math.random() * 156) + 100})`;

        this.bodies.push(new Body(startWorld.x, startWorld.y, velX, velY, newMass, newRadius, color));
        this.notifyState();
    }

    handlePointerUp(e) {
        if (!this.activePointers.has(e.pointerId)) {
            return;
        }

        const pos = this.getPointerPosition(e);
        this.activePointers.delete(e.pointerId);

        if (this.isDragging && e.pointerId === this.dragPointerId && !this.wasMultiTouch) {
            this.isDragging = false;
            this.dragPointerId = null;
            this.spawnBody(this.startX, this.startY, pos.x, pos.y);
        } else if (this.isPanning && e.pointerId === this.panPointerId) {
            this.isPanning = false;
            this.panPointerId = null;
        }

        if (this.activePointers.size < 2) {
            this.lastPinchDistance = 0;
        }

        if (this.activePointers.size === 0) {
            this.wasMultiTouch = false;
            this.isDragging = false;
            this.dragPointerId = null;
            this.isPanning = false;
            this.panPointerId = null;
        }
    }

    handlePointerCancel(e) {
        this.activePointers.delete(e.pointerId);

        if (e.pointerId === this.dragPointerId) {
            this.isDragging = false;
            this.dragPointerId = null;
        }
        if (e.pointerId === this.panPointerId) {
            this.isPanning = false;
            this.panPointerId = null;
        }

        if (this.activePointers.size < 2) {
            this.lastPinchDistance = 0;
        }
        if (this.activePointers.size === 0) {
            this.wasMultiTouch = false;
        }
    }

    handleWheel(e) {
        e.preventDefault();
        const pos = this.getPointerPosition(e);
        const factor = Math.exp(-e.deltaY * 0.0015);
        this.zoomAt(this.zoom * factor, pos.x, pos.y);
    }

    computeGravitationalForce(b1, b2) {
        const dx = b2.x - b1.x;
        const dy = b2.y - b1.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance === 0) return { fx: 0, fy: 0 };

        const force = (G * b1.mass * b2.mass) / (distance * distance);
        const fx = force * (dx / distance);
        const fy = force * (dy / distance);

        return { fx, fy };
    }

    handleCollisions(bodies) {
        const mergedBodies = new Set();
        const nextBodies = [];
        let fragmentsSpawned = 0;
        const maxNewFragments = Math.max(0, MAX_BODIES - bodies.length);

        for (let i = 0; i < bodies.length; i++) {
            if (mergedBodies.has(i)) continue;

            let b1 = bodies[i];

            for (let j = i + 1; j < bodies.length; j++) {
                if (mergedBodies.has(j)) continue;

                const b2 = bodies[j];

                if (b1.collidesWith(b2)) {
                    // Collision Physics
                    const totalMass = b1.mass + b2.mass;
                    const smallerMass = Math.min(b1.mass, b2.mass);
                    const debrisMassTotal = smallerMass * 0.5;
                    const newMass = totalMass - debrisMassTotal;

                    // Center of Mass Velocity (Conservation of Momentum)
                    const newVx = (b1.mass * b1.vx + b2.mass * b2.vx) / totalMass;
                    const newVy = (b1.mass * b1.vy + b2.mass * b2.vy) / totalMass;

                    // Center of Mass Position
                    const newX = (b1.mass * b1.x + b2.mass * b2.x) / totalMass;
                    const newY = (b1.mass * b1.y + b2.mass * b2.y) / totalMass;

                    // Area proportional to mass for visual consistency
                    const r1 = b1.radius;
                    const r2 = b2.radius;
                    const totalArea = Math.PI * (r1 * r1 + r2 * r2);
                    const newArea = totalArea * (newMass / totalMass);
                    const newRadius = Math.max(MIN_RADIUS, Math.sqrt(newArea / Math.PI));

                    // Save colors before reassigning b1
                    const largerColor = b1.mass > b2.mass ? b1.color : b2.color;
                    const smallerColor = b1.mass > b2.mass ? b2.color : b1.color;

                    b1 = new Body(newX, newY, newVx, newVy, newMass, newRadius, largerColor);

                    const canFragment = smallerMass >= MIN_FRAGMENT_MASS && fragmentsSpawned < maxNewFragments;

                    if (canFragment) {
                        const fragmentCount = Math.min(
                            Math.floor(Math.random() * 3) + 2,
                            maxNewFragments - fragmentsSpawned
                        );
                        const massPerFragment = debrisMassTotal / fragmentCount;
                        const areaPerFragment = Math.max(4, (totalArea - newArea) / fragmentCount);
                        const fragmentRadius = Math.max(2, Math.sqrt(areaPerFragment / Math.PI));

                        for (let k = 0; k < fragmentCount; k++) {
                            const angle = Math.random() * Math.PI * 2;
                            const ejectionSpeed = (Math.random() * 2e5) + 1e5;

                            const fragVx = newVx + Math.cos(angle) * ejectionSpeed;
                            const fragVy = newVy + Math.sin(angle) * ejectionSpeed;

                            const spawnDistance = (newRadius + fragmentRadius) * SCALE * 1.5;
                            const fragX = newX + Math.cos(angle) * spawnDistance;
                            const fragY = newY + Math.sin(angle) * spawnDistance;

                            nextBodies.push(new Body(fragX, fragY, fragVx, fragVy, massPerFragment, fragmentRadius, smallerColor));
                            fragmentsSpawned++;
                        }
                    }

                    mergedBodies.add(j);
                }
            }
            nextBodies.push(b1);
        }

        return nextBodies;
    }

    drawSlingshot() {
        const ctx = this.ctx;
        const dx = this.currentX - this.startX;
        const dy = this.currentY - this.startY;
        const pullDist = Math.hypot(dx, dy);

        // Pullback guide line (dashed)
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([5, 5]);
        ctx.moveTo(this.startX, this.startY);
        ctx.lineTo(this.currentX, this.currentY);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);

        // Forward launch velocity vector arrow (helpful under a finger on mobile)
        if (pullDist > 6) {
            const targetX = this.startX - dx;
            const targetY = this.startY - dy;
            const angle = Math.atan2(-dy, -dx);
            const headLength = 10;

            ctx.beginPath();
            ctx.moveTo(this.startX, this.startY);
            ctx.lineTo(targetX, targetY);
            ctx.strokeStyle = '#5eead4';
            ctx.lineWidth = 2.2;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(targetX, targetY);
            ctx.lineTo(
                targetX - headLength * Math.cos(angle - Math.PI / 6),
                targetY - headLength * Math.sin(angle - Math.PI / 6)
            );
            ctx.lineTo(
                targetX - headLength * Math.cos(angle + Math.PI / 6),
                targetY - headLength * Math.sin(angle + Math.PI / 6)
            );
            ctx.closePath();
            ctx.fillStyle = '#5eead4';
            ctx.fill();
        }

        // Preview body circle at launch origin
        const previewRadius = Math.max(5, 13 * this.zoom);
        ctx.beginPath();
        ctx.arc(this.startX, this.startY, previewRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(94, 234, 212, 0.25)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
    }

    loop() {
        if (!this.isRunning) return;

        // Clear
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, this.viewportWidth, this.viewportHeight);

        // Update Camera via keyboard (world-space units scaled by zoom so pan speed feels consistent)
        const panStep = 10 * this.getEffectiveScale();
        if (this.keys.ArrowUp || this.keys.w || this.keys.W) this.cameraY += panStep;
        if (this.keys.ArrowDown || this.keys.s || this.keys.S) this.cameraY -= panStep;
        if (this.keys.ArrowLeft || this.keys.a || this.keys.A) this.cameraX -= panStep;
        if (this.keys.ArrowRight || this.keys.d || this.keys.D) this.cameraX += panStep;

        if (!this.isPaused) {
            // Physics Sub-stepping
            const subSteps = 8;
            const dt = TIMESTEP / subSteps;

            for (let step = 0; step < subSteps; step++) {
                const forces = new Array(this.bodies.length).fill(null).map(() => ({ fx: 0, fy: 0 }));

                for (let i = 0; i < this.bodies.length; i++) {
                    for (let j = i + 1; j < this.bodies.length; j++) {
                        if (!this.bodies[i].dead && !this.bodies[j].dead) {
                            const { fx, fy } = this.computeGravitationalForce(this.bodies[i], this.bodies[j]);
                            forces[i].fx += fx;
                            forces[i].fy += fy;
                            forces[j].fx -= fx;
                            forces[j].fy -= fy;
                        }
                    }
                }

                for (let i = 0; i < this.bodies.length; i++) {
                    if (!this.bodies[i].dead) {
                        const body = this.bodies[i];
                        body.vx += (forces[i].fx / body.mass) * dt;
                        body.vy += (forces[i].fy / body.mass) * dt;
                        body.x += body.vx * dt;
                        body.y += body.vy * dt;
                    }
                }

                this.bodies = this.handleCollisions(this.bodies);
            }

            // Update trails
            for (const body of this.bodies) {
                body.updatePosition();
            }

            if (this.bodies.length !== this.lastNotifiedBodyCount) {
                this.notifyState();
            }
        }

        // Draw bodies
        for (const body of this.bodies) {
            body.draw(this.ctx, this.viewportWidth, this.viewportHeight, this.cameraX, this.cameraY, this.zoom);
        }

        // Draw Slingshot Drag Indicator
        if (this.isDragging) {
            this.drawSlingshot();
        }

        this.animationFrameId = requestAnimationFrame(this.loop);
    }
}

function bindGravityControls(sim, controls) {
    if (!sim || !controls) {
        return () => {};
    }

    const { launchBtn, panBtn, zoomOutBtn, zoomInBtn, pauseBtn, centerBtn, resetBtn, countEl } = controls;

    const updateUI = (state) => {
        if (launchBtn) {
            const active = state.mode === 'launch';
            launchBtn.classList.toggle('active', active);
            launchBtn.setAttribute('aria-pressed', String(active));
        }
        if (panBtn) {
            const active = state.mode === 'pan';
            panBtn.classList.toggle('active', active);
            panBtn.setAttribute('aria-pressed', String(active));
        }
        if (pauseBtn) {
            pauseBtn.textContent = state.isPaused ? 'Play' : 'Pause';
            pauseBtn.classList.toggle('active', state.isPaused);
            pauseBtn.setAttribute('aria-pressed', String(state.isPaused));
        }
        if (countEl) {
            countEl.textContent = `${state.bodyCount} ${state.bodyCount === 1 ? 'body' : 'bodies'}`;
        }
    };

    if (launchBtn) launchBtn.addEventListener('click', () => sim.setMode('launch'));
    if (panBtn) panBtn.addEventListener('click', () => sim.setMode('pan'));
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => sim.zoomBy(1 / 1.25));
    if (zoomInBtn) zoomInBtn.addEventListener('click', () => sim.zoomBy(1.25));
    if (pauseBtn) pauseBtn.addEventListener('click', () => sim.togglePause());
    if (centerBtn) centerBtn.addEventListener('click', () => sim.recenter());
    if (resetBtn) resetBtn.addEventListener('click', () => sim.reset());

    updateUI(sim.getState());
    return updateUI;
}

// Auto-start on standalone gravity.html page
if (document.getElementById('simCanvas')) {
    let updateStandaloneUI = () => {};
    const sim = new GravitySimulation('simCanvas', {
        onStateChange: (state) => updateStandaloneUI(state)
    });

    updateStandaloneUI = bindGravityControls(sim, {
        launchBtn: document.getElementById('ctrl-launch'),
        panBtn: document.getElementById('ctrl-pan'),
        zoomOutBtn: document.getElementById('ctrl-zoom-out'),
        zoomInBtn: document.getElementById('ctrl-zoom-in'),
        pauseBtn: document.getElementById('ctrl-pause'),
        centerBtn: document.getElementById('ctrl-center'),
        resetBtn: document.getElementById('ctrl-reset'),
        countEl: document.getElementById('ctrl-count')
    });

    sim.start();
}
