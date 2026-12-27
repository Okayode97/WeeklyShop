import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { InputError } from './db.js';

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15000;

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(address, prefix, 'ipv4');

/** Only ordinary public internet addresses, so a link can't reach devices on the home network. */
export function isPublicAddress(address) {
  if (net.isIPv4(address)) return !blocked.check(address, 'ipv4');
  // Global unicast IPv6 is 2000::/3; 2002::/16 and 2001:0::/32 can wrap private IPv4 addresses.
  return net.isIPv6(address) && /^[23][0-9a-f]{3}:/i.test(address) && !/^(?:2002:|2001:(?:0{1,4})?:)/i.test(address);
}

const refuse = () => new InputError('That link points to a private address, so it was not opened.');

// Checked at connection time, so the address that is checked is the one that is used.
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) return callback(refuse());
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function requestOnce(url) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublicAddress(host)) return reject(refuse());
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(url, {
      lookup: publicLookup,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RecipeImporter/1.0)',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
        'Accept-Language': 'en-GB,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
      },
    }, (res) => {
      const status = res.statusCode;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        return resolve({ status, location: res.headers.location });
      }
      const decoder = {
        gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress,
      }[res.headers['content-encoding']]?.();
      const body = decoder ? res.pipe(decoder) : res;
      const chunks = [];
      let size = 0;
      const fail = (error) => { req.destroy(); decoder?.destroy(); reject(error); };
      body.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) fail(new InputError('That page is too large to import.'));
        else chunks.push(chunk);
      });
      body.on('end', () => resolve({ status, text: Buffer.concat(chunks).toString('utf8') }));
      body.on('error', fail);
      if (decoder) res.on('error', fail);
    });
    req.on('error', reject);
  });
}

export async function fetchPage(address) {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop += 1) {
    if (!/^https?:$/.test(url.protocol)) throw new InputError('Links must start with http:// or https://');
    const res = await requestOnce(url);
    if (!res.location) return { ...res, url: url.href };
    url = new URL(res.location, url);
  }
  throw new InputError('That link redirects too many times.');
}
