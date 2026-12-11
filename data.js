/* Fare data — rate cards and service areas.
 *
 * None of this is live. Uber, Lyft and Waymo have no public price feed, so:
 *  - UberX / Lyft numbers are third-party planning rate cards (RideWise, Sept 2026),
 *    scaled by a calibration factor so typical trips land near measured averages
 *    (Obi, San Francisco, Jan 2026).
 *  - Waymo has no rate card; it is modelled as a premium over UberX (Obi measured
 *    about +13% vs Uber in SF), except Las Vegas where a formula has been reported.
 *  - Tesla Robotaxi is modelled from a Dec 2026 Austin fare sample (~25% under UberX).
 *  - Zoox and Alto publish no rates; both are rough multiples of UberX (see their functions below).
 *  - Taxi numbers are regulator meter tariffs; transit is a typical single fare.
 *  - Service areas are rough circles (lat, lon, radius km), not the real polygons.
 */
(function () {
  var UBER_K = 1.2, LYFT_K = 1.12, WAYMO_K = UBER_K * 1.14, TESLA_K = UBER_K * 0.75,
    ZOOX_K = UBER_K * 1.2, ALTO_K = UBER_K * 1.6;
  var WAYMO_URL = 'https://waymo.com/waymo-one/';
  var TESLA_URL = 'https://www.tesla.com/robotaxi';

  function rate(a) { return { base: a[0], perMile: a[1], perMin: a[2], fee: a[3], min: a[4] }; }
  function areas(list) { return list.map(function (c) { return { lat: c[0], lon: c[1], r: c[2] }; }); }

  function uber(u) { return { id: 'uberx', name: 'UberX', app: 'Uber', link: 'uber', rate: rate(u), mult: UBER_K, wait: 5 }; }
  function lyft(l) { return { id: 'lyft', name: 'Lyft', app: 'Lyft', link: 'lyft', rate: rate(l), mult: LYFT_K, wait: 6 }; }
  function taxi(t) {
    // meter "wait" rate only runs when stopped or crawling: assume ~30% of the ride
    return { id: 'taxi', name: 'Taxi', rate: { base: t[0], perMile: t[1], perMin: t[2] * 0.3, fee: 0, min: 0 }, wait: 10, surges: false,
      note: 'Metered rate, before tip', cta: 'Hail one or call a local cab company' };
  }
  function transit(name, fare) {
    return { id: 'transit', kind: 'transit', name: name, app: 'Google Maps', link: 'transit', flat: fare,
      note: 'Typical single fare', cta: 'See routes in Google Maps' };
  }
  // Waymo One app. opts: areas (circles) | none = coverage unknown; rate override; note
  function waymo(u, opts) {
    opts = opts || {};
    var r = opts.rate ? rate(opts.rate) : rate([u[0], u[1], u[2], u[3], 9.5]);
    var s = { id: 'waymo', name: 'Waymo', app: 'the Waymo app', url: WAYMO_URL, driverless: true,
      rate: r, mult: opts.rate ? 1 : WAYMO_K, wait: 8, slow: 1.2,
      note: opts.note || 'No freeways right now, so longer trips run slower' };
    if (opts.areas) s.areas = areas(opts.areas);
    else s.note = 'Limited service area — check coverage in the app';
    return s;
  }
  function waymoViaUber(u, a) {
    return { id: 'waymo-uber', name: 'Waymo via Uber', app: 'Uber', link: 'uber', driverless: true,
      rate: rate(u), mult: UBER_K, wait: 7, slow: 1.2, areas: areas(a),
      note: 'Same price as UberX; Uber decides if you get matched with one' };
  }
  function tesla(u, a) {
    var s = { id: 'tesla', name: 'Tesla Robotaxi', app: 'the Robotaxi app', url: TESLA_URL, driverless: true,
      rate: rate([u[0], u[1], u[2], u[3], 4.5]), mult: TESLA_K, wait: 9, note: 'No airport pickups' };
    if (a) s.areas = areas(a); else s.note = 'Limited service area, no airports — check the app';
    return s;
  }
  // Zoox publishes no rates. Modelled at ~20% over UberX: it targets the "comfort" tier, and the one
  // launch-day sample found (Aug 2026) was about 12% over UberX.
  function zoox(u, a, note) {
    return { id: 'zoox', name: 'Zoox', app: 'the Zoox app', url: 'https://zoox.com/', driverless: true, rough: true,
      rate: rate([u[0], u[1], u[2], u[3], u[4]]), mult: ZOOX_K, wait: 8, areas: areas(a), note: note };
  }
  // Alto publishes no rate card, only a $12 minimum; members pay 30% less. Press comparisons range from
  // 30% to 100% over UberX, so the non-member price is modelled at ~60% over UberX. Alto says it does not surge.
  function alto(u) {
    return { id: 'alto', name: 'Alto', app: 'the Alto app', url: 'https://www.ridealto.com/', rough: true,
      rate: rate([u[0], u[1], u[2], u[3], 0]), mult: ALTO_K, floor: 12, wait: 12, surges: false,
      note: 'Non-member price; members pay about 30% less. Employee drivers, company SUVs' };
  }

  function metro(name, lat, lon, u, l, t, tr, extra, note) {
    var s = [uber(u), lyft(l)].concat(extra || []);
    if (t) s.push(taxi(t));
    if (tr) s.push(transit(tr[0], tr[1]));
    return { name: name, lat: lat, lon: lon, r: 65, services: s, note: note || '' };
  }

  var SF_U = [2.20, 1.55, 0.30, 2.45, 7.50], LA_U = [1.65, 1.35, 0.26, 2.30, 6.50], PHX_U = [1.35, 1.08, 0.20, 2.05, 5.50],
    AUS_U = [1.45, 1.22, 0.24, 2.15, 6.10], ATL_U = [1.40, 1.12, 0.21, 2.15, 5.85], MIA_U = [1.50, 1.20, 0.22, 2.20, 6.00],
    DEN_U = [1.45, 1.15, 0.22, 2.15, 6.00], DAL_U = [1.35, 1.10, 0.20, 2.10, 5.75], HOU_U = [1.30, 1.18, 0.20, 2.10, 5.70],
    LAS_U = [1.55, 1.28, 0.25, 2.25, 6.50], SD_U = [1.10, 1.28, 0.31, 3.85, 7.95], NSH_U = [1.42, 1.15, 0.22, 2.10, 5.90],
    ORL_U = [1.35, 1.10, 0.20, 2.08, 5.65];

  window.FARE_DATA = {
    updated: 'December 2026',
    // Firebase project holding anonymous real-price reports (city, service, price, model estimate, miles, hour).
    firebaseProject: 'fare-b0fd7',
    // Google Maps browser key for address autocomplete. It is public by design: it only works from
    // https://fare.wes-griffin.com and only for Maps JavaScript + Places API (New). Empty = OpenStreetMap.
    googleKey: 'AIzaSyA0ETQLCk4c4GoTXpw8G9gfkTFR1rmszU8',
    metros: [
      metro('San Francisco Bay Area', 37.60, -122.20, SF_U, [2.00, 1.50, 0.28, 2.50, 7.25], [4.15, 3.25, 0.65], ['Transit (Muni / BART)', 2.85],
        [waymo(SF_U, { areas: [[37.76, -122.44, 7], [37.62, -122.40, 8], [37.47, -122.21, 8], [37.34, -121.92, 11]] })],
        'Waymo serves San José airport; at SFO pickups are limited to the Rental Car Center area.'),
      metro('Los Angeles', 34.00, -118.30, LA_U, [1.50, 1.30, 0.24, 2.35, 6.25], [3.10, 2.97, 0.54], ['Transit (LA Metro)', 1.75],
        [waymo(LA_U, { areas: [[34.03, -118.36, 11], [33.87, -118.36, 7]] })],
        'Waymo does not serve LAX.'),
      metro('Phoenix', 33.45, -112.00, PHX_U, [1.28, 1.04, 0.18, 2.10, 5.30], [2.75, 2.20, 0.60], ['Transit (Valley Metro)', 2.00],
        [waymo(PHX_U, { areas: [[33.43, -111.94, 17]] })],
        'Waymo serves Sky Harbor airport.'),
      metro('Austin', 30.28, -97.74, AUS_U, [1.38, 1.18, 0.22, 2.20, 5.85], null, ['Transit (CapMetro)', 1.25],
        [waymoViaUber(AUS_U, [[30.28, -97.74, 10]]), tesla(AUS_U, [[30.28, -97.74, 19]])],
        'In Austin, Waymo is only available through the Uber app.'),
      metro('Atlanta', 33.76, -84.39, ATL_U, [1.32, 1.08, 0.19, 2.20, 5.60], [3.50, 2.40, 0.40], ['Transit (MARTA)', 2.50],
        [waymoViaUber(ATL_U, [[33.78, -84.38, 7]])],
        'In Atlanta, Waymo is only available through the Uber app.'),
      metro('Miami', 25.78, -80.22, MIA_U, [1.40, 1.15, 0.20, 2.25, 5.75], [3.90, 3.30, 0.40], ['Transit (Metrobus / Metrorail)', 2.25],
        [waymo(MIA_U, { areas: [[25.78, -80.21, 7]] }), tesla(MIA_U, [[25.78, -80.23, 7]])]),
      metro('New York City', 40.73, -73.95, [2.55, 1.75, 0.35, 2.75, 8.00], [2.50, 1.69, 0.33, 2.75, 7.75], [3.00, 3.50, 0.70], ['Transit (subway / bus)', 3.00], null,
        'No driverless service is open to the public in New York yet. Yellow-cab surcharges and congestion fees are not included.'),
      metro('Chicago', 41.88, -87.68, [1.70, 1.35, 0.28, 2.30, 6.75], [1.60, 1.30, 0.26, 2.35, 6.50], [3.25, 2.79, 0.41], ['Transit (CTA)', 2.50]),
      metro('Seattle', 47.61, -122.33, [1.80, 1.40, 0.27, 2.30, 7.00], [1.70, 1.35, 0.25, 2.35, 6.75], [2.60, 2.70, 0.50], ['Transit (Link / Metro)', 3.00]),
      metro('Boston', 42.36, -71.06, [2.00, 1.48, 0.30, 2.40, 7.25], [1.90, 1.43, 0.28, 2.45, 7.00], [3.80, 3.20, 0.53], ['Transit (MBTA)', 2.40]),
      metro('Washington, DC', 38.90, -77.04, [1.85, 1.45, 0.28, 2.35, 7.00], [1.75, 1.40, 0.26, 2.40, 6.75], [4.00, 2.56, 0.42], ['Transit (Metro)', 2.25]),
      metro('Denver', 39.74, -104.99, DEN_U, [1.35, 1.10, 0.20, 2.20, 5.75], [3.50, 2.80, 0.40], ['Transit (RTD)', 2.75],
        [waymo(DEN_U)], 'Waymo in Denver is still waitlist-only.'),
      metro('Dallas–Fort Worth', 32.80, -96.95, DAL_U, [1.25, 1.05, 0.18, 2.15, 5.50], [3.00, 2.80, 0.40], ['Transit (DART)', 3.00],
        [waymo(DAL_U), tesla(DAL_U), alto(DAL_U)]),
      metro('Houston', 29.76, -95.37, HOU_U, [1.22, 1.12, 0.18, 2.15, 5.45], [3.72, 2.97, 0.40], ['Transit (METRO)', 1.25],
        [waymo(HOU_U, { areas: [[29.74, -95.38, 6.5]] }), tesla(HOU_U), alto(HOU_U)]),
      metro('Las Vegas', 36.14, -115.17, LAS_U, [1.48, 1.22, 0.23, 2.30, 6.25], [5.50, 3.34, 0.54], ['Transit (RTC bus)', 2.00],
        [waymo(LAS_U, { areas: [[36.12, -115.17, 4.5]], rate: [9.49, 1.23, 0.45, 0, 9.49], note: 'Waitlist-only for now' }),
          zoox(LAS_U, [[36.13, -115.16, 5]], 'Fixed stops on the Strip and Downtown, 6am–3am; also matched through Uber')],
        'Taxi fares here also carry a $3 card fee and 3% tax, not included.'),
      metro('San Diego', 32.75, -117.15, SD_U, [0.85, 1.08, 0.30, 4.15, 7.65], [4.00, 4.30, 0.57], ['Transit (MTS)', 2.50], [waymo(SD_U)]),
      metro('Nashville', 36.16, -86.78, NSH_U, [1.35, 1.10, 0.20, 2.15, 5.65], null, ['Transit (WeGo)', 2.00],
        [waymo(NSH_U, { areas: [[36.14, -86.78, 7]] })], 'Lyft can also match you with a Waymo in central Nashville.'),
      metro('Orlando', 28.54, -81.38, ORL_U, [1.28, 1.05, 0.18, 2.12, 5.40], null, ['Transit (LYNX)', 2.00], [waymo(ORL_U), tesla(ORL_U)]),
      metro('Philadelphia', 39.95, -75.16, [1.75, 1.38, 0.26, 2.30, 6.80], [1.68, 1.32, 0.24, 2.35, 6.55], [2.70, 3.00, 0.48], ['Transit (SEPTA)', 2.90])
    ],
    fallback: {
      services: [uber([1.50, 1.20, 0.23, 2.20, 6.00]), lyft([1.40, 1.15, 0.21, 2.25, 5.75]), taxi([3.50, 2.80, 0.45]),
        { id: 'transit', kind: 'transit', name: 'Transit', app: 'Google Maps', link: 'transit', rate: null, note: 'Fare varies by city', cta: 'See routes in Google Maps' }]
    }
  };
})();
