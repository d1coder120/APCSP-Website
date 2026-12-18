(() => {
	function initSpace() {
		if (document.getElementById('space-canvas')) return;

		const canvas = document.createElement('canvas');
		canvas.id = 'space-canvas';
		document.body.prepend(canvas);

		const ctx = canvas.getContext('2d', { alpha: false });

		let width = 0;
		let height = 0;
		let dpr = 1;

		function resize() {
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			width = window.innerWidth;
			height = window.innerHeight;
			canvas.width = width * dpr;
			canvas.height = height * dpr;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		}
		window.addEventListener('resize', resize, { passive: true });
		resize();

		// --- 1. OPTIMIZED STARFIELD ---
		const STAR_COUNT = 140;
		const stars = new Array(STAR_COUNT);
		const starColors = ['#ffffff', '#a8c7ff', '#dbe8ff', '#7da2ff'];

		for (let i = 0; i < STAR_COUNT; i++) {
			const layer = i % 3;
			stars[i] = {
				x: Math.random() * width,
				y: Math.random() * height,
				r: layer === 0 ? 1.8 : (layer === 1 ? 1.3 : 0.9),
				vx: layer === 0 ? 10 : (layer === 1 ? 6 : 3),
				vy: layer === 0 ? -18 : (layer === 1 ? -11 : -6),
				color: starColors[i % starColors.length],
				twinkle: i % 3 === 0,
				phase: Math.random() * Math.PI * 2,
				speed: 1.5 + Math.random() * 2
			};
		}

		// --- 2. OFF-SCREEN CACHED PLANET TEXTURES ---
		const planetTypes = [
			{ base: '#e3b06b', secondary: '#8f4d22', glow: '#ffcf87', banded: true },
			{ base: '#6da9ff', secondary: '#1d3c78', glow: '#a3c8ff', banded: true },
			{ base: '#e85d3f', secondary: '#4a120a', glow: '#ff8e6e', banded: false },
			{ base: '#4eb883', secondary: '#1b4f6e', glow: '#88f2bd', banded: false },
			{ base: '#b87ce8', secondary: '#381959', glow: '#dfaefa', banded: true },
			{ base: '#b8bec7', secondary: '#3c414a', glow: '#e1e6ed', banded: false }
		];

		function createPlanetSprite(type, radius, hasRing, ringTilt, lightAngle) {
			const pad = hasRing ? radius * 2.4 : radius * 1.4;
			const size = Math.ceil(pad * 2);
			const offscreen = document.createElement('canvas');
			offscreen.width = size;
			offscreen.height = size;
			const octx = offscreen.getContext('2d');
			const cx = size / 2;
			const cy = size / 2;

			// Atmospheric outer glow
			const glowGrad = octx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius * 1.35);
			glowGrad.addColorStop(0, type.glow + '44');
			glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
			octx.fillStyle = glowGrad;
			octx.beginPath();
			octx.arc(cx, cy, radius * 1.35, 0, Math.PI * 2);
			octx.fill();

			octx.save();
			octx.beginPath();
			octx.arc(cx, cy, radius, 0, Math.PI * 2);
			octx.clip();

			const baseGrad = octx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
			baseGrad.addColorStop(0, type.base);
			baseGrad.addColorStop(1, type.secondary);
			octx.fillStyle = baseGrad;
			octx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

			octx.globalAlpha = 0.35;
			if (type.banded) {
				for (let y = -radius; y < radius; y += 8) {
					octx.fillStyle = (Math.abs(y) % 16 === 0) ? '#ffffff' : '#000000';
					octx.fillRect(cx - radius, cy + y, radius * 2, 3);
				}
			} else {
				const craters = [
					[-0.3, -0.2, 0.22],
					[0.35, -0.3, 0.18],
					[0.15, 0.35, 0.26],
					[-0.4, 0.35, 0.14]
				];
				for (const [dx, dy, cr] of craters) {
					octx.fillStyle = 'rgba(0,0,0,0.45)';
					octx.beginPath();
					octx.arc(cx + dx * radius, cy + dy * radius, cr * radius, 0, Math.PI * 2);
					octx.fill();
				}
			}
			octx.globalAlpha = 1;

			const lx = cx + Math.cos(lightAngle) * (radius * 0.45);
			const ly = cy + Math.sin(lightAngle) * (radius * 0.45);
			const shadowGrad = octx.createRadialGradient(lx, ly, radius * 0.1, cx, cy, radius * 1.05);
			shadowGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
			shadowGrad.addColorStop(0.55, 'rgba(0,0,0,0)');
			shadowGrad.addColorStop(1, 'rgba(0,0,0,0.88)');
			octx.fillStyle = shadowGrad;
			octx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
			octx.restore();

			if (hasRing) {
				octx.save();
				octx.translate(cx, cy);
				octx.rotate(ringTilt);
				octx.strokeStyle = type.glow + '77';
				octx.lineWidth = Math.max(2, radius * 0.09);
				octx.beginPath();
				octx.ellipse(0, 0, radius * 1.95, radius * 0.42, 0, 0, Math.PI * 2);
				octx.stroke();

				octx.strokeStyle = 'rgba(255,255,255,0.28)';
				octx.lineWidth = Math.max(1, radius * 0.04);
				octx.beginPath();
				octx.ellipse(0, 0, radius * 1.72, radius * 0.35, 0, 0, Math.PI * 2);
				octx.stroke();
				octx.restore();
			}

			return { canvas: offscreen, half: size / 2 };
		}

		// --- 3. PLANETS, GRAVITY & EXPLOSIONS ---
		const planets = [];
		const explosions = [];
		const MAX_PLANETS = 18;
		const G = 420; // Gravitational strength — higher = stronger pull between planets

		function spawnPlanet() {
			if (planets.length >= MAX_PLANETS) return;

			const type = planetTypes[Math.floor(Math.random() * planetTypes.length)];
			// Wider size range so big planets clearly dominate small ones
			const radius = Math.floor(Math.random() * 34) + 12; // 12px to 46px
			const mass = radius * radius; // Bigger planets have MUCH more mass & gravity
			const hasRing = Math.random() < 0.4;
			const ringTilt = (Math.random() * 140 - 70) * (Math.PI / 180);
			const lightAngle = Math.random() * Math.PI * 2;
			const sprite = createPlanetSprite(type, radius, hasRing, ringTilt, lightAngle);

			const edge = Math.floor(Math.random() * 4);
			const buffer = radius * 2.5;
			let startX, startY, endX, endY;

			if (edge === 0) {
				startX = -buffer; startY = Math.random() * height;
				endX = width + buffer; endY = Math.random() * height;
			} else if (edge === 1) {
				startX = width + buffer; startY = Math.random() * height;
				endX = -buffer; endY = Math.random() * height;
			} else if (edge === 2) {
				startX = Math.random() * width; startY = -buffer;
				endX = Math.random() * width; endY = height + buffer;
			} else {
				startX = Math.random() * width; startY = height + buffer;
				endX = Math.random() * width; endY = -buffer;
			}

			const duration = Math.random() * 12 + 16;
			const dx = endX - startX;
			const dy = endY - startY;

			planets.push({
				x: startX,
				y: startY,
				vx: dx / duration,
				vy: dy / duration,
				radius: radius,
				mass: mass,
				rotation: Math.random() * Math.PI * 2,
				vRot: (Math.random() < 0.5 ? 1 : -1) * (0.05 + Math.random() * 0.08),
				color: type.base,
				secondary: type.secondary,
				glow: type.glow,
				sprite: sprite
			});
		}

		function triggerExplosion(x, y, size, colorA, colorB) {
			const particles = [];
			const palette = ['#ffffff', '#ffdf73', '#ff7b39', colorA, colorB];

			for (let i = 0; i < 24; i++) {
				const angle = Math.random() * Math.PI * 2;
				const speed = 40 + Math.random() * 160;
				particles.push({
					x: x,
					y: y,
					vx: Math.cos(angle) * speed,
					vy: Math.sin(angle) * speed,
					r: 2 + Math.random() * 4,
					color: palette[i % palette.length]
				});
			}

			explosions.push({
				x: x,
				y: y,
				maxR: size * 1.4,
				age: 0,
				life: 0.85,
				particles: particles
			});
		}

		// --- DRAG, THROW, & CLICK TO EXPLODE ---
		let draggedPlanet = null;
		let grabOffsetX = 0;
		let grabOffsetY = 0;
		let startPointerX = 0;
		let startPointerY = 0;
		let lastPointerX = 0;
		let lastPointerY = 0;
		let lastPointerTime = 0;
		let throwVX = 0;
		let throwVY = 0;
		let prevUserSelect = '';

		function getPointerPos(e) {
			const rect = canvas.getBoundingClientRect();
			return {
				x: e.clientX - rect.left,
				y: e.clientY - rect.top
			};
		}

		document.addEventListener('pointerdown', (e) => {
			if (e.target && e.target.closest('a, button, .navbar')) return;

			const pos = getPointerPos(e);

			for (let i = planets.length - 1; i >= 0; i--) {
				const p = planets[i];
				const dx = pos.x - p.x;
				const dy = pos.y - p.y;
				const hitRadius = p.radius * 1.35;

				if (dx * dx + dy * dy <= hitRadius * hitRadius) {
					draggedPlanet = p;
					grabOffsetX = p.x - pos.x;
					grabOffsetY = p.y - pos.y;
					startPointerX = pos.x;
					startPointerY = pos.y;
					lastPointerX = pos.x;
					lastPointerY = pos.y;
					lastPointerTime = performance.now();
					throwVX = 0;
					throwVY = 0;

					planets.splice(i, 1);
					planets.push(p);

					prevUserSelect = document.body.style.userSelect;
					document.body.style.userSelect = 'none';
					document.body.style.cursor = 'grabbing';
					e.preventDefault();
					break;
				}
			}
		});

		document.addEventListener('pointermove', (e) => {
			const pos = getPointerPos(e);

			if (draggedPlanet) {
				const now = performance.now();
				const dt = Math.max((now - lastPointerTime) / 1000, 0.008);

				const instVX = (pos.x - lastPointerX) / dt;
				const instVY = (pos.y - lastPointerY) / dt;
				throwVX = throwVX * 0.4 + instVX * 0.6;
				throwVY = throwVY * 0.4 + instVY * 0.6;

				draggedPlanet.x = pos.x + grabOffsetX;
				draggedPlanet.y = pos.y + grabOffsetY;

				lastPointerX = pos.x;
				lastPointerY = pos.y;
				lastPointerTime = now;
				return;
			}

			if (e.target && e.target.closest('a, button, .navbar')) {
				document.body.style.cursor = '';
				return;
			}

			let hovering = false;
			for (let i = planets.length - 1; i >= 0; i--) {
				const p = planets[i];
				const dx = pos.x - p.x;
				const dy = pos.y - p.y;
				if (dx * dx + dy * dy <= (p.radius * 1.25) ** 2) {
					hovering = true;
					break;
				}
			}
			document.body.style.cursor = hovering ? 'grab' : '';
		});

		function releasePlanet(e) {
			if (!draggedPlanet) return;

			const pos = getPointerPos(e);
			const moveDist = Math.hypot(pos.x - startPointerX, pos.y - startPointerY);
			const idx = planets.indexOf(draggedPlanet);

			if (moveDist < 6 && idx !== -1) {
				triggerExplosion(
					draggedPlanet.x,
					draggedPlanet.y,
					draggedPlanet.radius * 1.9,
					draggedPlanet.color,
					draggedPlanet.secondary
				);
				planets.splice(idx, 1);
			} else if (idx !== -1) {
				const MAX_SPEED = 900;
				const speed = Math.hypot(throwVX, throwVY);
				if (speed > MAX_SPEED) {
					const scale = MAX_SPEED / speed;
					throwVX *= scale;
					throwVY *= scale;
				}
				draggedPlanet.vx = throwVX;
				draggedPlanet.vy = throwVY;
			}

			draggedPlanet = null;
			document.body.style.userSelect = prevUserSelect;
			document.body.style.cursor = '';
		}

		document.addEventListener('pointerup', releasePlanet);
		document.addEventListener('pointercancel', releasePlanet);

		// --- 4. SINGLE 60FPS RENDER LOOP ---
		let lastTime = performance.now();
		let spawnTimer = 0;

		for (let i = 0; i < 6; i++) {
			spawnPlanet();
		}

		function loop(now) {
			const dt = Math.min((now - lastTime) / 1000, 0.05);
			lastTime = now;

			spawnTimer += dt;
			if (spawnTimer >= 2.5) {
				spawnTimer = 0;
				spawnPlanet();
			}

			ctx.fillStyle = '#0b0c10';
			ctx.fillRect(0, 0, width, height);

			// Update & Draw Stars
			for (let i = 0; i < STAR_COUNT; i++) {
				const s = stars[i];
				s.x += s.vx * dt;
				s.y += s.vy * dt;

				if (s.x > width) s.x -= width;
				else if (s.x < 0) s.x += width;
				if (s.y < 0) s.y += height;
				else if (s.y > height) s.y -= height;

				if (s.twinkle) {
					s.phase += s.speed * dt;
					ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.phase));
				} else {
					ctx.globalAlpha = 0.85;
				}

				ctx.fillStyle = s.color;
				ctx.beginPath();
				ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;

			// N-Body Mutual Gravity (larger planets pull harder)
			for (let i = 0; i < planets.length; i++) {
				const p1 = planets[i];
				for (let j = i + 1; j < planets.length; j++) {
					const p2 = planets[j];
					const dx = p2.x - p1.x;
					const dy = p2.y - p1.y;
					const distSq = dx * dx + dy * dy + 1600; // Softening prevents violent slingshots
					const dist = Math.sqrt(distSq);
					const nx = dx / dist;
					const ny = dy / dist;

					// Pull p1 toward p2 based on p2's mass
					if (p1 !== draggedPlanet) {
						const a1 = (G * p2.mass) / distSq;
						p1.vx += nx * a1 * dt;
						p1.vy += ny * a1 * dt;
					}

					// Pull p2 toward p1 based on p1's mass
					if (p2 !== draggedPlanet) {
						const a2 = (G * p1.mass) / distSq;
						p2.vx -= nx * a2 * dt;
						p2.vy -= ny * a2 * dt;
					}
				}
			}

			// Update Planet Positions & Remove Offscreen Ones
			const margin = 250;
			for (let i = planets.length - 1; i >= 0; i--) {
				const p = planets[i];
				if (p === draggedPlanet) continue;

				p.x += p.vx * dt;
				p.y += p.vy * dt;
				p.rotation += p.vRot * dt;

				if (p.x < -margin || p.x > width + margin || p.y < -margin || p.y > height + margin) {
					planets.splice(i, 1);
				}
			}

			// Planet-to-Planet Collisions
			for (let i = planets.length - 1; i >= 0; i--) {
				const p1 = planets[i];
				if (!p1) continue;

				for (let j = i - 1; j >= 0; j--) {
					const p2 = planets[j];
					if (!p2) continue;

					const dx = p2.x - p1.x;
					const dy = p2.y - p1.y;
					const distSq = dx * dx + dy * dy;
					const hitDist = (p1.radius + p2.radius) * 0.92;

					if (distSq < hitDist * hitDist) {
						triggerExplosion(
							(p1.x + p2.x) * 0.5,
							(p1.y + p2.y) * 0.5,
							p1.radius + p2.radius,
							p1.color,
							p2.color
						);
						if (p1 === draggedPlanet || p2 === draggedPlanet) {
							draggedPlanet = null;
							document.body.style.userSelect = prevUserSelect;
							document.body.style.cursor = '';
						}
						planets.splice(i, 1);
						planets.splice(j, 1);
						i--;
						break;
					}
				}
			}

			// Draw Subtle Gravity Field Rings & Planets
			for (let i = 0; i < planets.length; i++) {
				const p = planets[i];

				// Faint gravity well ring proportional to planet size
				ctx.strokeStyle = p.glow + '18';
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.radius * 2.4, 0, Math.PI * 2);
				ctx.stroke();

				ctx.save();
				ctx.translate(p.x, p.y);
				ctx.rotate(p.rotation);
				ctx.drawImage(p.sprite.canvas, -p.sprite.half, -p.sprite.half);
				ctx.restore();
			}

			// Update & Draw Explosions
			for (let i = explosions.length - 1; i >= 0; i--) {
				const ex = explosions[i];
				ex.age += dt;
				const progress = ex.age / ex.life;

				if (progress >= 1) {
					explosions.splice(i, 1);
					continue;
				}

				const alpha = 1 - progress;

				if (progress < 0.5) {
					const flashProgress = progress * 2;
					const flashR = ex.maxR * (0.2 + flashProgress * 0.8);
					const grad = ctx.createRadialGradient(ex.x, ex.y, 0, ex.x, ex.y, flashR);
					grad.addColorStop(0, `rgba(255, 255, 255, ${1 - flashProgress})`);
					grad.addColorStop(0.5, `rgba(255, 190, 80, ${(1 - flashProgress) * 0.7})`);
					grad.addColorStop(1, 'rgba(255, 90, 30, 0)');
					ctx.fillStyle = grad;
					ctx.beginPath();
					ctx.arc(ex.x, ex.y, flashR, 0, Math.PI * 2);
					ctx.fill();
				}

				const ringR = ex.maxR * (0.2 + progress * 1.4);
				ctx.strokeStyle = `rgba(255, 215, 130, ${alpha * 0.85})`;
				ctx.lineWidth = 3 * alpha;
				ctx.beginPath();
				ctx.arc(ex.x, ex.y, ringR, 0, Math.PI * 2);
				ctx.stroke();

				ctx.globalAlpha = alpha;
				for (let k = 0; k < ex.particles.length; k++) {
					const pt = ex.particles[k];
					pt.x += pt.vx * dt;
					pt.y += pt.vy * dt;
					ctx.fillStyle = pt.color;
					ctx.beginPath();
					ctx.arc(pt.x, pt.y, pt.r * (1 - progress * 0.6), 0, Math.PI * 2);
					ctx.fill();
				}
				ctx.globalAlpha = 1;
			}

			requestAnimationFrame(loop);
		}

		requestAnimationFrame(loop);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', initSpace);
	} else {
		initSpace();
	}
})();
