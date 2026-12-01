import http from 'node:http';

http.createServer((req, res) => {
  const health = req.url === '/healthz';
  res.writeHead(health ? 200 : 503, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(health ? {} : { 'Retry-After': '300' }),
  });
  res.end(health ? 'Údržba' : 'Slotiva je dočasně vypnutá kvůli údržbě. Zkuste to později.');
}).listen(Number(process.env.PORT) || 3000);
