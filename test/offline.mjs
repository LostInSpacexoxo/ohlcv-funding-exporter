// Loaded before every offline test and inherited by its CLI subprocesses.
import net from 'node:net';
import { fileURLToPath } from 'node:url';
net.Socket.prototype.connect = function () {
  throw new Error('TCP disabled in offline tests');
};
process.env.NODE_OPTIONS = [
  process.env.NODE_OPTIONS,
  '--import',
  JSON.stringify(fileURLToPath(import.meta.url)),
]
  .filter(Boolean)
  .join(' ');
