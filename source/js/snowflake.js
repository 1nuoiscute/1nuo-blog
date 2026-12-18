(function () {
  'use strict';

  var isMobile = /phone|pad|pod|iPhone|iPod|ios|iPad|Android|Mobile|BlackBerry|IEMobile|MQQBrowser|JUC|Fennec|wOSBrowser|BrowserNG|WebOS|Symbian|Windows Phone/i.test(navigator.userAgent);
  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (isMobile || prefersReduced) return;

  var snowCanvas = document.createElement('canvas');
  snowCanvas.id = 'snow';
  snowCanvas.setAttribute('aria-hidden', 'true');
  snowCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1;pointer-events:none';
  document.body.appendChild(snowCanvas);

  var ctx = snowCanvas.getContext('2d');
  if (!ctx) return;

  var flakeCount = 24;
  var minDist = 140;
  var pointerX = -200;
  var pointerY = -200;
  var flakes = [];
  var rafId = 0;

  function resize() {
    snowCanvas.width = window.innerWidth;
    snowCanvas.height = window.innerHeight;
  }

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function resetFlake(flake, randomY) {
    flake.x = Math.random() * snowCanvas.width;
    flake.y = randomY ? Math.random() * snowCanvas.height : -6;
    flake.size = 1.2 + Math.random() * 1.6;
    flake.speed = 0.35 + Math.random() * 0.55;
    flake.velX = 0;
    flake.velY = flake.speed;
    flake.step = Math.random() * Math.PI * 2;
    flake.stepSize = 0.01 + Math.random() * 0.015;
    flake.baseOpacity = 0.14 + Math.random() * 0.18;
  }

  resize();
  for (var i = 0; i < flakeCount; i++) {
    var flake = {};
    resetFlake(flake, true);
    flakes.push(flake);
  }

  function draw() {
    if (document.hidden || document.body.classList.contains('nuo-reading-mode')) {
      rafId = 0;
      return;
    }

    ctx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
    var dark = isDark();
    var rgb = dark ? '244, 196, 220' : '255, 255, 255';
    var opacityScale = dark ? 0.42 : 0.9;

    for (var j = 0; j < flakeCount; j++) {
      var f = flakes[j];
      var dx = pointerX - f.x;
      var dy = pointerY - f.y;
      var dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 0 && dist < minDist) {
        var force = minDist / (dist * dist) * 0.45;
        f.velX -= force * (dx / dist);
        f.velY -= force * (dy / dist);
      } else {
        f.velX *= 0.98;
        if (f.velY < f.speed && f.speed - f.velY > 0.01) {
          f.velY += 0.01 * (f.speed - f.velY);
        }
        f.step += f.stepSize;
        f.velX += Math.cos(f.step) * 0.04;
      }

      f.x += f.velX;
      f.y += f.velY;

      if (f.y > snowCanvas.height + 6 || f.x < -10 || f.x > snowCanvas.width + 10) {
        resetFlake(f, false);
      }

      ctx.fillStyle = 'rgba(' + rgb + ', ' + (f.baseOpacity * opacityScale).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = window.requestAnimationFrame(draw);
  }

  function ensureRunning() {
    if (!rafId && !document.hidden) {
      rafId = window.requestAnimationFrame(draw);
    }
  }

  document.addEventListener('mousemove', function (event) {
    pointerX = event.clientX;
    pointerY = event.clientY;
  }, { passive: true });

  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) ensureRunning();
  });

  if (window.MutationObserver) {
    new MutationObserver(function () {
      if (!document.body.classList.contains('nuo-reading-mode')) ensureRunning();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  ensureRunning();
})();
