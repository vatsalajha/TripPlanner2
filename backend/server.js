const express = require('express');
const axios = require('axios');
const polyline = require('@mapbox/polyline');
const cors = require('cors');

const app = express();
const port = 3002;

app.use(cors());

app.get('/', (req, res) => {
    res.send('Welcome to the Make My Drive Fun API. Use /api/route to get route information.');
  });
app.get('/api/route', async (req, res) => {
  const { start, end } = req.query;
  
  if (!start || !end) {
    return res.status(400).json({ error: 'Start and end parameters are required' });
  }

  console.log(`Received request for route from ${start} to ${end}`);

  try {
    // Get route from OSRM
    const routeUrl = `http://router.project-osrm.org/route/v1/driving/${start};${end}?overview=full&geometries=polyline`;
    console.log(`Requesting route from OSRM: ${routeUrl}`);

    const routeResponse = await axios.get(routeUrl);
    console.log('Received response from OSRM');

    if (!routeResponse.data || !routeResponse.data.routes || routeResponse.data.routes.length === 0) {
      console.error('Invalid response from OSRM:', routeResponse.data);
      return res.status(500).json({ error: 'Invalid response from routing service' });
    }

    const route = polyline.decode(routeResponse.data.routes[0].geometry);

    // Simulated POI discovery (replace with actual POI API call)
    const pois = [
      { name: 'Interesting Place 1', lat: route[Math.floor(route.length / 3)][0], lon: route[Math.floor(route.length / 3)][1] },
      { name: 'Interesting Place 2', lat: route[Math.floor(route.length * 2 / 3)][0], lon: route[Math.floor(route.length * 2 / 3)][1] },
    ];

    res.json({ route, pois });
  } catch (error) {
    console.error('Error calculating route:', error.message);
    if (error.response) {
      console.error('Error response from OSRM:', error.response.data);
    }
    res.status(500).json({ error: 'Error calculating route' });
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});