import { createApp } from './app.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { logger } from './middleware/logger.js';
import { recoverPendingRecordingFinalizations } from './modules/live/recording-control.service.js';
import {
  startNotificationScheduler,
  stopNotificationScheduler,
} from './modules/notifications/notification.scheduler.js';
import { realtime } from './modules/realtime/realtime.js';

const app = createApp();

async function main() {
  await prisma.$connect();
  await recoverPendingRecordingFinalizations().catch((error) => {
    logger.warn(
      { event: 'recording_recovery_startup_failed', message: (error as Error).message },
      'Could not recover recording finalizations at startup',
    );
  });
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'Server listening');
  });
  realtime.attach(server);
  startNotificationScheduler();

  const shutdown = async () => {
    stopNotificationScheduler();
    realtime.close();
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  logger.error(error, 'Failed to start server');
  process.exit(1);
});
