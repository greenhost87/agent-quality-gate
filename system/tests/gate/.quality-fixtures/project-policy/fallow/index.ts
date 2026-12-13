import { run } from './one.js';
import { run as other } from './two.js';
import external from 'undeclared-package';

console.log(run, other, external);
