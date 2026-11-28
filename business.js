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
  AVB.fmtDate = function (iso) {
    try { return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (e) { return ''; }
  };
  AVB.escape = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  AVB.initials = function (name) {
    var p = (name || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p[0][0] + (p[1] ? p[1][0] : '')).toUpperCase();
  };

  /* ---------- admin token (per-session) ---------- */
  var TOKEN_KEY = 'airvane_biz_admin_token';
  AVB.admin = {
    get: function () { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    set: function (t) { try { sessionStorage.setItem(TOKEN_KEY, t); } catch (e) {} },
    clear: function () { try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  };

  /* ---------- low-level request helper ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'accept': 'application/json' };
    if (opts.body != null) headers['content-type'] = 'application/json';
    if (opts.token) headers['x-admin-token'] = opts.token;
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
   * REAL API — same-origin Cloudflare Pages Functions.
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
    },
    getApplicationStatus: function (ref) {
      if (!AVB.API_BASE) return Promise.reject(apiError('preview', 'Status tracking opens together with registration soon.'));
      return api('/api/business/status?ref=' + encodeURIComponent(ref)).then(function (r) {
        if (r.status === 200) return r.data;
        if (r.status === 404) return null;
        throw apiError('server', 'Could not load status. Please try again.');
      });
    },
    listApplications: function (filters) {
      if (!AVB.API_BASE) return Promise.reject(apiError('preview', 'The backend is not connected yet.'));
      filters = filters || {};
      var qs = [];
      if (filters.search) qs.push('search=' + encodeURIComponent(filters.search));
      if (filters.category) qs.push('category=' + encodeURIComponent(filters.category));
      if (filters.status) qs.push('status=' + encodeURIComponent(filters.status));
      var path = '/api/admin/applications' + (qs.length ? '?' + qs.join('&') : '');
      return api(path, { token: AVB.admin.get() }).then(function (r) {
        if (r.status === 200) return r.data;
        if (r.status === 401) throw apiError('unauthorized', 'Invalid admin token.');
        if (r.status === 503) throw apiError('not_configured', 'Admin access is not configured on the server.');
        throw apiError('server', 'Could not load applications.');
      });
    },
    decide: function (ref, status) {
      if (!AVB.API_BASE) return Promise.reject(apiError('preview', 'The backend is not connected yet.'));
      return api('/api/admin/decision', { method: 'POST', token: AVB.admin.get(), body: { ref: ref, status: status } }).then(function (r) {
        if (r.status === 200) return r.data;
        if (r.status === 401) throw apiError('unauthorized', 'Session expired. Please sign in again.');
        if (r.status === 404) throw apiError('not_found', 'Application not found.');
        throw apiError('server', 'Could not update the application.');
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
