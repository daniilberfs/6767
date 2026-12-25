const net = require('net');
const origListen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  let cb;
  if (typeof args[args.length - 1] === 'function') {
    cb = args.pop();
  }

  const envPort = process.env.PORT ? Number(process.env.PORT) : 8080;
  const host = '0.0.0.0';

  if (args.length === 0) {
    args = [envPort, host];
  } else if (typeof args[0] === 'object' && args[0] !== null) {
    args[0] = { ...args[0], port: envPort, host };
  } else if (
    typeof args[0] === 'number' ||
    (typeof args[0] === 'string' && !isNaN(Number(args[0])))
  ) {
    args[0] = envPort;
    if (typeof args[1] === 'string') {
      args[1] = host;
    } else {
      args.splice(1, 0, host);
    }
  } else if (typeof args[0] === 'string') {
    args = [envPort, host];
  }

  if (cb) args.push(cb);
  return origListen.apply(this, args);
};
