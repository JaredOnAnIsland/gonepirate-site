/* Gone Pirate: click-to-enlarge gallery. No libraries, no tracking. Without JS the thumbnails simply open the picture. */
(function () {
	var links = Array.prototype.slice.call(document.querySelectorAll("[data-lightbox] a"));
	if (!links.length || typeof HTMLDialogElement === "undefined") { return; }

	var dlg = document.createElement("dialog");
	dlg.className = "lightbox";
	dlg.setAttribute("aria-label", "Screenshot viewer");
	dlg.innerHTML =
		'<div class="lb-inner"><img alt=""><p class="lb-cap"></p></div>' +
		'<button type="button" class="lb-btn lb-close" aria-label="Close">Close</button>' +
		'<button type="button" class="lb-btn lb-prev" aria-label="Previous picture">&larr;</button>' +
		'<button type="button" class="lb-btn lb-next" aria-label="Next picture">&rarr;</button>';
	document.body.appendChild(dlg);

	var img = dlg.querySelector("img");
	var cap = dlg.querySelector(".lb-cap");
	var idx = 0;
	var opener = null;

	function show(i) {
		idx = (i + links.length) % links.length;
		var a = links[idx];
		var t = a.querySelector("img");
		img.src = a.getAttribute("href");
		img.alt = t ? t.alt : "";
		cap.textContent = t ? t.alt : "";
	}
	function open(i, from) {
		opener = from;
		show(i);
		if (!dlg.open) { dlg.showModal(); }
		dlg.querySelector(".lb-close").focus();
	}
	links.forEach(function (a, i) {
		a.addEventListener("click", function (e) { e.preventDefault(); open(i, a); });
	});
	dlg.querySelector(".lb-close").addEventListener("click", function () { dlg.close(); });
	dlg.querySelector(".lb-prev").addEventListener("click", function () { show(idx - 1); });
	dlg.querySelector(".lb-next").addEventListener("click", function () { show(idx + 1); });
	dlg.addEventListener("click", function (e) { if (e.target === dlg) { dlg.close(); } });
	dlg.addEventListener("keydown", function (e) {
		if (e.key === "ArrowLeft") { show(idx - 1); }
		else if (e.key === "ArrowRight") { show(idx + 1); }
	});
	dlg.addEventListener("close", function () { if (opener) { opener.focus(); } });
})();
