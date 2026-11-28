/*
 * AirVane Business — frontend logic.
 * Talks to the real backend (Cloudflare Pages Functions + D1) over same-origin
 * /api/* endpoints. No demo data. Admin calls carry an X-Admin-Token the admin
 * enters once per session.
 */
(function () {
  'use strict';

  var AVB = (window.AVB = window.AVB || {});

  // Set this to your Cloudflare Turnstile site key to enable bot protection on
  // the registration form (also set TURNSTILE_SECRET in the backend environment).
  AVB.TURNSTILE_SITEKEY = '';

  // Backend base URL. Empty = PREVIEW MODE (no live backend; the site runs but
  // does not save). When the API worker is deployed, set this to its origin,
  // e.g. 'https://biz-api.airvane.space'.
  AVB.API_BASE = '';
  AVB.hasBackend = function () { return !!AVB.API_BASE; };

  /* ---------- reference data (kept in sync with functions/_lib.js) ---------- */
  AVB.CATEGORIES = [
    'Clothing & Apparel', 'Footwear', 'Bags & Accessories', 'Jewellery',
    'Beauty & Personal Care', 'Home & Living', 'Kids & Baby', 'Electronics',
    'Handicraft & Art', 'Other'
  ];
  AVB.STATES = [
    'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
    'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
    'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
    'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
    'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman & Nicobar Islands',
    'Chandigarh', 'Dadra & Nagar Haveli and Daman & Diu', 'Delhi',
    'Jammu & Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
  ];

  /* ---------- client-side validators (server re-validates everything) ---------- */
  AVB.valid = {
    name: function (v) { return !!v && v.trim().length >= 2; },
    email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((v || '').trim()); },
    mobile: function (v) {
      var d = (v || '').replace(/[\s\-()]/g, '').replace(/^(\+?91|0)/, '');
      return /^[6-9]\d{9}$/.test(d);
    },
    pin: function (v) { return /^[1-9]\d{5}$/.test((v || '').trim()); },
    required: function (v) { return !!v && v.trim().length > 0; },
    desc: function (v) { return !!v && v.trim().length >= 10; }
  };
  AVB.normMobile = function (v) { return (v || '').replace(/[\s\-()]/g, '').replace(/^(\+?91|0)/, ''); };

  /* ---------- logo (type + size + downscale) ---------- */
  AVB.LOGO_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  AVB.LOGO_MAX = 2 * 1024 * 1024;
  AVB.checkLogo = function (file) {
    if (!file) return 'Please upload your shop logo.';
    var t = (file.type || '').toLowerCase();
    if (AVB.LOGO_TYPES.indexOf(t) === -1) return 'Use a PNG, JPG or WEBP image.';
    if (file.size > AVB.LOGO_MAX) return 'Image is too large (max 2 MB).';
    return '';
  };
  AVB.processLogo = function (file) {
    return new Promise(function (resolve, reject) {
      var err = AVB.checkLogo(file);
      if (err) { reject(new Error(err)); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var max = 220;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var cw = Math.max(1, Math.round(img.width * scale));
          var ch = Math.max(1, Math.round(img.height * scale));
          var cv = document.createElement('canvas');
          cv.width = cw; cv.height = ch;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          URL.revokeObjectURL(url);
          resolve({ dataUrl: cv.toDataURL('image/jpeg', 0.82), name: file.name, size: file.size });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read the image.')); };
      img.src = url;
    });
  };

  /* ---------- formatting ---------- */
  AVB.escape = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ---------- low-level request helper ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'accept': 'application/json' };
    if (opts.body != null) headers['content-type'] = 'application/json';
    return fetch(AVB.API_BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin'
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
        return { status: res.status, ok: res.ok, data: data };
      });
    });
  }
  function apiError(code, message, extra) {
    var e = new Error(message || code);
    e.code = code;
    if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
    return e;
  }

  /* =====================================================================
   * API — business registration (POST /api/business/register).
   * ===================================================================== */
  AVB.BusinessAPI = {
    submitRegistration: function (data) {
      if (!AVB.API_BASE) return Promise.reject(apiError('preview', 'Online registration is opening soon — your details were not submitted yet.'));
      var payload = Object.assign({ company: '' }, data); // company = honeypot
      if (AVB._turnstileToken) payload.turnstileToken = AVB._turnstileToken;
      return api('/api/business/register', { method: 'POST', body: payload }).then(function (r) {
        if (r.status === 201 || r.status === 200) return r.data;
        if (r.status === 422) throw apiError('validation', 'Please check the highlighted fields.', { fields: (r.data && r.data.fields) || {} });
        if (r.status === 429) throw apiError('rate_limited', 'Too many submissions from your network. Please try again later.');
        if (r.status === 400 && r.data && r.data.error === 'captcha_failed') throw apiError('captcha', 'Bot check failed. Please reload and try again.');
        if (r.status === 503) throw apiError('not_configured', 'The service is not fully set up yet. Please try again later.');
        throw apiError('server', 'We could not submit your application. Please try again.');
      });
    }
  };

  /* ---------- Turnstile (loads only if a site key is set) ---------- */
  AVB._turnstileToken = '';
  AVB.initTurnstile = function (mountSelector) {
    if (!AVB.TURNSTILE_SITEKEY) return;
    var mount = document.querySelector(mountSelector);
    if (!mount) return;
    mount.hidden = false;
    window.__avbTs = function (token) { AVB._turnstileToken = token; };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    s.async = true; s.defer = true;
    document.head.appendChild(s);
    mount.innerHTML = '<div class="cf-turnstile" data-sitekey="' + AVB.escape(AVB.TURNSTILE_SITEKEY) + '" data-callback="__avbTs"></div>';
  };

  /* ---------- toast ---------- */
  AVB.toast = function (msg) {
    var t = document.getElementById('avbToast');
    if (!t) { t = document.createElement('div'); t.id = 'avbToast'; t.className = 'toast'; document.body.appendChild(t); }
    t.innerHTML = '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg><span></span>';
    t.querySelector('span').textContent = msg;
    t.classList.add('show');
    clearTimeout(AVB._tt);
    AVB._tt = setTimeout(function () { t.classList.remove('show'); }, 2600);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var y = document.querySelector('[data-year]');
    if (y) y.textContent = new Date().getFullYear();
  });
})();
