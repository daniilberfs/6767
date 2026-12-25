const net = require('net');
const origListen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  let cb;
  if (typeof args[args.length - 1] === 'function') {
    cb = args.pop();
  }

  const envPort = process.env.PORT ? Number(process.env.PORT) : null;

  if (args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    args[0] = { ...args[0], host: '0.0.0.0' };
    if (envPort) args[0].port = envPort;
  } else if (args.length > 0 && args[0] !== undefined && args[0] !== null && !isNaN(Number(args[0]))) {
    if (envPort) args[0] = envPort;
    if (typeof args[1] === 'string') {
      args[1] = '0.0.0.0';
    } else {
      args.splice(1, 0, '0.0.0.0');
    }
  } else {
    args = [envPort || 3000, '0.0.0.0'];
  }

  if (cb) args.push(cb);
  return origListen.apply(this, args);
};
