import { NextRequest, NextResponse } from 'next/server';
import { getWeatherForecast } from '@/lib/weather-service';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const city = searchParams.get('city')?.trim() || undefined;
  const latRaw = searchParams.get('lat');
  const lonRaw = searchParams.get('lon');
  const lat = latRaw !== null ? parseFloat(latRaw) : undefined;
  const lon = lonRaw !== null ? parseFloat(lonRaw) : undefined;

  const data = await getWeatherForecast({ city, lat, lon });
  return NextResponse.json(data);
}
