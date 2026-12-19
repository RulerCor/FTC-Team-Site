import { buildApp } from './app.js';
import { settings } from './core/config.js';

const config = await settings(process.argv.includes('--demo'));
const { app } = await buildApp(config);
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, () => {
    void app.close();
  });
try {
  const address = await app.listen({ host: config.host, port: config.port });
  console.info(`Modular Website Platform API ${address} · ${config.mode} · ${address}/openapi.json`);
  if (config.mode === 'demo') {
    console.info('本机临时演示库，关闭即清空。请勿录入真实资料。');
    for (const route of ['site', 'resolve?path=/', 'posts']) console.info(`  ${address}/api/v1/${route}`);
    for (const [route, enabled] of Object.entries(config.features))
      if (enabled) console.info(`  ${address}/api/v1/${route}`);
  }
} catch (error) {
  await app.close();
  throw error;
}
