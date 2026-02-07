import { createEnhancedRouter } from '@tamyla/clodo-framework';

async function run() {
  try {
    console.log('Calling createEnhancedRouter()...');
    const router = await createEnhancedRouter();
    console.log('createEnhancedRouter returned:', typeof router);
    try {
      console.log('Router keys:', Object.keys(router));
    } catch (e) {
      console.log('Could not list keys on router:', e && e.message);
    }
    console.log('router.get typeof:', typeof router.get);
    console.log('router.use typeof:', typeof router.use);

    if (!router || typeof router.get !== 'function') {
      console.error('Router appears invalid or missing .get — possible Clodo bug or runtime mismatch');
      process.exitCode = 2;
      return;
    }

    console.log('Router has .get — basic check passed');
  } catch (error) {
    console.error('Error while creating router:', error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}

run();
