const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');
const { version } = require('./package.json');

function withAndroidWindowPolicy(config) {
  config = withAndroidManifest(config, (config) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
    activity.$['android:screenOrientation'] = '@integer/alif_screen_orientation';
    // Drop the earlier launcher-only setting when regenerating an existing Android project.
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    AndroidConfig.Manifest.removeMetaDataItemFromMainApplication(application, 'DEV_CLIENT_TRY_TO_LAUNCH_LAST_BUNDLE');
    return config;
  });
  return withDangerousMod(config, ['android', async (config) => {
    const res = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res');
    // Match the device's smallest width, so rotating a phone does not unlock it.
    for (const [directory, orientation] of [['values', 1], ['values-sw600dp', -1]]) {
      const destination = path.join(res, directory);
      await fs.mkdir(destination, { recursive: true });
      await fs.writeFile(
        path.join(destination, 'alif_orientation.xml'),
        `<resources><integer name="alif_screen_orientation">${orientation}</integer></resources>\n`,
      );
    }
    return config;
  }]);
}

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'qa', 'preview', 'production'].includes(variant)) {
    throw new Error(`Unknown APP_VARIANT: ${variant}`);
  }
  const standalone = variant !== 'development';
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (standalone) {
    const url = apiUrl && URL.canParse(apiUrl) ? new URL(apiUrl) : null;
    if (!url || url.protocol !== 'https:' || url.pathname.replace(/\/$/, '') !== '/api/v1'
      || url.username || url.password || url.search || url.hash) {
      throw new Error('A standalone build needs EXPO_PUBLIC_API_URL=https://<host>/api/v1');
    }
  }
  const versionCode = Number(process.env.ANDROID_VERSION_CODE ?? 1);
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000
    || (standalone && !process.env.ANDROID_VERSION_CODE)) {
    throw new Error('Set ANDROID_VERSION_CODE to a positive Google Play version code.');
  }

  const projectId = process.env.EXPO_PROJECT_ID?.trim();
  const googleServicesFile = process.env.GOOGLE_SERVICES_FILE;
  return withAndroidWindowPolicy({
    ...config,
    version,
    android: {
      ...config.android,
      ...(variant === 'qa' && { package: `${config.android.package}.qa` }),
      versionCode,
      ...(googleServicesFile && { googleServicesFile }),
    },
    extra: {
      ...config.extra,
      ...(apiUrl && { apiUrl }),
      ...(projectId && { eas: { projectId } }),
    },
  });
};
