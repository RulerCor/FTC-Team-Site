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
  console.info(`Team API ${address} · ${config.mode} · ${address}/openapi.json`);
  if (config.mode === 'demo')
    console.info(
      `仅限本机的临时演示库，关闭即清空。请勿录入真实队员资料。\n  ${address}/api/v1/site\n  ${address}/api/v1/members\n  ${address}/api/v1/resources`,
    );
} catch (error) {
  await app.close();
  throw error;
}
