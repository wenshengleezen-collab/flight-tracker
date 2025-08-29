// Live Flight Tracker (OpenSky + Leaflet)
// -------------------------------------------------------------
// What this is:
// A single-file React app that displays live aircraft on a map using
// OpenSky Network's public REST API (no key required, but rate-limited).
//
// Key features:
// - World map with live aircraft markers (auto-refresh)
// - Search by flight number (callsign) to highlight & zoom
// - Filter by altitude and country of origin
// - Click a plane to view details in a side panel
// - Toggle dark map and adjust refresh interval
//
// Notes:
// - OpenSky anonymous requests are ~1 per 10 seconds. If you refresh faster,
//   you may be temporarily rate-limited. Adjust the interval in the UI.
// - If your environment blocks cross-origin requests, you can set a CORS proxy
//   in the PROXY_URL constant (leave empty for direct).
//
// -------------------------------------------------------------
import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Plane, RefreshCcw, SlidersHorizontal, Sun, Moon, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";

// ----------- Config -----------
const PROXY_URL = ""; // e.g. "https://your-cors-proxy.example.com/" (must end with /)
const OPEN_SKY_STATES = "https://opensky-network.org/api/states/all";
const DEFAULT_CENTER = [23.6978, 120.9605]; // Taiwan
const DEFAULT_ZOOM = 5;

// Leaflet default icon fix for parcel/webpack setups
// (Optional in some environments, safe to include.)
// @ts-ignore
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

// Utility: format numbers safely
const fmt = (n, digits = 0) =>
  typeof n === "number" && !Number.isNaN(n) ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : "-";

// Convert OpenSky state array into objects we can work with
function parseStates(states) {
  if (!Array.isArray(states)) return [];
  return states
    .map((s) => ({
      icao24: s[0],
      callsign: (s[1] || "").trim(),
      origin_country: s[2],
      time_position: s[3],
      last_contact: s[4],
      longitude: s[5],
      latitude: s[6],
      baro_altitude: s[7],
      on_ground: s[8],
      velocity: s[9], // m/s
      true_track: s[10], // degrees
      vertical_rate: s[11],
      sensors: s[12],
      geo_altitude: s[13],
      squawk: s[14],
      spi: s[15],
      position_source: s[16],
    }))
    .filter((p) => typeof p.latitude === "number" && typeof p.longitude === "number");
}

function useInterval(callback, delay) {
  const savedRef = useRef();
  useEffect(() => {
    savedRef.current = callback;
  }, [callback]);
  useEffect(() => {
    if (delay == null) return;
    const id = setInterval(() => savedRef.current && savedRef.current(), delay);
    return () => clearInterval(id);
  }, [delay]);
}

function Heading() {
  return (
    <div className="flex items-center gap-3">
      <Plane className="w-6 h-6" />
      <h1 className="text-2xl font-semibold tracking-tight">Live Flight Tracker</h1>
    </div>
  );
}

function MapRefocus({ center, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (center) map.flyTo(center, zoom ?? map.getZoom(), { duration: 0.8 });
  }, [center, zoom, map]);
  return null;
}

