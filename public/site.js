document.addEventListener('DOMContentLoaded', function () {
  // Phone menu
  var top = document.querySelector('.top'), btn = document.querySelector('.menu-btn');
  if (btn) btn.addEventListener('click', function () {
    var open = top.classList.toggle('open');
    btn.setAttribute('aria-expanded', open);
    btn.textContent = open ? 'Close' : 'Menu';
  });
  // Photo viewer for galleries: tap a photo, then swipe, use arrows, or press Esc
  var links = [].slice.call(document.querySelectorAll('.gallery a'));
  if (!links.length || !window.HTMLDialogElement) return;
  var d = document.createElement('dialog');
  d.className = 'lb';
  d.setAttribute('aria-label', 'Photo viewer');
  d.innerHTML = '<img alt=""><button class="pv" aria-label="Previous photo">&#8249;</button>' +
    '<button class="nx" aria-label="Next photo">&#8250;</button><button class="x" aria-label="Close">&times;</button><p class="ct"></p>';
  document.body.appendChild(d);
  var im = d.querySelector('img'), ct = d.querySelector('.ct'), i = 0;
  function show(n) {
    i = (n + links.length) % links.length;
    var a = links[i], t = a.querySelector('img');
    im.src = a.href; im.alt = t ? t.alt : '';
    ct.textContent = (i + 1) + ' / ' + links.length;
    var nx = new Image(); nx.src = links[(i + 1) % links.length].href;
  }
  links.forEach(function (a, n) {
    a.addEventListener('click', function (e) { e.preventDefault(); show(n); d.showModal(); });
  });
  d.querySelector('.pv').onclick = function () { show(i - 1); };
  d.querySelector('.nx').onclick = function () { show(i + 1); };
  d.querySelector('.x').onclick = function () { d.close(); };
  d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  d.addEventListener('close', function () { im.removeAttribute('src'); links[i].focus(); });
  d.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') show(i - 1);
    if (e.key === 'ArrowRight') show(i + 1);
  });
  var x0 = null;
  d.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  d.addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1));
  });
});
