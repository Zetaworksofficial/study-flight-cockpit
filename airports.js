/* Focus Air — airport + route dataset.
   Airports carry IATA, city, name and real lat/lng.
   Routes map a realistic block time to a study preset. Distance is
   derived from the great-circle formula so the map and logbook agree. */

(function () {
  'use strict';

  var AIRPORT_ROWS = [
    ['DEL', 'Delhi', 'Indira Gandhi Intl', 28.5562, 77.1000],
    ['BOM', 'Mumbai', 'Chhatrapati Shivaji Maharaj', 19.0896, 72.8656],
    ['BLR', 'Bengaluru', 'Kempegowda Intl', 13.1986, 77.7066],
    ['MAA', 'Chennai', 'Chennai Intl', 12.9941, 80.1709],
    ['HYD', 'Hyderabad', 'Rajiv Gandhi Intl', 17.2403, 78.4294],
    ['CCU', 'Kolkata', 'Netaji Subhas Chandra Bose', 22.6547, 88.4467],
    ['GOI', 'Goa', 'Dabolim', 15.3808, 73.8314],
    ['JAI', 'Jaipur', 'Jaipur Intl', 26.8242, 75.8122],
    ['MYS', 'Mysuru', 'Mysuru', 12.2300, 76.6555],
    ['COK', 'Kochi', 'Cochin Intl', 10.1520, 76.4019],
    ['AMD', 'Ahmedabad', 'Sardar Vallabhbhai Patel', 23.0722, 72.6347],
    ['PNQ', 'Pune', 'Pune', 18.5821, 73.9197],
    ['LKO', 'Lucknow', 'Chaudhary Charan Singh', 26.7606, 80.8893],
    ['TRV', 'Thiruvananthapuram', 'Trivandrum Intl', 8.4821, 76.9200],

    ['LAX', 'Los Angeles', 'Los Angeles Intl', 33.9416, -118.4085],
    ['SAN', 'San Diego', 'San Diego Intl', 32.7338, -117.1933],
    ['SFO', 'San Francisco', 'San Francisco Intl', 37.6213, -122.3790],
    ['JFK', 'New York', 'John F. Kennedy Intl', 40.6413, -73.7781],
    ['ORD', 'Chicago', "O'Hare Intl", 41.9742, -87.9073],
    ['ATL', 'Atlanta', 'Hartsfield-Jackson', 33.6407, -84.4277],
    ['SEA', 'Seattle', 'Seattle-Tacoma Intl', 47.4502, -122.3088],
    ['DEN', 'Denver', 'Denver Intl', 39.8561, -104.6737],
    ['BOS', 'Boston', 'Logan Intl', 42.3656, -71.0096],
    ['MIA', 'Miami', 'Miami Intl', 25.7959, -80.2870],
    ['DFW', 'Dallas', 'Dallas/Fort Worth', 32.8998, -97.0403],
    ['YYZ', 'Toronto', 'Pearson Intl', 43.6777, -79.6248],
    ['YVR', 'Vancouver', 'Vancouver Intl', 49.1967, -123.1815],
    ['MEX', 'Mexico City', 'Benito Juarez', 19.4361, -99.0719],
    ['GRU', 'Sao Paulo', 'Guarulhos', -23.4356, -46.4731],
    ['EZE', 'Buenos Aires', 'Ezeiza', -34.8222, -58.5358],
    ['BOG', 'Bogota', 'El Dorado', 4.7016, -74.1469],
    ['LIM', 'Lima', 'Jorge Chavez', -12.0219, -77.1143],

    ['LHR', 'London', 'Heathrow', 51.4700, -0.4543],
    ['CDG', 'Paris', 'Charles de Gaulle', 49.0097, 2.5479],
    ['AMS', 'Amsterdam', 'Schiphol', 52.3105, 4.7683],
    ['FRA', 'Frankfurt', 'Frankfurt Main', 50.0379, 8.5622],
    ['MAD', 'Madrid', 'Barajas', 40.4936, -3.5668],
    ['BCN', 'Barcelona', 'El Prat', 41.2974, 2.0833],
    ['FCO', 'Rome', 'Fiumicino', 41.8003, 12.2389],
    ['MUC', 'Munich', 'Munich', 48.3538, 11.7861],
    ['ZRH', 'Zurich', 'Zurich', 47.4647, 8.5492],
    ['IST', 'Istanbul', 'Istanbul', 41.2753, 28.7519],
    ['SVO', 'Moscow', 'Sheremetyevo', 55.9726, 37.4146],
    ['ATH', 'Athens', 'Eleftherios Venizelos', 37.9364, 23.9445],
    ['LIS', 'Lisbon', 'Humberto Delgado', 38.7742, -9.1342],

    ['DXB', 'Dubai', 'Dubai Intl', 25.2532, 55.3657],
    ['DOH', 'Doha', 'Hamad Intl', 25.2731, 51.6081],
    ['AUH', 'Abu Dhabi', 'Zayed Intl', 24.4330, 54.6511],
    ['RUH', 'Riyadh', 'King Khalid Intl', 24.9576, 46.6988],
    ['CAI', 'Cairo', 'Cairo Intl', 30.1219, 31.4056],
    ['CPT', 'Cape Town', 'Cape Town Intl', -33.9715, 18.6021],
    ['JNB', 'Johannesburg', 'O.R. Tambo', -26.1367, 28.2411],
    ['NBO', 'Nairobi', 'Jomo Kenyatta', -1.3192, 36.9278],
    ['LOS', 'Lagos', 'Murtala Muhammed', 6.5774, 3.3212],

    ['SIN', 'Singapore', 'Changi', 1.3644, 103.9915],
    ['HKG', 'Hong Kong', 'Hong Kong Intl', 22.3080, 113.9185],
    ['NRT', 'Tokyo', 'Narita Intl', 35.7720, 140.3929],
    ['HND', 'Tokyo', 'Haneda', 35.5494, 139.7798],
    ['ICN', 'Seoul', 'Incheon Intl', 37.4602, 126.4407],
    ['PEK', 'Beijing', 'Capital Intl', 40.0799, 116.6031],
    ['PVG', 'Shanghai', 'Pudong Intl', 31.1443, 121.8083],
    ['BKK', 'Bangkok', 'Suvarnabhumi', 13.6900, 100.7501],
    ['KUL', 'Kuala Lumpur', 'Kuala Lumpur Intl', 2.7456, 101.7099],
    ['CGK', 'Jakarta', 'Soekarno-Hatta', -6.1256, 106.6558],
    ['MNL', 'Manila', 'Ninoy Aquino', 14.5086, 121.0198],
    ['HAN', 'Hanoi', 'Noi Bai', 21.2212, 105.8072],
    ['SGN', 'Ho Chi Minh City', 'Tan Son Nhat', 10.8188, 106.6520],
    ['TPE', 'Taipei', 'Taoyuan', 25.0777, 121.2328],
    ['DAC', 'Dhaka', 'Hazrat Shahjalal', 23.8433, 90.3978],
    ['CMB', 'Colombo', 'Bandaranaike', 7.1808, 79.8841],
    ['KTM', 'Kathmandu', 'Tribhuvan', 27.6966, 85.3591],

    ['SYD', 'Sydney', 'Kingsford Smith', -33.9399, 151.1753],
    ['MEL', 'Melbourne', 'Tullamarine', -37.6690, 144.8410],
    ['AKL', 'Auckland', 'Auckland', -37.0082, 174.7850]
  ];

  var AIRPORTS = {};
  AIRPORT_ROWS.forEach(function (r) {
    AIRPORTS[r[0]] = {
      iata: r[0],
      city: r[1],
      name: r[2],
      lat: r[3],
      lng: r[4]
    };
  });

  function toRad(d) {
    return (d * Math.PI) / 180;
  }

  // Great-circle distance in kilometres.
  function greatCircleKm(a, b) {
    var R = 6371;
    var dLat = toRad(b.lat - a.lat);
    var dLng = toRad(b.lng - a.lng);
    var la1 = toRad(a.lat);
    var la2 = toRad(b.lat);
    var h =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  var ROUTE_ROWS = [
    // 15 minute warmups
    ['BLR', 'MYS', 15], ['PNQ', 'BOM', 15], ['HND', 'NRT', 15],
    ['JFK', 'BOS', 15], ['ZRH', 'MUC', 15],

    // 25 minute pomodoros
    ['DEL', 'JAI', 25], ['LAX', 'SAN', 25], ['LHR', 'CDG', 25],
    ['SIN', 'KUL', 25], ['FRA', 'AMS', 25], ['SEA', 'YVR', 25],
    ['LIS', 'MAD', 25], ['DXB', 'AUH', 25],

    // 45 minute blocks
    ['MAA', 'BLR', 45], ['LHR', 'AMS', 45], ['JFK', 'YYZ', 45],
    ['DEL', 'LKO', 45], ['HKG', 'TPE', 45], ['MAD', 'BCN', 45],
    ['DXB', 'DOH', 45], ['CCU', 'DAC', 45], ['AMD', 'BOM', 45],

    // 60 minute hours
    ['BOM', 'GOI', 60], ['SFO', 'LAX', 60], ['DEL', 'AMD', 60],
    ['CDG', 'FRA', 60], ['SIN', 'CGK', 60], ['BKK', 'SGN', 60],
    ['MUC', 'FCO', 60], ['HYD', 'MAA', 60], ['JNB', 'CPT', 60],

    // 90 minute exam blocks
    ['BOM', 'DEL', 90], ['JFK', 'ORD', 90], ['ATL', 'DFW', 90],
    ['LHR', 'FCO', 90], ['DEL', 'HYD', 90], ['PEK', 'PVG', 90],
    ['SIN', 'BKK', 90], ['DXB', 'RUH', 90], ['SYD', 'MEL', 90],

    // 120 minute sprints
    ['DEL', 'BLR', 120], ['NRT', 'ICN', 120], ['FRA', 'IST', 120],
    ['LAX', 'SEA', 120], ['BOM', 'CCU', 120], ['LHR', 'MAD', 120],
    ['DXB', 'CAI', 120], ['HKG', 'SIN', 120],

    // 180 minute mocks
    ['SIN', 'HKG', 180], ['DXB', 'BOM', 180], ['LHR', 'ATH', 180],
    ['JFK', 'MIA', 180], ['DEL', 'DXB', 180], ['SYD', 'AKL', 180],
    ['NBO', 'CPT', 180],

    // 240 minute marathons
    ['LHR', 'IST', 240], ['JFK', 'LAX', 240], ['LHR', 'CAI', 240],
    ['DEL', 'SIN', 240], ['LHR', 'DXB', 240], ['MEL', 'AKL', 240]
  ];

  var ROUTES = ROUTE_ROWS.map(function (r) {
    var from = AIRPORTS[r[0]];
    var to = AIRPORTS[r[1]];
    return {
      id: r[0] + '-' + r[1],
      from: r[0],
      to: r[1],
      minutes: r[2],
      distanceKm: Math.round(greatCircleKm(from, to))
    };
  });

  var PRESETS = [
    { minutes: 15, label: 'Quick warmup', code: 'WU' },
    { minutes: 25, label: 'Classic pomodoro', code: 'POM' },
    { minutes: 45, label: 'Standard block', code: 'BLK' },
    { minutes: 60, label: 'Deep hour', code: 'HOUR' },
    { minutes: 90, label: 'Exam paper', code: 'EXM' },
    { minutes: 120, label: 'Extended sprint', code: 'SPR' },
    { minutes: 180, label: 'Mock exam', code: 'MOCK' },
    { minutes: 240, label: 'Ultra marathon', code: 'ULT' }
  ];

  window.AIRPORTS = AIRPORTS;
  window.ROUTES = ROUTES;
  window.ROUTE_PRESETS = PRESETS;
  window.greatCircleKm = greatCircleKm;
})();
