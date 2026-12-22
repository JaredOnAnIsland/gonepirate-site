/* The Living Pirate Atlas. Plain JavaScript, no libraries, nothing sent anywhere, nothing stored.
   Data: data/atlas.json (ports, events, captains, wars, each with its source) and data/coast.json (coastlines). */
(function () {
	"use strict";

	var Y0 = 1560, Y1 = 1860;
	var $ = function (id) { return document.getElementById(id); };
	var app = $("atlas-app");
	if (!app) { return; }
	if (!window.fetch || !window.Path2D || !window.DOMMatrix || !window.Promise) { $("no-chart").hidden = false; return; }

	var base = $("chart-base"), over = $("chart-over"), chart = $("chart");
	var bx = base.getContext("2d"), ox = over.getContext("2d");
	var slider = $("year"), yearOut = $("year-now"), strip = $("strip"), sx = strip.getContext("2d");
	var playBtn = $("play"), panel = $("story"), listBox = $("this-year"), ticker = $("ticker"), live = $("live");
	var calm = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

	var DATA = null, COAST = null, byId = {}, W = 0, H = 0, DPR = 1;
	var year = 1718, chosen = null, playing = false, playTimer = 0, hover = null, spots = [];
	var view = { x: 6, y: 17, k: 5 }, glide = 0;

	var FONT = '"IM Fell English", Georgia, serif';
	var INK = "#33261a", RED = "#8c2417", SEA = "#e7d8b6", LAND = "#d3b981";

	var REGIONS = {
		all: [-99, -37, 111, 60], atlantic: [-82, -32, 14, 58], carib: [-98, 7, -58, 31.5],
		med: [-10, 30, 37, 46], indian: [16, -37, 109, 32]
	};

	function merc(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI; }
	function unmerc(m) { return (Math.atan(Math.exp(m * Math.PI / 180)) * 2 - Math.PI / 2) * 180 / Math.PI; }
	function px(lon) { return (lon - view.x) * view.k + W / 2; }
	function py(lat) { return (view.y - merc(lat)) * view.k + H / 2; }
	function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

	/* ---------- the view ---------- */
	function fit(box) {
		var a = merc(box[1]), b = merc(box[3]), pad = W < 600 ? 14 : 26;
		return { x: (box[0] + box[2]) / 2, y: (a + b) / 2, k: Math.min((W - pad * 2) / (box[2] - box[0]), (H - pad * 2) / (b - a)) };
	}
	function limit(v) {
		var least = Math.min(fit(REGIONS.all).k, 5);
		v.k = clamp(v.k, least, 110);
		v.x = clamp(v.x, -100, 112); v.y = clamp(v.y, merc(-38), merc(60));
		return v;
	}
	function setView(v) { view = limit({ x: v.x, y: v.y, k: v.k }); drawBase(); drawOver(); }
	function glideTo(v) {
		cancelAnimationFrame(glide);
		v = limit({ x: v.x, y: v.y, k: v.k });
		if (calm.matches) { setView(v); return; }
		var from = view, t0 = performance.now();
		(function step(now) {
			var t = clamp((now - t0) / 650, 0, 1), e = t * t * (3 - 2 * t);
			setView({ x: from.x + (v.x - from.x) * e, y: from.y + (v.y - from.y) * e, k: from.k * Math.pow(v.k / from.k, e) });
			if (t < 1) { glide = requestAnimationFrame(step); }
		})(t0);
	}
	function zoomAt(f, cx, cy) {
		var k = clamp(view.k * f, 1, 110), lon = view.x + (cx - W / 2) / view.k, m = view.y - (cy - H / 2) / view.k;
		setView({ x: lon - (cx - W / 2) / k, y: m + (cy - H / 2) / k, k: k });
	}
	/* Many slider steps can come between two frames: draw once per frame, for the newest year. */
	var due = 0;
	function redraw() { if (!due) { due = requestAnimationFrame(function () { due = 0; drawOver(); drawStrip(); }); } }
	function setRegion(name) { markRegion(name); glideTo(fit(REGIONS[name])); }
	function markRegion(name) {
		document.querySelectorAll("[data-region]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.region === name ? "true" : "false"); });
	}
	/* Bring a place into the open part of the chart (not under the story panel). */
	function showPlace(lat, lon, near) {
		var free = panel.hidden || W < 760 ? W : W - panel.offsetWidth - 20, x = px(lon), y = py(lat);
		var k = near ? Math.max(view.k, 9) : view.k;
		/* on a phone the story lies over the lower part of the chart */
		var deep = panel.hidden || W >= 760 ? H : H - panel.offsetHeight;
		if (k === view.k && x > 50 && x < free - 90 && y > 60 && y < deep - 50) { return; }
		glideTo({ x: lon + (W - free) / 2 / k, y: merc(lat) - (H - deep) / 2 / k, k: k });
	}

	/* ---------- the engraved sheet ---------- */
	var coastPath = null, hatch = null, grain = null;
	function buildCoast() {
		coastPath = new Path2D();
		COAST.forEach(function (r) {
			var x = r[0], y = r[1], i;
			coastPath.moveTo(x, -y);
			for (i = 2; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; coastPath.lineTo(x, -y); }
			coastPath.closePath();
		});
	}
	function tiles() {
		var c = document.createElement("canvas"), g = c.getContext("2d"), i, s = Math.round(3 * DPR);
		c.width = 8; c.height = s; g.fillStyle = "#4a3722"; g.fillRect(0, 0, 8, Math.max(1, Math.round(DPR * 0.8)));
		hatch = bx.createPattern(c, "repeat");
		c = document.createElement("canvas"); c.width = c.height = 180; g = c.getContext("2d");
		var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		for (i = 0; i < 2600; i++) { g.fillStyle = "rgba(80,50,20," + (rnd() * 0.07).toFixed(3) + ")"; g.fillRect(rnd() * 180, rnd() * 180, 1 + rnd() * 2.4, 1); }
		grain = bx.createPattern(c, "repeat");
	}
	function gridStep() { return view.k > 60 ? 1 : view.k > 26 ? 2 : view.k > 11 ? 5 : 10; }
	var ROSES = [[-29, 84, 1], [70, -20, 1], [-18, -20, 0], [4.5, 38.6, 0]];

	function spaced(g, text, x, y, size, gap, color, tilt) {
		g.save(); g.translate(x, y); g.rotate(tilt || 0);
		g.font = size + "px " + FONT; g.fillStyle = color; g.textBaseline = "middle"; g.textAlign = "left";
		var w = 0, i, ch; for (i = 0; i < text.length; i++) { w += g.measureText(text[i]).width + gap; }
		var p = -(w - gap) / 2;
		for (i = 0; i < text.length; i++) { ch = text[i]; g.fillText(ch, p, 0); p += g.measureText(ch).width + gap; }
		g.restore();
	}
	/* name, lat, lon, size in degrees at which it was drawn, smallest and largest scale it shows at, is it a sea */
	var NAMES = [
		["THE ATLANTIC OCEAN", 31, -43, 3.1, 0, 14, 1], ["THE SOUTH ATLANTIC", -29, -14, 2.5, 0, 14, 1], ["THE INDIAN OCEAN", -9, 80, 3.1, 0, 14, 1],
		["ARABIAN SEA", 15.5, 61, 1.7, 4, 30, 1], ["BAY OF BENGAL", 14, 88, 1.4, 4, 30, 1], ["CARIBBEAN SEA", 14.7, -75, 1.05, 9, 60, 1], ["GULF OF MEXICO", 25, -90.3, 0.95, 9, 60, 1],
		["TYRRHENIAN SEA", 39.9, 12.2, 0.42, 20, 80, 1], ["IONIAN SEA", 37.2, 18.8, 0.5, 14, 80, 1], ["THE LEVANT SEA", 34.2, 29.3, 0.6, 14, 80, 1],
		["NORTH AMERICA", 42, -96, 2.6, 0, 9, 0], ["SOUTH AMERICA", -9, -58, 2.6, 0, 9, 0], ["AFRICA", 15, 18, 4.2, 0, 16, 0], ["EUROPE", 50.5, 23, 2.4, 0, 14, 0],
		["ARABIA", 23, 46, 1.8, 0, 30, 0], ["PERSIA", 32.5, 55, 1.7, 0, 30, 0], ["HINDUSTAN", 24, 78.5, 1.5, 0, 30, 0], ["BARBARY", 32.3, 4.5, 1.1, 5, 50, 0],
		["THE SPANISH MAIN", 7.6, -67.5, 0.85, 8, 50, 0], ["NEW SPAIN", 20.6, -100.6, 0.95, 8, 50, 0], ["FLORIDA", 28.3, -81.7, 0.42, 18, 90, 0], ["CUBA", 21.9, -78.9, 0.42, 18, 90, 0],
		["HISPANIOLA", 18.95, -70.9, 0.36, 22, 90, 0], ["MADAGASCAR", -19.5, 46.7, 0.85, 7, 60, 0], ["BRAZIL", -9, -44, 1.6, 9.1, 40, 0], ["GUINEA", 9.6, -4, 1.5, 4, 40, 0],
		["SPAIN", 40, -3.9, 1, 6, 60, 0], ["FRANCE", 46.6, 2.6, 1, 6, 60, 0], ["ITALY", 42.9, 12.6, 0.5, 18, 60, 0], ["ANATOLIA", 39, 33, 0.9, 6, 60, 0], ["YUCATAN", 19.8, -89, 0.42, 18, 90, 0]
	];
	function rose(g, x, y, r) {
		var i, a, b, len;
		g.save(); g.translate(x, y); g.lineWidth = 0.8; g.strokeStyle = INK;
		[1, 0.93, 0.42].forEach(function (f) { g.beginPath(); g.arc(0, 0, r * f, 0, 7); g.stroke(); });
		for (var pass = 0; pass < 2; pass++) {
			for (i = 0; i < 8; i++) {
				if ((i % 2 === 0) === (pass === 0)) { continue; }
				a = i * Math.PI / 4 - Math.PI / 2; len = i % 2 ? r * 0.7 : r * 0.98; b = r * 0.2;
				[-1, 1].forEach(function (s) {
					g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a + s * Math.PI / 8) * b, Math.sin(a + s * Math.PI / 8) * b); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.closePath();
					g.fillStyle = s < 0 ? (i % 2 ? "#4f6b63" : RED) : "#efe3c6"; g.fill(); g.stroke();
				});
			}
		}
		g.fillStyle = INK; g.beginPath(); g.moveTo(0, -r * 1.42); g.quadraticCurveTo(r * 0.2, -r * 1.2, 0, -r * 1.02); g.quadraticCurveTo(-r * 0.2, -r * 1.2, 0, -r * 1.42); g.fill();
		g.restore();
	}
	function drawBase() {
		if (!coastPath || !W) { return; }
		var g = bx, i, step = gridStep(), v, x, y;
		g.setTransform(DPR, 0, 0, DPR, 0, 0);
		g.fillStyle = SEA; g.fillRect(0, 0, W, H);
		/* winds: the straight rhumb lines a pilot steered by */
		g.lineWidth = 0.6;
		ROSES.forEach(function (r, n) {
			var cx = px(r[1]), cy = py(r[0]), R = 4000, a;
			if (n === 3 && view.k < 12) { return; }
			for (i = 0; i < 32; i++) {
				a = i * Math.PI / 16; g.strokeStyle = i % 4 === 0 ? "rgba(90,60,30,.26)" : i % 2 === 0 ? "rgba(60,100,85,.2)" : "rgba(140,50,30,.13)";
				g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
			}
		});
		g.strokeStyle = "rgba(70,48,24,.16)"; g.lineWidth = 0.6; g.beginPath();
		for (v = -180; v <= 180; v += step) { x = px(v); if (x > 0 && x < W) { g.moveTo(x, 0); g.lineTo(x, H); } }
		for (v = -60; v <= 80; v += step) { y = py(v); if (y > 0 && y < H) { g.moveTo(0, y); g.lineTo(W, y); } }
		g.stroke();
		/* the coast: engraver's water lines, then the land over them */
		var s = view.k / 50, p = new Path2D(), m = new DOMMatrix([s, 0, 0, s, W / 2 - view.x * view.k, H / 2 + view.y * view.k]);
		p.addPath(coastPath, m);
		g.lineJoin = "round";
		var f = clamp(view.k / 8, 0.6, 1.5);
		g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
		var pd = new Path2D(); pd.addPath(p, new DOMMatrix([DPR, 0, 0, DPR, 0, 0]));
		if (hatch.setTransform) { hatch.setTransform(new DOMMatrix().translate(0, Math.round((H / 2 + view.y * view.k) * DPR) % Math.round(3 * DPR))); }
		g.strokeStyle = hatch; g.globalAlpha = 0.2; g.lineWidth = 30 * f * DPR; g.stroke(pd);
		g.globalAlpha = 0.3; g.lineWidth = 17 * f * DPR; g.stroke(pd);
		g.globalAlpha = 0.42; g.lineWidth = 8 * f * DPR; g.stroke(pd);
		g.restore();
		g.fillStyle = LAND; g.fill(p, "evenodd");
		g.save(); g.clip(p, "evenodd"); g.strokeStyle = "rgba(120,74,28,.17)"; g.lineWidth = 12 * f; g.stroke(p); g.lineWidth = 5 * f; g.stroke(p); g.restore();
		g.strokeStyle = "#3d2b19"; g.lineWidth = clamp(view.k / 14, 0.7, 1.4); g.stroke(p);
		ROSES.forEach(function (r) { if (r[2]) { x = px(r[1]); y = py(r[0]); if (x > -80 && x < W + 80) { rose(g, x, y, clamp(view.k * 5.4, 20, 64)); } } });
		NAMES.forEach(function (n) {
			var size = n[3] * view.k; if (view.k < n[4] || view.k > n[5]) { return; }
			size = clamp(size, 9.5, 30); if (n[3] * view.k < 7) { return; }
			x = px(n[2]); y = py(n[1]);
			/* a name the edge would cut in half is left off */
			var half = n[0].length * size * (n[6] ? 0.64 : 0.56); if (x - half < 10 || x + half > W - 10) { return; }
			spaced(g, n[0], x, y, size, size * (n[6] ? 0.42 : 0.3), n[6] ? "rgba(58,74,72,.72)" : "rgba(84,56,26,.62)");
		});
		g.fillStyle = grain; g.fillRect(0, 0, W, H);
		var sh = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
		sh.addColorStop(0, "rgba(90,55,20,0)"); sh.addColorStop(1, "rgba(90,55,20,.22)"); g.fillStyle = sh; g.fillRect(0, 0, W, H);
		frame(g, step);
	}
	/* The degree scale round the edge, as on a printed sea chart. */
	function frame(g, step) {
		var B = W < 600 ? 13 : 16, v, a, b, small = step / 2, n, lab;
		g.fillStyle = "#eadcbc"; g.fillRect(0, 0, W, B); g.fillRect(0, H - B, W, B); g.fillRect(0, 0, B, H); g.fillRect(W - B, 0, B, H);
		g.fillStyle = INK;
		for (n = Math.floor((view.x - W / 2 / view.k) / small), v = n * small; px(v) < W; n++, v = n * small) {
			if (n % 2 === 0) { a = clamp(px(v), B, W - B); b = clamp(px(v + small), B, W - B); g.fillRect(a, B - 3, b - a, 3); g.fillRect(a, H - B, b - a, 3); }
		}
		var lo = unmerc(view.y - H / 2 / view.k);
		for (n = Math.floor(lo / small), v = n * small; v < 85 && py(v) > 0; n++, v = n * small) {
			if (n % 2 === 0) { a = clamp(py(v + small), B, H - B); b = clamp(py(v), B, H - B); g.fillRect(B - 3, a, 3, b - a); g.fillRect(W - B, a, 3, b - a); }
		}
		g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(B + 0.5, B + 0.5, W - 2 * B - 1, H - 2 * B - 1); g.strokeRect(B - 3.5, B - 3.5, W - 2 * B + 7, H - 2 * B + 7);
		g.font = (B - 4) + "px " + FONT; g.textBaseline = "middle";
		var every = step; while (every * view.k < 46) { every += step; }
		g.textAlign = "center";
		for (v = Math.ceil((view.x - W / 2 / view.k) / every) * every; px(v) < W - B - 12; v += every) {
			if (px(v) > B + 12) { lab = Math.abs(v) + (v < 0 ? "\u00b0W" : v > 0 ? "\u00b0E" : "\u00b0"); g.fillText(lab, px(v), (B - 3) / 2 + 0.5); g.fillText(lab, px(v), H - (B - 3) / 2); }
		}
		for (v = Math.ceil(lo / every) * every; v < 85 && py(v) > B + 14; v += every) {
			if (py(v) < H - B - 14) {
				lab = Math.abs(v) + (v < 0 ? "\u00b0S" : v > 0 ? "\u00b0N" : "\u00b0");
				[(B - 3) / 2 + 0.5, W - (B - 3) / 2].forEach(function (X) { g.save(); g.translate(X, py(v)); g.rotate(-Math.PI / 2); g.fillText(lab, 0, 0); g.restore(); });
			}
		}
	}

	/* ---------- signs ---------- */
	function sign(g, kind, x, y, r, old) {
		g.save(); g.translate(x, y); g.scale(r / 10, r / 10); g.globalAlpha = old ? 0.5 : 1;
		g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fillStyle = "#f6ecd2"; g.fill(); g.lineWidth = 1.7; g.strokeStyle = RED; g.stroke();
		g.lineCap = g.lineJoin = "round"; g.lineWidth = 1.6; g.strokeStyle = g.fillStyle = kind === "slavery" || kind === "law" ? INK : RED;
		g.beginPath();
		if (kind === "battle") {
			[-1, 1].forEach(function (s) { g.moveTo(-5.4 * s, 5.4); g.lineTo(5 * s, -5.6); g.moveTo(-5.6 * s, 1.8); g.lineTo(-1.9 * s, 5.4); }); g.stroke();
		} else if (kind === "siege") {
			g.moveTo(-5.5, 5); g.lineTo(-5.5, -4); g.lineTo(-3, -4); g.lineTo(-3, -1.8); g.lineTo(-1.3, -1.8); g.lineTo(-1.3, -4); g.lineTo(1.3, -4); g.lineTo(1.3, -1.8); g.lineTo(3, -1.8); g.lineTo(3, -4); g.lineTo(5.5, -4); g.lineTo(5.5, 5); g.closePath(); g.fill();
		} else if (kind === "raid") {
			g.moveTo(0, -7); g.bezierCurveTo(1.5, -3, 5.6, -1, 4.6, 3); g.bezierCurveTo(4, 5.6, 1.8, 6.4, 0, 6.4); g.bezierCurveTo(-3, 6.4, -5.2, 4.2, -4.6, 1); g.bezierCurveTo(-4.2, -0.8, -3, -1.4, -2.6, -3); g.bezierCurveTo(-1.4, -2, -1.2, -1.2, -1, 0); g.bezierCurveTo(0, -2, 0.4, -4, 0, -7); g.fill();
		} else if (kind === "treasure") {
			g.arc(0, 0, 5.4, 0, 7); g.moveTo(0, -5.4); g.lineTo(0, 5.4); g.moveTo(-5.4, 0); g.lineTo(5.4, 0); g.stroke();
		} else if (kind === "disaster") {
			[-3.6, 0.2, 4].forEach(function (Y) { g.moveTo(-6, Y); g.quadraticCurveTo(-4, Y - 3.4, -2, Y); g.quadraticCurveTo(0, Y + 2.8, 2, Y); g.quadraticCurveTo(4, Y - 3.4, 6, Y); }); g.stroke();
		} else if (kind === "law") {
			g.rect(-4, -5.6, 8, 11.2); g.moveTo(-2, -2.6); g.lineTo(2, -2.6); g.moveTo(-2, 0); g.lineTo(2, 0); g.moveTo(-2, 2.6); g.lineTo(0.8, 2.6); g.stroke();
		} else if (kind === "slavery") {
			g.save(); g.rotate(-0.7); g.ellipse(-3, 0, 3.6, 2.3, 0, 0, 7); g.moveTo(6.6, 0); g.ellipse(3, 0, 3.6, 2.3, 0, 0, 7); g.stroke(); g.restore();
		} else { ship(g, 0, 1, 5.2, RED); }
		g.restore();
	}
	function ship(g, x, y, r, color) {
		g.save(); g.translate(x, y); g.scale(r / 10, r / 10); g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 1.2;
		g.beginPath(); g.moveTo(-11, 3.4); g.lineTo(-8.6, 3.4); g.lineTo(-8, 4.8); g.lineTo(8, 4.8); g.lineTo(12.5, 2.4); g.quadraticCurveTo(10.5, 9.6, 6.6, 10); g.lineTo(-7.6, 10); g.quadraticCurveTo(-10.4, 8, -11, 3.4); g.fill();
		g.beginPath(); g.moveTo(-4.4, 5); g.lineTo(-4.4, -10.5); g.moveTo(3.4, 5); g.lineTo(3.4, -12.5); g.stroke();
		g.beginPath(); g.moveTo(-8.8, 3); g.quadraticCurveTo(-5.4, -2.6, -8, -8.4); g.lineTo(-1.6, -8.4); g.quadraticCurveTo(0.2, -2.6, -1.4, 3); g.closePath(); g.fill();
		g.beginPath(); g.moveTo(-0.4, 3); g.quadraticCurveTo(2.6, -4, 0, -10.6); g.lineTo(7, -10.6); g.quadraticCurveTo(9.4, -4, 7.8, 3); g.closePath(); g.fill();
		g.restore();
	}
	function icon(kind, color) {
		var c = document.createElement("canvas"), d = 2, g; c.width = c.height = 26 * d; c.className = "ico"; c.setAttribute("aria-hidden", "true");
		g = c.getContext("2d"); g.scale(d, d);
		if (kind === "captain") { ship(g, 13, 13.5, 10, "#e3bf77"); } else if (kind === "port") { dot(g, 13, 13, 7, color, 1); } else { sign(g, kind, 13, 13, 11); }
		return c;
	}
	function dot(g, x, y, r, color, solid) {
		g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = solid ? color : SEA; g.fill(); g.lineWidth = 1.2; g.strokeStyle = INK; g.stroke();
	}

	/* ---------- what is where in a year ---------- */
	function period(p, y) { var i, r = null; for (i = 0; i < p.p.length; i++) { if (p.p[i][0] <= y) { r = p.p[i]; } } return r; }
	function portName(p, y) { var q = period(p, y); return (q && q[3]) || p.n; }
	function captainAt(c, y) {
		var r = c.r, i, t; if (y <= r[0][0]) { return r[0]; }
		for (i = 1; i < r.length; i++) { if (y <= r[i][0]) { t = (y - r[i - 1][0]) / ((r[i][0] - r[i - 1][0]) || 1); return [y, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t, r[i - 1][2] + (r[i][2] - r[i - 1][2]) * t]; } }
		return r[r.length - 1];
	}
	function inYear(y) {
		return {
			events: DATA.events.filter(function (e) { return e.y <= y && (e.y2 || e.y) >= y; }),
			past: DATA.events.filter(function (e) { var end = e.y2 || e.y; return end < y && end >= y - 2; }),
			captains: DATA.captains.filter(function (c) { return c.y1 <= y && c.y2 >= y; }),
			wars: DATA.wars.filter(function (w) { return w.y1 <= y && w.y2 >= y; }),
			changed: DATA.ports.filter(function (p) { return p.p.some(function (q, i) { return i > 0 && q[0] === y; }); })
		};
	}

	/* ---------- the living layer ---------- */
	function drawOver() {
		if (!DATA || !W) { return; }
		var g = ox, now = inYear(year), boxes = [], labels = [], B = W < 600 ? 13 : 16;
		g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, W, H);
		g.save(); g.beginPath(); g.rect(B, B, W - 2 * B, H - 2 * B); g.clip();
		spots = [];
		var on = function (x, y) { return x > -20 && x < W + 20 && y > -20 && y < H + 20; };
		var base = clamp(2.3 + view.k * 0.09, 2.6, 6.5);

		DATA.ports.forEach(function (p) {
			var x = px(p.lo), y = py(p.la), q = period(p, year), hot = now.changed.indexOf(p) >= 0, sel = chosen === p, r;
			if (!on(x, y)) { return; }
			var empty = !q || q[1] === "none";
			r = base * (p.r === 1 ? 1.15 : p.r === 3 ? 0.8 : 0.95) + (hot ? 1.4 : 0);
			if (hot || sel) { g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.strokeStyle = sel ? INK : RED; g.lineWidth = 1.6; g.stroke(); }
			dot(g, x, y, r, empty ? SEA : DATA.owners[q[1]].c, !empty);
			spots.push({ it: p, x: x, y: y, r: r, z: 1 });
			boxes.push([x - r, y - r, x + r, y + r]);
			var need = p.r === 1 ? 2.4 : p.r === 2 ? 11 : 20;
			if (sel || hot || hover === p || (view.k >= need && !empty)) {
				labels.push({ t: portName(p, year), x: x, y: y, r: r + 3, s: clamp(10.5 + view.k * 0.09, 12, 16), c: INK, p: sel ? 0 : hover === p ? 1 : hot ? 4 : 6 + p.r });
			}
		});
		now.captains.forEach(function (c) {
			var a = captainAt(c, year), i, x = px(a[2]), y = py(a[1]);
			g.strokeStyle = "rgba(140,36,23,.55)"; g.lineWidth = 1.3; g.setLineDash([2, 4]); g.beginPath();
			g.moveTo(px(c.r[0][2]), py(c.r[0][1])); for (i = 1; i < c.r.length && c.r[i][0] < year; i++) { g.lineTo(px(c.r[i][2]), py(c.r[i][1])); } if (year > c.r[0][0]) { g.lineTo(x, y); } g.stroke(); g.setLineDash([]);
		});
		var stack = {};
		now.captains.forEach(function (c) {
			var a = captainAt(c, year), x = px(a[2]) + 0, y = py(a[1]) - 13, key, n = 0;
			while (stack[key = Math.round((x + n * 26) / 24) + ":" + Math.round(y / 24)] && n < 6) { n++; }
			stack[key] = 1; x += n * 26; if (!on(x, y)) { return; }
			var r = W < 600 ? 10 : 11;
			if (chosen === c) { g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.fillStyle = "rgba(246,236,210,.8)"; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(); }
			g.save(); g.shadowColor = "rgba(246,236,210,.95)"; g.shadowBlur = 5 * DPR; ship(g, x, y, r, "#54180f"); ship(g, x, y, r, "#54180f"); g.restore();
			spots.push({ it: c, x: x, y: y, r: r, z: 3 }); boxes.push([x - r, y - r, x + r, y + r]);
			labels.push({ t: c.short || c.n, x: x, y: y, r: r + 3, s: W < 600 ? 13 : 14, c: "#54180f", p: chosen === c ? 0 : hover === c ? 1 : 3 });
		});
		var place = {};
		now.past.concat(now.events).forEach(function (e) {
			var old = now.events.indexOf(e) < 0, x = px(e.lo), y = py(e.la), r = old ? 7 : (W < 600 ? 11 : 12), n = 0, key;
			while (place[key = Math.round((x + n * 25) / 22) + ":" + Math.round(y / 22)] && n < 6) { n++; }
			place[key] = 1; x += n * 25; if (!on(x, y)) { return; }
			if (!old && year === e.y && !calm.matches) { g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.fillStyle = "rgba(140,36,23,.16)"; g.fill(); }
			if (chosen === e) { g.beginPath(); g.arc(x, y, r + 4.5, 0, 7); g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke(); }
			sign(g, e.k, x, y, r, old);
			spots.push({ it: e, x: x, y: y, r: r, z: old ? 0 : 4 }); boxes.push([x - r, y - r, x + r, y + r]);
			if (!old || hover === e || chosen === e) { labels.push({ t: e.short || e.n, x: x, y: y, r: r + 4, s: W < 600 ? 14 : 16, c: RED, p: chosen === e ? 0 : hover === e ? 1 : 2 }); }
		});
		/* Keep the lettering clear of the buttons that lie on the chart. */
		document.querySelectorAll(".seas button, .zoom button").forEach(function (b) { var r = b.getBoundingClientRect(), c = chart.getBoundingClientRect(); boxes.push([r.left - c.left - 3, r.top - c.top - 3, r.right - c.left + 3, r.bottom - c.top + 3]); });
		/* Lettering: the most important first; a name that finds no free water is left off (it is still in the list and under the pointer). */
		labels.sort(function (a, b) { return a.p - b.p; });
		var free = panel.hidden || W < 760 ? W - B : W - panel.offsetWidth - 22, topGuard = 0;
		labels.forEach(function (l) {
			g.font = l.s + "px " + FONT; var w = g.measureText(l.t).width, h = l.s * 0.92, i, j, ok, b, d = l.r + 2, tries;
			tries = [[l.x + d, l.y - h / 2], [l.x - d - w, l.y - h / 2], [l.x - w / 2, l.y - d - h], [l.x - w / 2, l.y + d], [l.x + d * 0.7, l.y - d - h * 0.6], [l.x - d * 0.7 - w, l.y - d - h * 0.6], [l.x + d * 0.7, l.y + d * 0.7], [l.x - d * 0.7 - w, l.y + d * 0.7]];
			if (l.p <= 2) { [22, 38, 54].forEach(function (o) { tries.push([l.x - w / 2, l.y - d - h - o], [l.x - w / 2, l.y + d + o]); }); }
			for (i = 0; i < tries.length; i++) {
				b = [tries[i][0] - 2, tries[i][1] - 1, tries[i][0] + w + 2, tries[i][1] + h + 1];
				if (l.p <= 2) { var sh = b[0] < B + 3 ? B + 3 - b[0] : b[2] > free ? free - b[2] : 0; if (i > 1) { b[0] += sh; b[2] += sh; } }
				ok = b[0] > B && b[2] < free + 1 && b[1] > B + topGuard && b[3] < H - B;
				for (j = 0; ok && j < boxes.length; j++) { if (b[0] < boxes[j][2] && b[2] > boxes[j][0] && b[1] < boxes[j][3] && b[3] > boxes[j][1]) { ok = false; } }
				if (ok) { break; }
			}
			if (!ok) { return; }
			boxes.push(b);
			g.textAlign = "left"; g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.strokeStyle = "rgba(240,227,198,.92)"; g.lineWidth = 3.6;
			g.strokeText(l.t, b[0] + 2, b[1] + h * 0.86); g.fillStyle = l.c; g.fillText(l.t, b[0] + 2, b[1] + h * 0.86);
		});
		g.restore();
	}
	function hit(x, y, touch) {
		var best = null, bd = 1e9;
		spots.forEach(function (s) { var d = Math.hypot(s.x - x, s.y - y), reach = Math.max(s.r + 4, touch ? 24 : 11); if (d < reach && d - s.z * 5 < bd) { bd = d - s.z * 5; best = s.it; } });
		return best;
	}

	/* ---------- the strip of wars and happenings over the slider ---------- */
	var lanes = null;
	function drawStrip() {
		var w = strip.clientWidth, h = strip.clientHeight; if (!w || !DATA) { return; }
		var g = sx; if (strip.width !== Math.round(w * DPR) || strip.height !== Math.round(h * DPR)) { strip.width = Math.round(w * DPR); strip.height = Math.round(h * DPR); } g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, w, h);
		var X = function (y) { return 12 + (w - 24) * (y - Y0) / (Y1 - Y0); };
		if (!lanes) { lanes = []; DATA.wars.slice().sort(function (a, b) { return a.y1 - b.y1; }).forEach(function (wr) { var i = 0; while (lanes[i] && lanes[i] > wr.y1 - 1) { i++; } lanes[i] = wr.y2; wr.lane = i; }); }
		var LH = Math.min(9, (h - 26) / lanes.length);
		g.font = "13px Georgia, serif"; g.textAlign = "center"; g.fillStyle = "#b7a885";
		for (var y = 1560; y <= 1860; y += w < 600 ? 50 : 20) { var yy = w < 600 && y > 1560 ? y - 10 : y; if (yy > 1860) { break; } g.fillRect(X(yy), h - 15, 1, 4); g.textAlign = yy === 1560 ? "left" : yy === 1860 ? "right" : "center"; g.fillText(yy, yy === 1560 ? 2 : yy === 1860 ? w - 2 : X(yy), h - 2); }
		DATA.wars.forEach(function (wr) { var cur = wr.y1 <= year && wr.y2 >= year; g.fillStyle = chosen === wr ? "#fff" : cur ? "#e3bf77" : "rgba(201,162,90,.34)"; g.fillRect(X(wr.y1), 1 + wr.lane * LH, Math.max(3, X(wr.y2) - X(wr.y1)), LH - 2); });
		DATA.events.forEach(function (e) { g.fillStyle = e.y === year ? "#fff" : "#d0694f"; g.fillRect(X(e.y) - 0.75, h - 24, 1.5, 7); });
		g.fillStyle = "rgba(255,255,255,.75)"; g.fillRect(X(year) - 0.5, 0, 1, h - 14);
	}

	/* ---------- words ---------- */
	function el(tag, cls, text) { var n = document.createElement(tag); if (cls) { n.className = cls; } if (text !== undefined) { n.textContent = text; } return n; }
	var KINDS = { battle: "Battle", siege: "Siege", raid: "Raid", treasure: "Treasure and prizes", disaster: "Disaster", law: "Treaty or law", slavery: "Slavery and resistance", voyage: "At sea" };
	function kindOf(it) { return it.p ? "port" : it.r ? "captain" : it.k ? "event" : "war"; }
	function span(a, b) { return a === b ? String(a) : a + " to " + b; }

	function openStory(it, move) {
		chosen = it; panel.textContent = ""; panel.hidden = false;
		var type = kindOf(it), head = el("div", "story-head"), x = el("button", "x", "\u00d7");
		x.type = "button"; x.setAttribute("aria-label", "Close this story"); x.onclick = function () { closeStory(true); };
		head.appendChild(el("p", "kick", type === "port" ? "Port" : type === "captain" ? it.who : type === "war" ? "War" : KINDS[it.k]));
		head.appendChild(x); panel.appendChild(head);
		var h = el("h2", "", type === "port" ? portName(it, year) : it.n); h.tabIndex = -1; h.id = "story-title"; panel.appendChild(h);
		if (type === "port") { var q = period(it, year); panel.appendChild(el("p", "when", "In " + year + ": " + (q[2]))); }
		else { panel.appendChild(el("p", "when", it.d || span(it.y1, it.y2))); }
		it.t.split("\n").forEach(function (t) { panel.appendChild(el("p", "", t)); });
		if (type === "port") {
			var ol = el("ol", "hands");
			it.p.forEach(function (q, i) {
				if (i && !q[4]) { return; }
				var li = el("li"), b = el("button", "yr", String(q[0])); b.type = "button"; b.setAttribute("aria-label", "Go to " + q[0]);
				/* the story is written anew for that year, so hand the focus on */
				b.onclick = function () { stop(); setYear(q[0], true); $("story-title").focus({ preventScroll: true }); };
				var sw = el("span", "sw"); sw.style.background = DATA.owners[q[1]].c;
				if (i) { li.appendChild(b); } else { li.appendChild(el("span", "yr", "In " + q[0])); }
				li.appendChild(sw); li.appendChild(el("span", "", (i ? q[4] : q[2] + (q[3] ? ", called " + q[3] : ""))));
				if (period(it, year) === q) { li.className = "now"; } ol.appendChild(li);
			});
			panel.appendChild(ol);
		}
		var src = el("p", "src", it.s.length > 1 ? "Sources: " : "Source: ");
		it.s.forEach(function (s, i) { if (i) { src.appendChild(document.createTextNode("; ")); } var a = el("a", "", s[0]); a.href = s[1]; a.target = "_blank"; a.rel = "noopener noreferrer"; src.appendChild(a); });
		panel.appendChild(src);
		var copy = el("button", "link", "Copy a link to this"); copy.type = "button";
		copy.onclick = function () { var done = function () { copy.textContent = "Link copied"; }; if (navigator.clipboard) { navigator.clipboard.writeText(location.href).then(done, function () { copy.textContent = "Copy the address of this page"; }); } else { copy.textContent = "Copy the address of this page"; } };
		panel.appendChild(copy); panel.scrollTop = 0;
		if (move) {
			if (type === "captain") { var a = captainAt(it, year); showPlace(a[1], a[2]); } else if (type !== "war") { showPlace(it.la, it.lo); }
		}
		redraw(); address();
	}
	function closeStory(focus) { chosen = null; panel.hidden = true; panel.textContent = ""; redraw(); address(); if (focus) { chart.focus({ preventScroll: true }); } }
	function pick(it, focus) {
		stop(); var t = kindOf(it), a = it.y1 || it.y, b = it.y2 || it.y;
		if (t !== "port" && (year < a || year > b)) { setYear(a, true); }
		openStory(it, true); if (focus) { $("story-title").focus({ preventScroll: W > 759 }); }
	}
	function rowButton(it, kind, main, sub, color) {
		var li = el("li"), b = el("button", "row"); b.type = "button"; b.appendChild(icon(kind, color));
		var s = el("span"); s.appendChild(el("b", "", main)); if (sub) { s.appendChild(el("i", "", sub)); } b.appendChild(s);
		b.onclick = function () { pick(it, true); if (W < 760) { app.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" }); } }; li.appendChild(b); return li;
	}
	function group(title, rows) { if (!rows.length) { return; } var d = el("div", "grp"); d.appendChild(el("h3", "", title)); var ul = el("ul"); rows.forEach(function (r) { ul.appendChild(r); }); d.appendChild(ul); listBox.appendChild(d); }
	function writeList() {
		var now = inYear(year); listBox.textContent = "";
		$("list-title").textContent = "In the year " + year;
		group("What happened", now.events.map(function (e) { return rowButton(e, e.k, e.n, e.d); }));
		group("Captains at sea", now.captains.map(function (c) { return rowButton(c, "captain", c.n, c.who); }));
		group("Ports that changed", now.changed.map(function (p) { var q = period(p, year); return rowButton(p, "port", portName(p, year), q[4] || q[2], DATA.owners[q[1]].c); }));
		if (now.wars.length) {
			var d = el("div", "grp"); d.appendChild(el("h3", "", "At war")); var ul = el("ul");
			now.wars.forEach(function (w) { var li = el("li"), b = el("button", "row war"); b.type = "button"; var s = el("span"); s.appendChild(el("b", "", w.n)); s.appendChild(el("i", "", span(w.y1, w.y2) + (w.y2 === year && w.y1 !== year ? ", ends this year" : w.y1 === year ? ", begins this year" : ""))); b.appendChild(s); b.onclick = function () { pick(w, true); }; li.appendChild(b); ul.appendChild(li); });
			d.appendChild(ul); listBox.appendChild(d);
		}
		if (!listBox.firstChild) { listBox.appendChild(el("p", "quiet", "A quiet year in this atlas. That means only that nothing here is dated to it.")); }
		var box = $("port-list"); box.textContent = "";
		DATA.ports.slice().sort(function (a, b) { return portName(a, year) < portName(b, year) ? -1 : 1; }).forEach(function (p) { var q = period(p, year); box.appendChild(rowButton(p, "port", portName(p, year), q[2], DATA.owners[q[1]].c)); });
		Object.keys(REGIONS).forEach(function (r) {
			if (r === "all") { return; } var R = REGIONS[r], n = now.events.filter(function (e) { return e.lo >= R[0] && e.lo <= R[2] && e.la >= R[1] && e.la <= R[3] && !(r === "atlantic" && (inside(e, "carib") || inside(e, "med"))); }).length;
			var b = document.querySelector('[data-region="' + r + '"] .n'); b.textContent = n || ""; b.hidden = !n;
		});
		var first = now.events.filter(function (e) { return e.y === year; });
		ticker.textContent = first.length ? first.map(function (e) { return e.short || e.n; }).join(" \u00b7 ") : now.changed.length ? now.changed.slice(0, 2).map(function (p) { return portName(p, year) + ": " + period(p, year)[2]; }).join(" \u00b7 ") : "";
		return now;
	}
	function inside(e, r) { var R = REGIONS[r]; return e.lo >= R[0] && e.lo <= R[2] && e.la >= R[1] && e.la <= R[3]; }

	/* ---------- time ---------- */
	var listTimer = 0, sayTimer = 0;
	function setYear(y, keep) {
		y = clamp(Math.round(y), Y0, Y1); if (y === year && DATA.drawn) { return; }
		year = y; DATA.drawn = 1; slider.value = y; slider.setAttribute("aria-valuetext", String(y)); yearOut.textContent = y;
		if (chosen && !keep) { var t = kindOf(chosen); if (t === "port") { openStory(chosen, false); } else if (year < (chosen.y1 || chosen.y) || year > (chosen.y2 || chosen.y)) { closeStory(false); } else { openStory(chosen, false); } }
		else if (chosen && kindOf(chosen) === "port") { openStory(chosen, false); }
		redraw(); clearTimeout(listTimer);
		if (playing) { writeList(); } else { listTimer = setTimeout(writeList, 120); }
		clearTimeout(sayTimer);
		if (!playing) { sayTimer = setTimeout(function () { var n = inYear(year); live.textContent = year + ". " + (n.events.length ? n.events.map(function (e) { return e.n; }).join(". ") : "No dated event."); }, 700); }
		address();
	}
	function nextEvent(dir) {
		stop(); var list = DATA.events.filter(function (e) { return dir > 0 ? e.y > year : e.y < year; });
		if (!list.length) { return; }
		var y = dir > 0 ? list[0].y : list[list.length - 1].y; setYear(y, true); openStory(DATA.events.filter(function (e) { return e.y === y; })[0], true);
	}
	function tick() {
		if (!playing) { return; }
		if (year >= Y1) { stop(); return; }
		setYear(year + 1); var ev = DATA.events.filter(function (e) { return e.y === year; });
		if (ev.length) { var e = ev[0], x = px(e.lo), y = py(e.la); if (x < 40 || x > W - 40 || y < 40 || y > H - 40) { markRegion(""); glideTo({ x: e.lo, y: merc(e.la), k: view.k }); } }
		playTimer = setTimeout(tick, ev.length ? 1700 + 700 * (ev.length - 1) : 330);
	}
	function play() { if (year >= Y1) { setYear(Y0); } if (chosen) { closeStory(false); } playing = true; playBtn.textContent = "Pause"; playBtn.setAttribute("aria-pressed", "true"); app.classList.add("playing"); playTimer = setTimeout(tick, 250); }
	function stop() { if (!playing) { return; } playing = false; clearTimeout(playTimer); playBtn.textContent = "Play"; playBtn.setAttribute("aria-pressed", "false"); app.classList.remove("playing"); address(); }

	/* The address holds the year and the chosen thing, nothing else. */
	var ownHash = "", addrTimer = 0;
	function address() {
		if (playing) { return; }
		clearTimeout(addrTimer); addrTimer = setTimeout(function () { ownHash = "#" + year + (chosen ? "/" + chosen.id : ""); if (location.hash !== ownHash) { try { history.replaceState(null, "", ownHash); } catch (e) { /* opened as a file */ } } }, 120);
	}
	function fromAddress() {
		var m = /^#(\d{4})(?:\/([a-z0-9-]{1,60}))?$/.exec(location.hash); if (!m) { return false; }
		setYear(+m[1], true); var it = m[2] && byId.hasOwnProperty(m[2]) ? byId[m[2]] : null;
		if (it) { openStory(it, false); if (kindOf(it) !== "war") { var a = kindOf(it) === "captain" ? captainAt(it, year) : [0, it.la, it.lo]; markRegion(""); view.k = Math.max(view.k, 9); showPlace(a[1], a[2], true); drawBase(); drawOver(); } }
		return true;
	}

	/* ---------- hands on the chart ---------- */
	function wire() {
		var pts = {}, moved = 0, last = null, count = function () { return Object.keys(pts).length; };
		var at = function (e) { var r = chart.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
		over.addEventListener("pointerdown", function (e) { if (e.button) { return; } cancelAnimationFrame(glide); over.setPointerCapture(e.pointerId); pts[e.pointerId] = at(e); if (count() === 1) { moved = 0; } last = null; });
		over.addEventListener("pointermove", function (e) {
			var p = at(e);
			if (!pts[e.pointerId]) { var h = hit(p.x, p.y); if (h !== hover) { hover = h; over.style.cursor = h ? "pointer" : ""; redraw(); } return; }
			var ids = Object.keys(pts);
			if (ids.length === 1) {
				var o = pts[e.pointerId]; moved += Math.abs(p.x - o.x) + Math.abs(p.y - o.y);
				if (moved > 6) { markRegion(""); setView({ x: view.x - (p.x - o.x) / view.k, y: view.y + (p.y - o.y) / view.k, k: view.k }); }
				pts[e.pointerId] = p;
			} else {
				moved = 99; pts[e.pointerId] = p; var a = pts[ids[0]], b = pts[ids[1]], c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
				if (last) { view.x -= (c.x - last.x) / view.k; view.y += (c.y - last.y) / view.k; zoomAt(c.d / last.d, c.x, c.y); markRegion(""); } last = c;
			}
		});
		var up = function (e) { if (!pts[e.pointerId]) { return; } var p = at(e), one = count() === 1; delete pts[e.pointerId]; last = null; if (e.type === "pointerup" && one && moved <= 6) { var h = hit(p.x, p.y, e.pointerType !== "mouse"); if (h) { pick(h, false); } else if (chosen) { closeStory(false); } } };
		over.addEventListener("pointerup", up); over.addEventListener("pointercancel", up);
		over.addEventListener("pointerleave", function () { if (hover) { hover = null; drawOver(); } });
		over.addEventListener("dblclick", function (e) { var p = at(e); zoomAt(1.7, p.x, p.y); markRegion(""); });
		/* Plain wheel scrolls the page as everywhere else; Ctrl (or a trackpad pinch) zooms the chart. */
		chart.addEventListener("wheel", function (e) { if (!e.ctrlKey && !e.metaKey) { return; } e.preventDefault(); var p = at(e); zoomAt(Math.exp(-e.deltaY * 0.006), p.x, p.y); markRegion(""); }, { passive: false });
		chart.addEventListener("keydown", function (e) {
			if (e.target !== chart || e.ctrlKey || e.metaKey || e.altKey) { return; }
			var s = 70 / view.k, k = e.key;
			if (k === "ArrowLeft") { view.x -= s; } else if (k === "ArrowRight") { view.x += s; } else if (k === "ArrowUp") { view.y += s; } else if (k === "ArrowDown") { view.y -= s; }
			else if (k === "+" || k === "=") { zoomAt(1.35, W / 2, H / 2); } else if (k === "-") { zoomAt(1 / 1.35, W / 2, H / 2); } else if (k === "0") { setRegion("all"); } else { return; }
			e.preventDefault(); if (k !== "0") { markRegion(""); setView(view); }
		});
		document.addEventListener("keydown", function (e) {
			var tag = e.target.tagName; if (e.ctrlKey || e.metaKey || e.altKey) { return; }
			if (e.key === "Escape" && chosen) { closeStory(true); return; }
			if (tag === "INPUT" || tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || !app.contains(e.target)) { return; }
			if (e.key === " ") { e.preventDefault(); if (playing) { stop(); } else { play(); } } else if (e.key === "," || e.key === "<") { stop(); setYear(year - 1); } else if (e.key === "." || e.key === ">") { stop(); setYear(year + 1); }
		});
		slider.addEventListener("input", function () { stop(); setYear(+slider.value); });
		strip.addEventListener("click", function (e) { var r = strip.getBoundingClientRect(); stop(); setYear(Y0 + (e.clientX - r.left - 12) / (r.width - 24) * (Y1 - Y0)); });
		playBtn.onclick = function () { if (playing) { stop(); } else { play(); } };
		$("y-back").onclick = function () { stop(); setYear(year - 1); }; $("y-on").onclick = function () { stop(); setYear(year + 1); };
		$("e-back").onclick = function () { nextEvent(-1); }; $("e-on").onclick = function () { nextEvent(1); };
		$("z-in").onclick = function () { markRegion(""); glideTo({ x: view.x, y: view.y, k: view.k * 1.7 }); }; $("z-out").onclick = function () { markRegion(""); glideTo({ x: view.x, y: view.y, k: view.k / 1.7 }); };
		document.querySelectorAll("[data-region]").forEach(function (b) { b.onclick = function () { setRegion(b.dataset.region); }; });
		window.addEventListener("hashchange", function () { if (location.hash !== ownHash) { stop(); fromAddress(); } });
		document.addEventListener("visibilitychange", function () { if (document.hidden) { stop(); } });
		if (window.ResizeObserver) { new ResizeObserver(size).observe(chart); } else { window.addEventListener("resize", size); }
	}
	function size() {
		var w = chart.clientWidth, h = chart.clientHeight; if (!w || (w === W && h === H)) { return; }
		var first = !W; W = w; H = h; DPR = Math.min(window.devicePixelRatio || 1, 2);
		[base, over].forEach(function (c) { c.width = W * DPR; c.height = H * DPR; }); tiles();
		if (first) { var r = W < 700 ? "carib" : "all"; markRegion(r); view = limit(fit(REGIONS[r])); }
		view = limit(view); drawBase(); drawOver(); drawStrip();
	}

	function legend() {
		var o = $("legend-owners"), k = $("legend-signs");
		Object.keys(DATA.owners).forEach(function (n) { if (n === "none") { return; } var li = el("li"), s = el("span", "sw"); s.style.background = DATA.owners[n].c; li.appendChild(s); li.appendChild(document.createTextNode(DATA.owners[n].n)); o.appendChild(li); });
		var c = el("li"); c.appendChild(icon("captain")); c.appendChild(document.createTextNode("Captain")); k.appendChild(c);
		Object.keys(KINDS).forEach(function (n) { if (!DATA.events.some(function (e) { return e.k === n; })) { return; } var li = el("li"); li.appendChild(icon(n)); li.appendChild(document.createTextNode(KINDS[n])); k.appendChild(li); });
	}

	var json = function (u) { return fetch(u).then(function (r) { if (!r.ok) { throw new Error(u); } return r.json(); }); };
	app.hidden = false; document.documentElement.classList.add("atlas-on");
	Promise.all([json("data/atlas.json"), json("data/coast.json"), document.fonts && document.fonts.load ? document.fonts.load("16px " + FONT).catch(function () {}) : null]).then(function (r) {
		DATA = r[0]; COAST = r[1];
		DATA.events.sort(function (a, b) { return a.y - b.y; });
		["ports", "events", "captains", "wars"].forEach(function (g) { DATA[g].forEach(function (i) { byId[i.id] = i; }); });
		buildCoast(); legend(); size(); wire();
		if (!fromAddress()) { setYear(year); }
		$("loading").hidden = true;
	}).catch(function () {
		app.hidden = true; $("no-chart").hidden = false; document.querySelectorAll("#almanac details").forEach(function (d) { d.open = true; });
	});
})();
