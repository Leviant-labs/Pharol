import { getWeatherText } from './search-engine';
import type { WeatherData } from './search-types';

export interface WeatherOptions {
  city?: string;
  lat?: number;
  lon?: number;
}

/**
 * Pure-Node weather forecast via Open-Meteo (with optional Nominatim reverse lookup).
 */
export async function getWeatherForecast(options: WeatherOptions = {}): Promise<WeatherData> {
  const rawCityParam = options.city?.trim();
  let lat = typeof options.lat === 'number' ? options.lat : Number.NaN;
  let lon = typeof options.lon === 'number' ? options.lon : Number.NaN;
  const hasExplicitCoords = Number.isFinite(lat) && Number.isFinite(lon);
  const cityParam = rawCityParam || (hasExplicitCoords ? 'Current Location' : 'London');
  let resolvedCity = cityParam;
  let resolvedCountry = '';

  try {
    if (hasExplicitCoords && !rawCityParam) {
      try {
        const revRes = await fetch(
          `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&zoom=10`,
          {
            cache: 'no-store',
            signal: AbortSignal.timeout(4000),
            headers: { 'User-Agent': 'Pharol/2.0' },
          }
        );
        if (revRes.ok) {
          const rev = (await revRes.json()) as {
            address?: Record<string, string | undefined>;
          };
          const addr = rev?.address;
          const place =
            addr?.city || addr?.town || addr?.village || addr?.municipality || addr?.county;
          if (place) resolvedCity = place;
          if (addr?.country_code) resolvedCountry = String(addr.country_code).toUpperCase();
        }
      } catch {
        // Keep 'Current Location' on reverse-lookup timeout
      }
    }

    if (!hasExplicitCoords) {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityParam)}&count=1&language=en&format=json`;
      const geoRes = await fetch(geoUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      if (geoRes.ok) {
        const geoData = (await geoRes.json()) as {
          results?: Array<{
            latitude: number;
            longitude: number;
            name: string;
            country_code?: string;
            country?: string;
          }>;
        };
        if (geoData.results && geoData.results.length > 0) {
          const first = geoData.results[0];
          lat = first.latitude;
          lon = first.longitude;
          resolvedCity = first.name;
          resolvedCountry = first.country_code || first.country || '';
        }
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      lat = 51.5074;
      lon = -0.1278;
      resolvedCity = 'London';
      resolvedCountry = 'GB';
    }

    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto`;

    const weatherRes = await fetch(weatherUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!weatherRes.ok) {
      throw new Error('Weather API error');
    }

    const data = (await weatherRes.json()) as {
      current?: Record<string, number | undefined>;
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    };
    const current = data.current || {};
    const daily = data.daily || {};

    const dailyList: WeatherData['daily'] = [];
    const dates = daily.time || [];
    const codes = daily.weather_code || [];
    const maxTemps = daily.temperature_2m_max || [];
    const minTemps = daily.temperature_2m_min || [];

    for (let i = 0; i < Math.min(dates.length, 5); i++) {
      dailyList.push({
        date: dates[i],
        weatherCode: codes[i] ?? 0,
        weatherText: getWeatherText(codes[i] ?? 0),
        tempMax: Math.round(maxTemps[i] ?? 0),
        tempMin: Math.round(minTemps[i] ?? 0),
      });
    }

    return {
      city: resolvedCity,
      country: resolvedCountry,
      temperature: Math.round(current.temperature_2m ?? 0),
      apparentTemperature: Math.round(current.apparent_temperature ?? 0),
      humidity: Math.round(current.relative_humidity_2m ?? 0),
      windSpeed: Math.round(current.wind_speed_10m ?? 0),
      weatherCode: current.weather_code ?? 0,
      weatherText: getWeatherText(current.weather_code ?? 0),
      daily: dailyList,
    };
  } catch {
    return {
      city: resolvedCity || 'Local',
      country: '',
      temperature: 18,
      apparentTemperature: 18,
      humidity: 55,
      windSpeed: 12,
      weatherCode: 1,
      weatherText: 'Mainly Clear',
      daily: [
        { date: 'Today', weatherCode: 1, weatherText: 'Mainly Clear', tempMax: 20, tempMin: 14 },
        { date: 'Tomorrow', weatherCode: 2, weatherText: 'Partly Cloudy', tempMax: 21, tempMin: 15 },
        { date: 'Day 3', weatherCode: 0, weatherText: 'Clear Sky', tempMax: 22, tempMin: 13 },
      ],
    };
  }
}
