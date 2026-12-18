// TAM story pages (public/stories/<name>/): reveal on scroll, a photo lightbox and the
// audio player. On the artist's microverse the page sits in a frame that grows to its full
// height (public/js/stage-story.js), so it reads as one page with no scrolling box; links
// marked data-pledge then go to the pledge box on that page.
(function () {
  var embedded = false;
  try { embedded = window.self !== window.top && window.parent.document && true; } catch (e) { embedded = false; }
  if (embedded) document.documentElement.classList.add('embedded');

  document.querySelectorAll('[data-pledge]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!embedded) return;
      var box = window.parent.document.getElementById('pledge');
      if (box) { e.preventDefault(); box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  });

  // reveal on scroll (everything shows at once on the microverse)
  if (!embedded && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { threshold: 0.12 });
    document.querySelectorAll('.rv').forEach(function (el) { io.observe(el); });
  } else document.querySelectorAll('.rv').forEach(function (el) { el.classList.add('in'); });

  // lightbox: on the microverse it opens over the part of the page in view
  var lb = document.getElementById('lb');
  if (lb) {
    var lbi = lb.querySelector('img');
    document.querySelectorAll('.gal img').forEach(function (im) {
      im.onclick = function () {
        lbi.src = im.src; lbi.alt = im.alt;
        if (embedded && window.frameElement) {
          var top = Math.max(0, -window.frameElement.getBoundingClientRect().top);
          lb.style.top = top + 'px'; lb.style.height = window.parent.innerHeight + 'px';
        }
        lb.classList.add('open');
      };
    });
    lb.onclick = function () { lb.classList.remove('open'); };
  }

  // the player: one recording, or a list of tracks (buttons with data-src)
  var a = document.getElementById('audio');
  if (!a) return;
  var btn = document.getElementById('play'), icon = document.getElementById('icon'), disc = document.getElementById('disc'),
    fill = document.getElementById('fill'), bar = document.getElementById('bar'), cur = document.getElementById('cur'), dur = document.getElementById('dur'),
    title = document.getElementById('track-title'), cv = document.getElementById('ring'), g = cv.getContext('2d'), an = null, data = null;
  var trks = [].slice.call(document.querySelectorAll('.trk[data-src]'));
  function t(s) { s = Math.floor(s || 0); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function set(p) {
    icon.innerHTML = p ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M7 4l14 8-14 8z"/>';
    disc.classList.toggle('spinning', p); btn.setAttribute('aria-label', p ? 'Pause' : 'Play');
  }
  function wire() {
    if (an !== null) return;
    try {
      var C = window.AudioContext || window.webkitAudioContext, ctx = new C(), src = ctx.createMediaElementSource(a);
      an = ctx.createAnalyser(); an.fftSize = 256; src.connect(an); an.connect(ctx.destination); data = new Uint8Array(an.frequencyBinCount); a._ctx = ctx;
    } catch (e) { an = false; }
  }
  function play() { wire(); if (a._ctx && a._ctx.state === 'suspended') a._ctx.resume(); a.play(); set(true); }
  a.addEventListener('loadedmetadata', function () { dur.textContent = t(a.duration); });
  a.addEventListener('timeupdate', function () { cur.textContent = t(a.currentTime); fill.style.width = (a.duration ? a.currentTime / a.duration * 100 : 0) + '%'; });
  a.addEventListener('ended', function () {
    var i = trks.findIndex(function (b) { return b.classList.contains('on'); });
    if (i >= 0 && i < trks.length - 1) trks[i + 1].click(); else set(false);
  });
  bar.onclick = function (e) { var r = bar.getBoundingClientRect(); if (a.duration) a.currentTime = (e.clientX - r.left) / r.width * a.duration; };
  btn.onclick = function () { if (a.paused) play(); else { a.pause(); set(false); } };
  trks.forEach(function (b) {
    b.onclick = function () {
      trks.forEach(function (x) { x.classList.toggle('on', x === b); });
      a.src = b.getAttribute('data-src'); if (title) title.textContent = b.querySelector('.tt').textContent; play();
    };
  });
  function draw() {
    var d = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * d) { cv.width = w * d; cv.height = h * d; }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    var cx = w / 2, cy = h / 2, r0 = w * 0.31, n = 96;
    if (an && data) an.getByteFrequencyData(data);
    for (var i = 0; i < n; i++) {
      var v = data && !a.paused ? data[Math.floor(i / n * data.length * 0.7)] / 255 : 0.06 + 0.04 * Math.sin(Date.now() / 700 + i / 4);
      var ang = i / n * Math.PI * 2 - Math.PI / 2, len = 6 + v * w * 0.16;
      g.strokeStyle = i % 2 ? 'rgba(217,138,114,.85)' : 'rgba(232,202,108,.8)'; g.lineWidth = 2.2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); g.lineTo(cx + Math.cos(ang) * (r0 + len), cy + Math.sin(ang) * (r0 + len)); g.stroke();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();
