import { expect, test } from 'bun:test';

test('parse addresses', () => {
  {
    const url = new URL('http://localhost:3000/api');
    expect(url.hostname).toBe('localhost');
    expect(url.protocol).toBe('http:');
    expect(Number(url.port)).toBe(3000);
    expect(url.pathname).toBe('/api');
  }
  {
    const url = new URL('https://example.org:8443/user');
    expect(url.hostname).toBe('example.org');
    expect(url.protocol).toBe('https:');
    expect(Number(url.port)).toBe(8443);
    expect(url.pathname).toBe('/user');
  }
});
