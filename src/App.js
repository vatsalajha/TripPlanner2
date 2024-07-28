import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Search, MapPin } from 'lucide-react';
import AutocompleteInput from './AutocompleteInput';

function MapController({ route, pois }) {
  const map = useMap();

  useEffect(() => {
    if (route && route.length > 0) {
      const bounds = route.reduce(
        (bounds, coord) => bounds.extend(coord),
        map.getBounds()
      );
      map.fitBounds(bounds, { padding: [50, 50] });
    }
  }, [map, route]);

  return null;
}

const App = () => {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [route, setRoute] = useState(null);
  const [pois, setPois] = useState([]);
  const [mapCenter, setMapCenter] = useState([39.8283, -98.5795]);
  const [mapZoom, setMapZoom] = useState(4);

  const handleSearch = async () => {
    try {
      const response = await fetch(`http://localhost:3002/api/route?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
      const data = await response.json();
      if (data.error) {
        console.error('Error from server:', data.error);
      } else {
        setRoute(data.route);
        setPois(data.pois);
        if (data.route && data.route.length > 0) {
          setMapCenter(data.route[0]);
          setMapZoom(10);
        }
      }
    } catch (error) {
      console.error('Error fetching route:', error);
    }
  };

  const handleSelect = (type, suggestion) => {
    const [lat, lon] = [suggestion.lat, suggestion.lon];
    if (type === 'start') {
      setStart(suggestion.display_name);
    } else {
      setEnd(suggestion.display_name);
    }
    setMapCenter([lat, lon]);
    setMapZoom(12);
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-blue-600 text-white p-4">
        <h1 className="text-2xl font-bold">Make My Drive Fun</h1>
      </header>
      <main className="container mx-auto p-4">
        <div className="bg-white rounded-lg shadow-md p-4 mb-4">
          <div className="flex space-x-2">
            <AutocompleteInput
              placeholder="Start location"
              value={start}
              onChange={setStart}
              onSelect={(suggestion) => handleSelect('start', suggestion)}
            />
            <AutocompleteInput
              placeholder="End location"
              value={end}
              onChange={setEnd}
              onSelect={(suggestion) => handleSelect('end', suggestion)}
            />
            <button 
              onClick={handleSearch}
              className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
            >
              <Search className="inline-block mr-1" size={18} />
              Search
            </button>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <MapContainer center={mapCenter} zoom={mapZoom} style={{ height: '500px', width: '100%' }}>
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />
            {route && <Polyline positions={route} color="blue" />}
            {pois.map((poi, index) => (
              <Marker key={index} position={[poi.lat, poi.lon]}>
                <Popup>{poi.name}</Popup>
              </Marker>
            ))}
            <MapController route={route} pois={pois} />
          </MapContainer>
        </div>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pois.map((poi, index) => (
            <div key={index} className="bg-white rounded-lg shadow-md p-4">
              <h3 className="text-lg font-semibold mb-2">{poi.name}</h3>
              <p className="text-gray-600">
                <MapPin className="inline-block mr-1" size={18} />
                Lat: {poi.lat.toFixed(4)}, Lon: {poi.lon.toFixed(4)}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
};

export default App;