function SidePanel({ selected, onClose }) {
  return (
    <AnimatePresence>
      {selected && (
        <motion.aside
          initial={{ x: 360, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 360, opacity: 0 }}
          transition={{ type: "spring", stiffness: 220, damping: 24 }}
          className="fixed right-4 top-4 bottom-4 w-96 max-w-[90vw] z-[600]"
        >
          <Card className="h-full rounded-2xl shadow-xl">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Plane className="w-5 h-5" />
                {selected.callsign || selected.icao24?.toUpperCase()}
              </CardTitle>
              <Button size="icon" variant="ghost" onClick={onClose} className="rounded-full">
                <X className="w-5 h-5" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">ICAO24</div>
                  <div className="font-medium">{selected.icao24?.toUpperCase()}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Origin Country</div>
                  <div className="font-medium">{selected.origin_country || '-'}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Altitude (m)</div>
                  <div className="font-medium">{fmt(selected.geo_altitude ?? selected.baro_altitude)}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Speed (km/h)</div>
                  <div className="font-medium">{fmt((selected.velocity || 0) * 3.6, 0)}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Track (°)</div>
                  <div className="font-medium">{fmt(selected.true_track, 0)}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Vertical rate (m/s)</div>
                  <div className="font-medium">{fmt(selected.vertical_rate, 0)}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Squawk</div>
                  <div className="font-medium">{selected.squawk || '-'}</div>
                </div>
                <div className="p-2 rounded-xl bg-muted/40">
                  <div className="text-xs text-muted-foreground">Last contact</div>
                  <div className="font-medium">{selected.last_contact ? new Date(selected.last_contact * 1000).toLocaleString() : '-'}</div>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">Data © OpenSky Network</div>
            </CardContent>
          </Card>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export default function App() {
  const [states, setStates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [auto, setAuto] = useState(true);
  const [intervalMs, setIntervalMs] = useState(15000); // 15s default (within OpenSky anon limits)
  const [query, setQuery] = useState(""); // flight number / callsign
  const [minAlt, setMinAlt] = useState(0);
  const [country, setCountry] = useState("");
  const [darkMap, setDarkMap] = useState(false);
  const [selected, setSelected] = useState(null);
  const [focusCenter, setFocusCenter] = useState(null);

  const fetchStates = async () => {
    try {
      setLoading(true);
      setError("");
      const url = `${PROXY_URL}${OPEN_SKY_STATES}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseStates(json.states);
      setStates(parsed);
    } catch (e) {
      setError(e?.message || "Failed to load states");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStates();
  }, []);

  useInterval(() => {
    if (auto) fetchStates();
  }, auto ? intervalMs : null);

  // Filters
  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return states.filter((s) => {
      const okAlt = (s.geo_altitude ?? s.baro_altitude ?? 0) >= minAlt;
      const okCountry = country ? (s.origin_country || "").toLowerCase().includes(country.toLowerCase()) : true;
      const okQuery = q ? (s.callsign || "").toUpperCase().includes(q) : true;
      return okAlt && okCountry && okQuery;
    });
  }, [states, minAlt, country, query]);

  // If there is an exact callsign match, compute its center for quick zoom
  useEffect(() => {
    const q = query.trim().toUpperCase();
    if (!q) return;
    const exact = states.find((s) => (s.callsign || "").toUpperCase() === q);
    if (exact && typeof exact.latitude === "number" && typeof exact.longitude === "number") {
      setFocusCenter([exact.latitude, exact.longitude]);
      setSelected(exact);
    }
  }, [query, states]);

  const planeIcon = useMemo(() => {
    // Simple rotated plane marker using a DivIcon
    return (trackDeg) =>
      L.divIcon({
        className: "",
        html: `<div style="transform: rotate(${trackDeg || 0}deg); width: 0; height: 0;">
          <svg viewBox='0 0 24 24' width='20' height='20' style='filter: drop-shadow(0 1px 1px rgba(0,0,0,.3))'>
            <path d='M10.18 9l-6.4-6.4C3.3 2.12 3.66 1 4.7 1h0c.35 0 .69.14.94.39L13 8.76 21.44 7c.31-.07.63.03.86.25.45.45.34 1.2-.24 1.47L15 12l-1.77 8.56c-.06.31-.27.57-.56.71-.6.29-1.3-.12-1.39-.77L10 13 6.28 16.1c-.25.2-.57.28-.88.22-.7-.13-1.07-.94-.7-1.55L10.18 9z' fill='currentColor' />
          </svg>
        </div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
  }, []);

  return (
    <div className="h-screen w-screen bg-background text-foreground">
      <div className="absolute inset-0 grid grid-rows-[auto,1fr]">
        {/* Top Bar */}
        <div className="p-3 md:p-4 flex flex-col gap-3 md:gap-4">
          <div className="flex items-center justify-between">
            <Heading />
            <div className="flex items-center gap-2">
              <Button variant="outline" className="rounded-2xl" onClick={fetchStates} disabled={loading}>
                <RefreshCcw className="w-4 h-4 mr-2" /> Refresh
              </Button>
              <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-muted">
                <Switch checked={auto} onCheckedChange={setAuto} />
                <span className="text-sm">Auto-refresh</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-muted">
                <Sun className="w-4 h-4" />
                <Switch checked={darkMap} onCheckedChange={setDarkMap} />
                <Moon className="w-4 h-4" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3">
            <div className="flex items-center gap-2 px-3 py-2 rounded-2xl border bg-background">
              <Search className="w-4 h-4" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search flight number (callsign), e.g., CAL189, JAL802"
                className="border-0 shadow-none focus-visible:ring-0"
              />
            </div>

            <Card className="rounded-2xl">
              <CardContent className="p-3">
                <div className="flex items-center gap-3">
                  <SlidersHorizontal className="w-4 h-4" />
                  <div className="text-sm min-w-[140px]">Min Altitude (m)</div>
                  <div className="flex-1">
                    <Slider value={[minAlt]} onValueChange={(v) => setMinAlt(v[0])} max={12000} step={500} />
                  </div>
                  <div className="w-16 text-right text-sm tabular-nums">{fmt(minAlt)}</div>
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center gap-2 px-3 py-2 rounded-2xl border bg-background">
              <Input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Filter by origin country (e.g., Taiwan, Japan)"
                className="border-0 shadow-none focus-visible:ring-0"
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-xs text-muted-foreground">Interval: {(intervalMs / 1000).toFixed(0)}s</div>
            <input
              type="range"
              min={5000}
              max={30000}
              step={1000}
              value={intervalMs}
              onChange={(e) => setIntervalMs(parseInt(e.target.value))}
              className="w-56"
            />
            <div className="text-xs text-muted-foreground">{loading ? "Loading…" : error ? `Error: ${error}` : `${filtered.length} planes`}</div>
          </div>
        </div>

        {/* Map */}
        <div className="relative">
          <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} className="h-full w-full z-0">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url={
                darkMap
                  ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                  : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              }
            />
            <MapRefocus center={focusCenter} />

            {filtered.map((p) => (
              <Marker
                key={p.icao24}
                position={[p.latitude, p.longitude]}
                icon={planeIcon(p.true_track)}
                eventHandlers={{ click: () => setSelected(p) }}
              >
                <Popup>
                  <div className="text-sm">
                    <div className="font-semibold">{p.callsign || p.icao24?.toUpperCase()}</div>
                    <div className="text-xs text-muted-foreground">{p.origin_country}</div>
                    <div className="mt-1 text-xs grid grid-cols-2 gap-1">
                      <div>Alt: {fmt(p.geo_altitude ?? p.baro_altitude)} m</div>
                      <div>Spd: {fmt((p.velocity || 0) * 3.6)} km/h</div>
                      <div>Track: {fmt(p.true_track)}°</div>
                      <div>On ground: {p.on_ground ? "Yes" : "No"}</div>
                    </div>
                    <button
                      className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      onClick={() => setSelected(p)}
                    >
                      Details <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>

          <SidePanel selected={selected} onClose={() => setSelected(null)} />
        </div>
      </div>

      {/* Footer */}
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[11px] text-muted-foreground bg-background/80 backdrop-blur px-3 py-1 rounded-full border">
        Data: OpenSky Network — Map: OpenStreetMap & CARTO — Built with React + Leaflet
      </div>
    </div>
  );
}
