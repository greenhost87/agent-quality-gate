import { vi as api } from 'vitest';
import * as actual from './repository.js';
api.spyOn(actual, 'Repository');
api.mock('./repository.js');
