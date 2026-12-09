import { registrationCountry } from '../src/server/detect/rdap.ts';

const ips = ['85.234.83.209', '66.90.98.34', '211.20.18.216', '23.237.50.28', '2001:49f0:d0b3:ff00::4'];

for (const ip of ips) {
  const started = Date.now();
  const country = await registrationCountry(ip);
  console.log(ip, '->', country, `${Date.now() - started}ms`);
}
