import { saveOrder as save } from './orders.dao';

export function local(save: string) {
  return save;
}

save();
