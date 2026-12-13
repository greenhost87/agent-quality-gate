import { createClient } from '../driver';

export function listOrders(url: string) {
  return createClient(url, 1)`SELECT id FROM orders`;
}
