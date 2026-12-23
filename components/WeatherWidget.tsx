'use client';

import React, { useEffect, useState } from 'react';
import {
  Cloud,
  Sun,
  CloudRain,
  Wind,
  Droplets,
  MapPin,
  RefreshCw,
  Check,
  LocateFixed,
} from 'lucide-react';
import { SearchRegion, WeatherData } from '@/lib/search-types';
import { setStoredWeatherCity } from '@/lib/local-storage';

const REGION_DEFAULT_CITY: Record<Exclude<SearchRegion, 'auto'>, string> = {
  'pt-PT': 'Lisbon',
  'pt-BR': 'São Paulo',
  'es-ES': 'Madrid',
  'fr-FR': 'Paris',
  'de-DE': 'Berlin',
  'en-US': 'New York',
  'en-GB': 'London',
  global: 'London',
};

function resolveRegionDefaultCity(region: SearchRegion = 'auto'): string {
  if (region !== 'auto' && REGION_DEFAULT_CITY[region]) {
    return REGION_DEFAULT_CITY[region];
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    const lang = navigator.language.toLowerCase();
    if (lang.startsWith('pt-br')) return 'São Paulo';
    if (lang.startsWith('pt')) return 'Lisbon';
    if (lang.startsWith('es')) return 'Madrid';
    if (lang.startsWith('fr')) return 'Paris';
    if (lang.startsWith('de')) return 'Berlin';
    if (lang === 'en-us') return 'New York';
  }
  return 'London';
}

interface WeatherWidgetProps {
  region?: SearchRegion;
}

export function WeatherWidget({ region = 'auto' }: WeatherWidgetProps) {
  const [city, setCity] = useState('London');
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [inputCity, setInputCity] = useState('London');
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [geoStatus, setGeoStatus] = useState<string | null>(null);

  const fetchWeather = async (targetCity: string) => {
    setLoading(true);
    setGeoStatus(null);
    try {
      const res = await fetch(`/api/weather?city=${encodeURIComponent(targetCity)}`);
      if (res.ok) {
        const data: WeatherData = await res.json();
        setWeather(data);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const manualCity =
      typeof window !== 'undefined' ? localStorage.getItem('searx_weather_city')?.trim() : '';
    const targetCity = manualCity || resolveRegionDefaultCity(region);

    fetch(`/api/weather?city=${encodeURIComponent(targetCity)}`)
      .then((res) => res.json())
      .then((data: WeatherData) => {
        if (active) {
          setCity(targetCity);
          setInputCity(targetCity);
          setWeather(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setCity(targetCity);
          setInputCity(targetCity);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [region]);

  const handleUseLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('Geolocation unavailable');
      return;
    }
    setLoading(true);
    setGeoStatus(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `/api/weather?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`
          );
          if (res.ok) {
            const data: WeatherData = await res.json();
            setWeather(data);
            setCity(data.city);
            setInputCity(data.city);
            setStoredWeatherCity(data.city);
          }
        } catch {
          setGeoStatus('Weather lookup failed');
        } finally {
          setLoading(false);
        }
      },
      () => {
        setLoading(false);
        setGeoStatus('Location permission denied');
      },
      { timeout: 6000, maximumAge: 600_000 }
    );
  };

  const handleCitySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputCity.trim()) {
      const newCity = inputCity.trim();
      setCity(newCity);
      setStoredWeatherCity(newCity);
      setIsEditing(false);
      fetchWeather(newCity);
    }
  };

  const convertTemp = (celsius: number) => {
    if (tempUnit === 'F') return Math.round((celsius * 9) / 5 + 32);
    return Math.round(celsius);
  };

  const getWeatherIcon = (text: string) => {
    const t = text.toLowerCase();
    if (t.includes('rain') || t.includes('drizzle')) {
      return <CloudRain className="h-7 w-7 text-[var(--accent-primary)]" />;
    }
    if (t.includes('clear') || t.includes('sunny')) {
      return <Sun className="h-7 w-7 text-[var(--accent-warm)]" />;
    }
    return <Cloud className="h-7 w-7 text-[var(--ink-dim)]" />;
  };

  return (
    <div className="silk-card silk-card-sm h-full p-6 flex flex-col justify-between">
      <div className="silk-index pb-3">01 / Weather</div>
      <div className="flex items-center justify-between pb-4 gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)] min-w-0">
          <MapPin className="h-4 w-4 text-[var(--ink-dim)] shrink-0" />
          {isEditing ? (
            <form onSubmit={handleCitySubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={inputCity}
                onChange={(e) => setInputCity(e.target.value)}
                placeholder="City name"
                className="silk-input w-32 px-3 py-1 text-sm text-[var(--ink)]"
                autoFocus
              />
              <button type="submit" aria-label="Save city" className="silk-ctl silk-ctl-icon text-[var(--ink)]">
                <Check className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="hover:underline flex items-center gap-1.5 truncate"
              title="Click to change local weather city"
            >
              <span className="truncate">{weather?.city || city}</span>
              {weather?.country && (
                <span className="text-xs font-normal text-[var(--ink-dim)] shrink-0">{weather.country}</span>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleUseLocation}
            className="silk-ctl silk-ctl-icon text-[var(--ink)]"
            aria-label="Use my location"
            title="Use current browser location"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setTempUnit(tempUnit === 'C' ? 'F' : 'C')}
            className="silk-ctl silk-ctl-sm font-mono text-[var(--ink)]"
          >
            °{tempUnit}
          </button>
          <button
            type="button"
            onClick={() => fetchWeather(city)}
            className="silk-ctl silk-ctl-icon text-[var(--ink)]"
            aria-label="Refresh weather"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {geoStatus && (
        <div className="pb-2.5 text-xs text-[var(--accent-warm)]">{geoStatus}</div>
      )}

      {loading && !weather ? (
        <div className="silk-well flex-1 flex items-center justify-center p-6 text-center text-sm text-[var(--ink-dim)]">
          Loading forecast...
        </div>
      ) : weather ? (
        <div className="flex-1 flex flex-col justify-between">
          <div className="silk-well p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                {getWeatherIcon(weather.weatherText)}
                <div>
                  <div className="text-4xl font-bold tracking-tight text-[var(--ink)] tabular-nums leading-none">
                    {convertTemp(weather.temperature)}°{tempUnit}
                  </div>
                  <div className="mt-1.5 text-sm text-[var(--ink-dim)]">
                    {weather.weatherText}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 silk-hairline flex items-center justify-between text-[0.8125rem] text-[var(--ink-dim)]">
              <div className="flex items-center gap-1.5">
                <Wind className="h-3.5 w-3.5 text-[var(--ink-faint)]" />
                <span className="tabular-nums">{weather.windSpeed} km/h</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Droplets className="h-3.5 w-3.5 text-[var(--ink-faint)]" />
                <span className="tabular-nums">{weather.humidity}%</span>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-4 gap-2 pt-1 text-center">
            {weather.daily.slice(1, 5).map((d, i) => (
              <div key={i} className="space-y-1">
                <div className="silk-url text-[var(--ink-faint)]">
                  {d.date.length > 5 ? d.date.slice(5) : d.date}
                </div>
                <div className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {convertTemp(d.tempMax)}°
                </div>
                <div className="text-xs text-[var(--ink-dim)] tabular-nums">
                  {convertTemp(d.tempMin)}°
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}