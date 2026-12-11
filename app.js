(function () {
  'use strict';
  var DATA = window.FARE_DATA;
  var $ = function (id) { return document.getElementById(id); };
  var state = { from: null, to: null, sort: 'price', rows: [] };

  $('data-date').textContent = 'Rates last reviewed ' + DATA.updated;

  // ---------- photos ----------
  var PHOTOS = window.FARE_PHOTOS || {};
  var PHOTO_FOR = { uberx: 'uber', 'waymo-uber': 'waymo' };
  var LOGOS = { uber: 1, lyft: 1, waymo: 1, tesla: 1, zoox: 1, alto: 1 };
  function slug(s) { return s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''); }
  (function () {
    var ul = $('photo-credits');
    Object.keys(PHOTOS).forEach(function (k) {
      var p = PHOTOS[k], li = document.createElement('li'), l = document.createElement('a');
      l.href = p.page; l.target = '_blank'; l.rel = 'noopener';
      l.textContent = k.replace(/^city-/, '').replace(/-/g, ' ') + ': ' + p.by + ' (' + p.lic + ')';
      li.appendChild(l); ul.appendChild(li);
    });
  })();
  function setHero(metro) {
    var key = metro ? 'city-' + slug(metro.name) : 'hero';
    if (!PHOTOS[key]) key = 'hero';
    var img = $('hero-img'), src = 'img/' + key + '.jpg';
    if (img.getAttribute('src') === src) return;
    var pre = new Image();
    pre.onload = function () { img.style.opacity = 0; setTimeout(function () { img.src = src; img.style.opacity = 1; }, 250); };
    pre.src = src;
  }

  // ---------- iPhone "Add to Home Screen" helper (every Safari visit until installed) ----------
  (function () {
    if (!document.getElementById('a2hs')) return;
    var ua = navigator.userAgent;
    var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var installed = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    // Shows on every visit in Safari until Fare is opened from the Home Screen (the only thing a site
    // can detect). The x hides it for the rest of this visit.
    var closed = false;
    try { closed = sessionStorage.getItem('fare-a2hs-closed') === '1'; } catch (e) {}
    if (!ios || installed || closed) return;
    var box = $('a2hs');
    setTimeout(function () { if ($('live').hidden) box.hidden = false; }, 1200);
    $('a2hs-close').addEventListener('click', function () {
      box.hidden = true;
      try { sessionStorage.setItem('fare-a2hs-closed', '1'); } catch (e) {}
    });
  })();

  // ---------- geo helpers ----------
  function km(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(s));
  }
  function inAreas(p, areas) {
    return areas.some(function (c) { return km(p, c) <= c.r; });
  }
  function findMetro(p) {
    var best = null, bestD = Infinity;
    DATA.metros.forEach(function (m) {
      var d = km(p, m);
      if (d <= m.r && d < bestD) { best = m; bestD = d; }
    });
    return best;
  }

  // ---------- places (Photon) ----------
  function labelOf(f) {
    var p = f.properties, bits = [];
    var line1 = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
    if (p.name && p.street) bits.push([p.housenumber, p.street].filter(Boolean).join(' '));
    [p.city || p.town || p.village || p.county, p.state].forEach(function (x) { if (x && bits.indexOf(x) < 0 && x !== line1) bits.push(x); });
    return { title: line1 || bits.shift() || 'Unnamed place', sub: bits.join(', ') };
  }
  function searchOSM(q, cb) {
    var url = 'https://photon.komoot.io/api/?limit=6&lang=en&q=' + encodeURIComponent(q);
    var bias = state.from || state.here;
    if (bias) url += '&lat=' + bias.lat.toFixed(3) + '&lon=' + bias.lon.toFixed(3);
    fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      cb((j.features || []).map(function (f) {
        var l = labelOf(f);
        return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], title: l.title, sub: l.sub };
      }));
    }).catch(function () { cb([]); });
  }

  // ---------- places (Google, only when DATA.googleKey is set) ----------
  var gPlaces = null, gToken = null;
  if (DATA.googleKey) {
    window.__fareGoogle = function () {
      google.maps.importLibrary('places').then(function (lib) { gPlaces = lib; });
    };
    var gs = document.createElement('script');
    gs.async = true;
    gs.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(DATA.googleKey) + '&loading=async&v=weekly&callback=__fareGoogle';
    document.head.appendChild(gs);
    $('credit-places').textContent = 'Places by Google';
    $('credit-route').textContent = 'Traffic and routing by Google';
  }
  function searchGoogle(q, cb) {
    if (!gToken) gToken = new gPlaces.AutocompleteSessionToken();
    var req = { input: q, sessionToken: gToken, includedRegionCodes: ['us'] };
    var bias = state.from || state.here;
    if (bias) req.locationBias = { center: { lat: bias.lat, lng: bias.lon }, radius: 50000 };
    gPlaces.AutocompleteSuggestion.fetchAutocompleteSuggestions(req).then(function (res) {
      cb((res.suggestions || []).filter(function (s) { return s.placePrediction; }).slice(0, 6).map(function (s) {
        var p = s.placePrediction;
        return {
          title: p.mainText ? p.mainText.text : p.text.text,
          sub: p.secondaryText ? p.secondaryText.text : '',
          resolve: function (done) {
            var place = p.toPlace();
            place.fetchFields({ fields: ['location'] }).then(function () {
              gToken = null;
              done({ lat: place.location.lat(), lon: place.location.lng(), placeId: p.placeId || place.id || '' });
            }).catch(function () { done(null); });
          }
        };
      }));
    }).catch(function () { searchOSM(q, cb); });
  }
  function search(q, cb) { (gPlaces ? searchGoogle : searchOSM)(q, cb); }

  function wire(key) {
    var input = $(key), list = $(key + '-list'), timer = 0, seq = 0, items = [], active = -1;
    function close() { list.hidden = true; list.innerHTML = ''; items = []; active = -1; }
    function pick(it) {
      if (!it) return;
      input.value = it.sub ? it.title + ', ' + it.sub : it.title;
      close();
      function set(p) {
        if (!p) { status('Couldn\'t look up that place. Try another.', true); return; }
        // keep the place's identity (name, address, Google place id), not just its coordinates,
        // so other apps open the exact venue instead of whatever is nearest the pin
        state[key] = { lat: p.lat, lon: p.lon, label: it.title, sub: it.sub || '', placeId: p.placeId || '' };
        ready();
      }
      if (it.resolve) it.resolve(set); else set(it);
      if (key === 'from') $('to').focus();
    }
    function render() {
      list.innerHTML = '';
      items.forEach(function (it, i) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');
        if (i === active) li.className = 'active';
        li.textContent = it.title;
        if (it.sub) { var s = document.createElement('small'); s.textContent = it.sub; li.appendChild(s); }
        li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(it); });
        list.appendChild(li);
      });
      list.hidden = !items.length;
    }
    input.addEventListener('input', function () {
      state[key] = null; ready();
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 3) { close(); return; }
      var mine = ++seq;
      timer = setTimeout(function () {
        search(q, function (res) { if (mine !== seq) return; items = res; active = -1; render(); });
      }, 250);
    });
    input.addEventListener('keydown', function (e) {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { active = Math.min(active + 1, items.length - 1); render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
      else if (e.key === 'Enter') { pick(items[Math.max(active, 0)]); e.preventDefault(); }
      else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', function () { setTimeout(close, 150); });
  }
  wire('from'); wire('to');

  function ready() { $('go').disabled = !(state.from && state.to); }
  function status(msg, err) { var s = $('status'); s.textContent = msg || ''; s.className = err ? 'error' : ''; }

  // ---------- my location ----------
  function nameSpot(p) { // turn coordinates into a street address for display; keeps working if it fails
    fetch('https://photon.komoot.io/reverse?lang=en&lat=' + p.lat + '&lon=' + p.lon)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var f = j.features && j.features[0]; if (!f || state.from !== p) return;
        var l = labelOf(f);
        p.label = l.title;
        $('from').value = 'Current location · ' + l.title;
      }).catch(function () {});
  }
  var GEO_HELP = {
    1: 'Location is turned off for Fare. To fix on iPhone: (1) Settings → Privacy & Security → Location Services → Safari Websites → While Using the App. (2) Back here, tap the menu button in the address bar → Website Settings → Location → Allow. Then reload this page. Or just type a pickup address.',
    2: 'Your device couldn\'t find its location right now. Try again, or type a pickup address.',
    3: 'Finding your location took too long. Try again, or type a pickup address.'
  };
  function locate(silent) {
    if (!navigator.geolocation) { if (!silent) status('Location isn\'t available in this browser. Type a pickup address.', true); return; }
    var btn = $('locate');
    if (btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    if (!silent) status('Finding your location…');
    function ok(pos) {
      btn.classList.remove('busy');
      var p = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: 'Current location' };
      state.here = p;
      if (!state.from || !silent) { state.from = p; $('from').value = 'Current location'; ready(); nameSpot(p); }
      status('');
    }
    function fail(err) {
      btn.classList.remove('busy');
      if (!silent) status(GEO_HELP[err && err.code] || GEO_HELP[2], true);
    }
    // precise fix first; if that is slow or unavailable, accept a rougher or recent one
    navigator.geolocation.getCurrentPosition(ok, function (err) {
      if (err && err.code === 1) return fail(err);
      navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    }, { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 });
  }
  $('locate').addEventListener('click', function () { locate(false); });
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(function (r) { if (r.state === 'granted') locate(true); }).catch(function () {});
  }

  // ---------- route ----------
  function trafficFactor(d) {
    var h = d.getHours() + d.getMinutes() / 60, wk = d.getDay() > 0 && d.getDay() < 6;
    if (wk && ((h >= 7 && h < 9.5) || (h >= 16 && h < 18.75))) return 1.45;
    if (h >= 22 || h < 5.5) return 1.05;
    return 1.2;
  }
  function demand(d) { // rough likelihood-of-surge window; widens the high end of the range
    var h = d.getHours(), day = d.getDay(), wk = day > 0 && day < 6;
    if (wk && ((h >= 7 && h < 10) || (h >= 16 && h < 19))) return 0.3;
    if ((day === 5 || day === 6) && h >= 21 || (day === 6 || day === 0) && h < 3) return 0.4;
    return 0.12;
  }
  function routeOSM(a, b) {
    var url = 'https://router.project-osrm.org/route/v1/driving/' + a.lon + ',' + a.lat + ';' + b.lon + ',' + b.lat + '?overview=false';
    return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.routes || !j.routes.length) throw new Error('no route');
      return { miles: j.routes[0].distance / 1609.34, freeMin: j.routes[0].duration / 60, approx: false };
    }).catch(function () {
      var miles = km(a, b) * 1.3 / 1.60934;
      return { miles: miles, freeMin: miles / 28 * 60, approx: true };
    });
  }
  // Google Routes with live traffic (one billed request per comparison); falls back to OSRM
  function routeGoogle(a, b) {
    function pt(p) { return { location: { latLng: { latitude: p.lat, longitude: p.lon } } }; }
    var call = fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': DATA.googleKey, 'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters' },
      body: JSON.stringify({ origin: pt(a), destination: pt(b), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      var rt = j.routes && j.routes[0];
      if (!rt || !rt.distanceMeters || !rt.duration) throw new Error('no route');
      var live = parseFloat(rt.duration) / 60;
      return { miles: rt.distanceMeters / 1609.34, freeMin: parseFloat(rt.staticDuration || rt.duration) / 60, liveMin: live, approx: false };
    });
    var slow = new Promise(function (res, rej) { setTimeout(function () { rej(new Error('slow')); }, 4000); });
    return Promise.race([call, slow]);
  }
  function route(a, b) {
    if (!DATA.googleKey) return routeOSM(a, b);
    return routeGoogle(a, b).catch(function () { return routeOSM(a, b); });
  }
  function driveMin(r, now) { return r.liveMin != null ? r.liveMin : r.freeMin * trafficFactor(now); }

  // ---------- links ----------
  function q(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&'); }
  var LINKS = {
    uber: function (a, b) {
      function loc(p) {
        var o = { latitude: p.lat, longitude: p.lon, addressLine1: p.label };
        if (p.sub) o.addressLine2 = p.sub;
        if (p.placeId) { o.id = p.placeId; o.provider = 'google_places'; o.source = 'SEARCH'; }
        return JSON.stringify(o);
      }
      return 'https://m.uber.com/looking?pickup=' + encodeURIComponent(loc(a)) + '&drop%5B0%5D=' + encodeURIComponent(loc(b));
    },
    lyft: function (a, b) {
      return 'https://lyft.com/ride?' + q({
        id: 'lyft',
        'pickup[latitude]': a.lat, 'pickup[longitude]': a.lon,
        'destination[latitude]': b.lat, 'destination[longitude]': b.lon
      });
    },
    transit: function (a, b) {
      function name(p) { return p.sub ? p.label + ', ' + p.sub : (p.placeId ? p.label : p.lat + ',' + p.lon); }
      var o = { api: 1, origin: name(a), destination: name(b), travelmode: 'transit' };
      if (a.placeId) o.origin_place_id = a.placeId;
      if (b.placeId) o.destination_place_id = b.placeId;
      return 'https://www.google.com/maps/dir/?' + q(o);
    }
  };
  function linkFor(s, a, b) {
    if (LINKS[s.link]) return LINKS[s.link](a, b);
    return s.url || null;
  }

  // ---------- estimate ----------
  function money(n) { return '$' + (n < 10 ? n.toFixed(2) : Math.round(n)); }
  // ---------- shared learning: real prices riders entered, by metro (Firestore, anonymous) ----------
  var FS = DATA.firebaseProject
    ? 'https://firestore.googleapis.com/v1/projects/' + DATA.firebaseProject + '/databases/(default)/documents/metros/' : null;
  function median(v) { v = v.slice().sort(function (x, y) { return x - y; }); var m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; }
  function fsList(metroKey, coll) {
    var q = { structuredQuery: { from: [{ collectionId: coll }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }], limit: 300 } };
    return fetch(FS + metroKey + ':runQuery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) })
      .then(function (r) { return r.json(); })
      .then(function (list) {
        return (Array.isArray(list) ? list : []).map(function (x) { return x.document && x.document.fields; })
          .filter(function (f) { return f && f.s && f.ts; });
      }).catch(function () { return []; });
  }
  function fsNum(f, k) { return f[k] ? Number(f[k].doubleValue != null ? f[k].doubleValue : f[k].integerValue) : NaN; }
  // Correction per service = (typical real price / our formula) x (a nudge from more/less feedback)
  function community(metroKey) {
    if (!FS) return Promise.resolve({});
    var load = Promise.all([fsList(metroKey, 'prices'), fsList(metroKey, 'votes')]).then(function (res) {
      var out = {}, ratios = {}, votes = {}, now = Date.now();
      res[0].forEach(function (f) {
        var live = fsNum(f, 'live'), model = fsNum(f, 'model');
        if (!(live > 0 && model > 0) || new Date(f.ts.timestampValue).getTime() < now - 90 * 864e5) return;
        var id = f.s.stringValue; ratios[id] = ratios[id] || [];
        if (ratios[id].length < 40) ratios[id].push(live / model);
      });
      res[1].forEach(function (f) {
        var dir = fsNum(f, 'dir');
        if (!(dir >= -1 && dir <= 1) || new Date(f.ts.timestampValue).getTime() < now - 60 * 864e5) return;
        var id = f.s.stringValue; votes[id] = votes[id] || [];
        if (votes[id].length < 60) votes[id].push(dir);
      });
      Object.keys(ratios).forEach(function (id) {
        if (ratios[id].length >= 3) out[id] = { factor: Math.min(1.8, Math.max(0.6, median(ratios[id]))), n: ratios[id].length, v: 0 };
      });
      Object.keys(votes).forEach(function (id) {
        var v = votes[id]; if (v.length < 3) return;
        var net = v.reduce(function (s, d) { return s + d; }, 0) / v.length; // -1 (all "less") .. +1 (all "more")
        out[id] = out[id] || { factor: 1, n: 0, v: 0 };
        out[id].factor *= 1 + 0.12 * net; out[id].v = v.length;
      });
      return out;
    });
    var giveUp = new Promise(function (res) { setTimeout(function () { res({}); }, 2500); });
    return Promise.race([load, giveUp]);
  }
  function vote(metroKey, serviceId, dir, miles) {
    if (!FS) return;
    var body = { fields: { s: { stringValue: serviceId }, dir: { integerValue: String(dir) },
      mi: { doubleValue: miles }, h: { integerValue: String(new Date().getHours()) }, ts: { timestampValue: new Date().toISOString() } } };
    fetch(FS + metroKey + '/votes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(function () {});
  }
  function report(row) {
    if (!FS || !state.trip || !row.model || row.reported === row.live) return;
    row.reported = row.live;
    var body = { fields: {
      s: { stringValue: row.s.id }, live: { doubleValue: row.live }, model: { doubleValue: Math.round(row.model * 100) / 100 },
      mi: { doubleValue: Math.round(state.trip.miles * 10) / 10 }, h: { integerValue: String(new Date().getHours()) },
      ts: { timestampValue: new Date().toISOString() } } };
    fetch(FS + state.trip.metroKey + '/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(function () {});
  }

  function estimate(s, r, now, a, b, adj) {
    var row = { s: s, link: linkFor(s, a, b) };
    if (s.areas && !(inAreas(a, s.areas) && inAreas(b, s.areas))) {
      row.off = inAreas(a, s.areas) ? 'Destination looks outside its service area' : 'Pickup looks outside its service area';
      return row;
    }
    var rideMin = driveMin(r, now) * (s.slow || 1);
    row.wait = s.wait;
    row.total = s.kind === 'transit' ? null : rideMin + s.wait;
    row.rideMin = rideMin;
    if (s.flat != null) { row.lo = row.hi = row.mid = s.flat; return row; }
    if (!s.rate) { row.lo = row.hi = row.mid = null; return row; }
    var f = s.rate;
    var base = Math.max(f.min || 0, f.base + f.perMile * r.miles + f.perMin * rideMin + (f.fee || 0));
    base *= (s.mult || 1);
    if (s.floor) base = Math.max(base, s.floor);
    row.model = base; // our own formula, before any correction from riders' real prices
    if (adj && adj[s.id]) { base *= adj[s.id].factor; row.adjN = adj[s.id].n; row.adjV = adj[s.id].v; }
    var up = s.surges === false ? 0.08 : demand(now);
    row.lo = base * 0.92; row.hi = base * (1 + up); row.mid = base * (1 + up / 3);
    return row;
  }

  function render() {
    var rows = state.rows.slice();
    var on = rows.filter(function (x) { return !x.off; });
    var priced = on.filter(function (x) { return x.mid != null && x.s.kind !== 'transit'; });
    var timed = on.filter(function (x) { return x.total != null; });
    var cheapest = priced.slice().sort(function (x, y) { return x.mid - y.mid; })[0];
    var fastest = timed.slice().sort(function (x, y) { return x.total - y.total; })[0];
    var key = state.sort === 'price' ? 'mid' : 'total';
    rows.sort(function (x, y) {
      if (!!x.off !== !!y.off) return x.off ? 1 : -1;
      var tx = x.s.kind === 'transit', ty = y.s.kind === 'transit';
      if (tx !== ty) return tx ? 1 : -1;
      return (x[key] == null ? 1e9 : x[key]) - (y[key] == null ? 1e9 : y[key]);
    });
    var list = $('list'); list.innerHTML = '';
    rows.forEach(function (x) {
      var li = document.createElement('li');
      var el = document.createElement('div');
      var isLive = x.live != null;
      el.className = 'ride' + (x.off ? ' off' : '') + (x === rows[0] && !x.off ? ' best' : '');
      var pk = PHOTO_FOR[x.s.id] || x.s.id, pic;
      if (LOGOS[pk]) { pic = document.createElement('img'); pic.src = 'img/logo-' + pk + '.png'; pic.alt = x.s.app + ' logo'; pic.className = 'pic logo'; }
      else if (PHOTOS[pk]) { pic = document.createElement('img'); pic.src = 'img/' + pk + '.jpg'; pic.alt = ''; pic.loading = 'lazy'; pic.className = 'pic'; }
      else { pic = document.createElement('div'); pic.textContent = x.s.name.charAt(0); pic.className = 'pic'; }
      el.appendChild(pic);
      var name = document.createElement('div'); name.className = 'name'; name.textContent = x.s.name;
      function badge(cls, t) { var b = document.createElement('span'); b.className = 'badge ' + cls; b.textContent = t; name.appendChild(b); }
      if (x === cheapest) badge('cheap', 'Cheapest');
      if (x === fastest) badge('fast', 'Fastest');
      if (x.s.driverless) badge('auto', 'Driverless');
      var price = document.createElement('div'); price.className = 'price';
      var sub = document.createElement('div'); sub.className = 'sub';
      var time = document.createElement('div'); time.className = 'time';
      if (x.off) {
        price.textContent = 'N/A'; sub.textContent = x.off;
      } else {
        if (isLive) {
          price.textContent = '$' + x.live.toFixed(2);
          var lv = document.createElement('span'); lv.className = 'livetag'; lv.textContent = 'Live price'; price.appendChild(lv);
        } else {
          price.textContent = x.lo == null ? 'Varies' : x.lo === x.hi ? money(x.lo) : money(x.lo) + '–' + money(x.hi).slice(1);
          if (x.lo != null && x.s.kind !== 'transit') { var es = document.createElement('span'); es.className = 'esttag'; es.textContent = x.adjN ? 'Tuned by ' + x.adjN + ' real prices' : x.adjV ? 'Tuned by rider feedback' : (x.s.rough ? 'Rough estimate' : 'Estimate'); price.appendChild(es); }
        }
        if (x.s.kind !== 'transit') { // correct the number right where it is shown
          var ed = document.createElement('button'); ed.type = 'button'; ed.className = 'ghost enter';
          ed.textContent = isLive ? 'Edit price' : 'Enter price';
          ed.addEventListener('click', function () { askPrice(x.s.id); });
          price.appendChild(ed);
        }
        sub.textContent = x.s.note || '';
        time.textContent = x.total != null
          ? '~' + Math.round(x.total) + ' min · ' + Math.round(x.wait) + ' wait + ' + Math.round(x.rideMin) + ' ride'
          : 'Schedule varies';
      }
      el.appendChild(name); el.appendChild(price); el.appendChild(sub); el.appendChild(time);
      if (!x.off) {
        var acts = document.createElement('div'); acts.className = 'acts';
        if (x.s.kind === 'transit') {
          var tl = document.createElement('a'); tl.className = 'ghost'; tl.href = x.link; tl.target = '_blank'; tl.rel = 'noopener';
          tl.textContent = 'See routes in Google Maps →'; acts.appendChild(tl);
        } else {
          if (x.link) {
            var go = document.createElement('a');
            go.className = 'getlive' + (isLive ? ' done' : '');
            go.href = x.link; go.target = '_blank'; go.rel = 'noopener';
            go.textContent = isLive ? 'Check again' : 'Get live price';
            go.addEventListener('click', function () { state.pending = x.s.id; state.pendingAt = Date.now(); });
            acts.appendChild(go);
          }
        }
        if (acts.childNodes.length) el.appendChild(acts);
      }
      li.appendChild(el); list.appendChild(li);
    });
  }

  // ---------- live price: open the app, then ask for the number on return ----------
  function rowById(id) { return state.rows.filter(function (r) { return r.s.id === id; })[0]; }
  function askPrice(id) {
    var r = rowById(id); if (!r) return;
    state.pending = null; state.asking = id;
    $('a2hs').hidden = true;
    $('live-title').textContent = 'What price did ' + r.s.app.replace(/^the /, '') + ' show?';
    var pk = PHOTO_FOR[id] || id, img = $('live-logo');
    if (LOGOS[pk]) { img.src = 'img/logo-' + pk + '.png'; img.hidden = false; } else img.hidden = true;
    var inp = $('live-input'); inp.value = r.live != null ? r.live.toFixed(2) : '';
    $('live-err').textContent = '';
    $('live').hidden = false; $('live-back').hidden = false;
    setTimeout(function () { inp.focus(); }, 50);
  }
  function closeAsk() { $('live').hidden = true; $('live-back').hidden = true; state.asking = null; }
  $('live-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = parseFloat($('live-input').value.replace(/[^0-9.]/g, ''));
    if (!(v > 0 && v < 2000)) { $('live-err').textContent = 'Enter the price in dollars, like 18.45'; return; }
    var r = rowById(state.asking);
    if (r) { r.live = v; r.mid = v; r.lo = r.hi = v; report(r); }
    closeAsk(); render(); rememberTrip();
  });
  $('live-skip').addEventListener('click', closeAsk);
  $('live-back').addEventListener('click', closeAsk);
  function cameBack() {
    if (document.visibilityState !== 'visible' || !state.pending || !$('live').hidden) return;
    if (Date.now() - state.pendingAt < 1200) return; // ignore the flicker as the other app opens
    askPrice(state.pending);
  }
  document.addEventListener('visibilitychange', cameBack);
  window.addEventListener('focus', cameBack);
  window.addEventListener('pageshow', cameBack);

  // ---------- history: recent comparisons, kept on this device only ----------
  var HKEY = 'fare-history', HMAX = 12;
  function loadHist() { try { return JSON.parse(localStorage.getItem(HKEY)) || []; } catch (e) { return []; } }
  function saveHist(h) { try { localStorage.setItem(HKEY, JSON.stringify(h.slice(0, HMAX))); } catch (e) {} }
  function tripKey(a, b) { return [a.lat, a.lon, b.lat, b.lon].map(function (n) { return n.toFixed(3); }).join(','); }
  function priceText(x) { return x.live != null ? '$' + x.live.toFixed(2) : (x.lo === x.hi ? money(x.lo) : money(x.lo) + '–' + money(x.hi).slice(1)); }
  function bestOf() {
    var c = state.rows.filter(function (x) { return !x.off && x.mid != null && x.s.kind !== 'transit'; })
      .sort(function (x, y) { return x.mid - y.mid; })[0];
    return c ? { name: c.s.name, price: priceText(c), live: c.live != null } : null;
  }
  function rememberTrip() {
    if (!state.trip || !state.from || !state.to) return;
    var key = tripKey(state.from, state.to), h = loadHist().filter(function (t) { return t.key !== key; });
    function spot(p, id) { return { lat: p.lat, lon: p.lon, label: p.label, sub: p.sub || '', placeId: p.placeId || '', text: $(id).value }; }
    var old = loadHist().filter(function (t) { return t.key === key; })[0];
    var opts = state.rows.filter(function (x) { return !x.off && x.mid != null && x.s.kind !== 'transit'; })
      .map(function (x) { return { id: x.s.id, name: x.s.name, price: priceText(x) }; });
    h.unshift({ key: key, ts: Date.now(), miles: Math.round(state.trip.miles * 10) / 10, metro: state.trip.metroKey,
      from: spot(state.from, 'from'), to: spot(state.to, 'to'), best: bestOf(), opts: opts,
      fb: old && Date.now() - old.ts < 12 * 36e5 ? old.fb : null });
    saveHist(h); drawHist();
  }
  function drawHist() {
    var h = loadHist(), box = $('history'), ul = $('history-list');
    box.hidden = !h.length; ul.innerHTML = '';
    h.forEach(function (t) {
      var li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      var top = document.createElement('strong'); top.textContent = t.from.label + ' → ' + t.to.label;
      var sub = document.createElement('span');
      var when = new Date(t.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      sub.textContent = when + ' · ' + t.miles + ' mi' + (t.best ? ' · cheapest ' + t.best.name + ' ' + t.best.price + (t.best.live ? ' (live)' : '') : '');
      b.appendChild(top); b.appendChild(sub);
      b.addEventListener('click', function () {
        state.from = { lat: t.from.lat, lon: t.from.lon, label: t.from.label, sub: t.from.sub || '', placeId: t.from.placeId || '' };
        state.to = { lat: t.to.lat, lon: t.to.lon, label: t.to.label, sub: t.to.sub || '', placeId: t.to.placeId || '' };
        $('from').value = t.from.text || t.from.label; $('to').value = t.to.text || t.to.label;
        ready();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        $('go').click();
      });
      li.appendChild(b);
      if (t.opts && t.opts.length && t.metro) li.appendChild(feedbackRow(t));
      ul.appendChild(li);
    });
  }
  // "Paid more or less than shown?" -> pick a direction, then which ride -> one anonymous vote
  function feedbackRow(t) {
    var row = document.createElement('div'); row.className = 'fb';
    function say(text) { row.innerHTML = ''; var s = document.createElement('span'); s.className = 'fb-done'; s.textContent = text; row.appendChild(s); }
    if (t.fb) { say('Thanks, noted ' + (t.fb.dir > 0 ? 'you paid more' : t.fb.dir < 0 ? 'you paid less' : 'the price was about right') + ' on ' + t.fb.name + '.'); return row; }
    var q = document.createElement('span'); q.className = 'fb-q'; q.textContent = 'Took this ride? You paid:';
    row.appendChild(q);
    function ask(dir) {
      row.innerHTML = '';
      var q2 = document.createElement('span'); q2.className = 'fb-q';
      q2.textContent = (dir > 0 ? 'More' : dir < 0 ? 'Less' : 'About the same') + ' than shown. On which ride?';
      row.appendChild(q2);
      t.opts.forEach(function (o) {
        var c = document.createElement('button'); c.type = 'button'; c.className = 'fb-chip'; c.textContent = o.name + ' ' + o.price;
        c.addEventListener('click', function () {
          vote(t.metro, o.id, dir, t.miles);
          var h = loadHist(); h.forEach(function (x) { if (x.key === t.key) x.fb = { dir: dir, name: o.name }; }); saveHist(h);
          t.fb = { dir: dir, name: o.name };
          say('Thanks, that helps tune ' + o.name + ' prices.');
        });
        row.appendChild(c);
      });
    }
    [[1, '▲', 'More than shown'], [-1, '▼', 'Less than shown'], [0, '✓', 'About right']].forEach(function (d) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'fb-btn' + (d[0] > 0 ? ' up' : d[0] < 0 ? ' down' : ' same');
      btn.setAttribute('aria-label', d[2]); btn.title = d[2];
      btn.textContent = d[1] + (d[0] > 0 ? ' More' : d[0] < 0 ? ' Less' : ' Same');
      btn.addEventListener('click', function () { ask(d[0]); });
      row.appendChild(btn);
    });
    return row;
  }
  $('history-clear').addEventListener('click', function () { saveHist([]); drawHist(); });
  drawHist();

  document.querySelectorAll('.sort button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.sort = b.dataset.sort;
      document.querySelectorAll('.sort button').forEach(function (o) { o.setAttribute('aria-selected', o === b ? 'true' : 'false'); });
      render();
    });
  });

  $('trip').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!state.from || !state.to) return;
    var a = state.from, b = state.to;
    if (km(a, b) < 0.15) { status('Pickup and destination are the same spot.', true); return; }
    if (km(a, b) > 400) { status('That\'s too far for a ride comparison (over 250 miles).', true); return; }
    status('Checking the route…'); $('go').disabled = true;
    var metro = findMetro(a), metroKey = metro ? slug(metro.name) : 'other';
    Promise.all([route(a, b), community(metroKey)]).then(function (res) {
      var r = res[0], adj = res[1], now = new Date();
      var services = (metro ? metro.services : DATA.fallback.services);
      setHero(metro);
      state.trip = { metroKey: metroKey, miles: r.miles };
      state.rows = services.map(function (s) { return estimate(s, r, now, a, b, adj); });
      $('summary').innerHTML = '';
      var sm = $('summary');
      var strong = document.createElement('strong');
      strong.textContent = r.miles.toFixed(1) + ' mi';
      sm.appendChild(strong);
      sm.appendChild(document.createTextNode(' to ' + b.label + ' · about ' + Math.round(driveMin(r, now)) + ' min drive ' + (r.liveMin != null ? 'in current traffic' : 'right now') + ' · ' + (metro ? metro.name : 'general US rates')));
      var notes = [];
      if (!metro) notes.push('We don\'t have local rate cards for this area yet, so these use typical US rates.');
      else if (metro.note) notes.push(metro.note);
      if (r.approx) notes.push('Routing was unavailable, so distance and time are rough straight-line estimates.');
      $('note').textContent = notes.join(' ');
      $('results').hidden = false;
      render(); status(''); ready(); rememberTrip();
      $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
})();
