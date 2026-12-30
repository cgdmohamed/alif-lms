const { AndroidConfig, CodeGenerator, withAndroidManifest, withMainActivity } = require('expo/config-plugins');
const { version } = require('./package.json');

function withAndroidImmersiveMode(config) {
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== 'kt') {
      throw new Error('Android immersive mode requires a Kotlin MainActivity.');
    }
    const immersivePolicy = CodeGenerator.mergeContents({
      src: config.modResults.contents,
      tag: 'alif-android-immersive-mode',
      anchor: /override fun onCreate\(/,
      offset: 0,
      comment: '//',
      newSrc: `  private fun applyImmersiveMode() {
    val controller = androidx.core.view.WindowInsetsControllerCompat(window, window.decorView)
    controller.systemBarsBehavior =
      androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    controller.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars())
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) applyImmersiveMode()
  }
`,
    });
    config.modResults.contents = CodeGenerator.mergeContents({
      src: immersivePolicy.contents,
      tag: 'alif-android-initial-immersive-mode',
      anchor: /super\.onCreate\(null\)/,
      offset: 1,
      comment: '//',
      newSrc: '    applyImmersiveMode()',
    }).contents;
    return config;
  });
}

function withAndroidWindowPolicy(config) {
  config = withAndroidManifest(config, (config) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
    activity.$['android:screenOrientation'] = 'unspecified';
    return config;
  });
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== 'kt') {
      throw new Error('The Android window policy requires a Kotlin MainActivity.');
    }
    // Manifest attributes cannot reference resources that vary by screen width.
    const { contents } = config.modResults;
    const orientationPolicy = CodeGenerator.mergeContents({
      src: contents,
      tag: 'alif-android-window-policy',
      anchor: /override fun onCreate\(/,
      offset: 0,
      comment: '//',
      newSrc: `  private fun applyWindowOrientation(config: android.content.res.Configuration) {
    // Smallest width stays stable during rotation and tracks foldable screen changes.
    val orientation = if (config.smallestScreenWidthDp < 600) {
      android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    } else {
      android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
    if (requestedOrientation != orientation) {
      requestedOrientation = orientation
    }
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    applyWindowOrientation(newConfig)
  }
`,
    });
    config.modResults.contents = CodeGenerator.mergeContents({
      src: orientationPolicy.contents,
      tag: 'alif-android-initial-orientation',
      anchor: /super\.onCreate\(null\)/,
      offset: 0,
      comment: '//',
      newSrc: '    applyWindowOrientation(resources.configuration)',
    }).contents;
    return config;
  });
}

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'production'].includes(variant)) {
    throw new Error(`Unknown APP_VARIANT: ${variant}`);
  }
  const production = variant === 'production';
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (production) {
    const url = apiUrl && URL.canParse(apiUrl) ? new URL(apiUrl) : null;
    if (!url || url.protocol !== 'https:' || url.pathname.replace(/\/$/, '') !== '/api/v1'
      || url.username || url.password || url.search || url.hash) {
      throw new Error('A production build needs EXPO_PUBLIC_API_URL=https://<host>/api/v1');
    }
  }
  const versionCode = Number(process.env.ANDROID_VERSION_CODE ?? 1);
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000
    || (production && !process.env.ANDROID_VERSION_CODE)) {
    throw new Error('Set ANDROID_VERSION_CODE to a positive Google Play version code.');
  }

  const projectId = process.env.EXPO_PROJECT_ID?.trim();
  const googleServicesFile = process.env.GOOGLE_SERVICES_FILE;
  return withAndroidImmersiveMode(withAndroidWindowPolicy({
    ...config,
    version,
    android: {
      ...config.android,
      versionCode,
      ...(googleServicesFile && { googleServicesFile }),
    },
    extra: {
      ...config.extra,
      ...(apiUrl && { apiUrl }),
      ...(projectId && { eas: { projectId } }),
    },
  }));
};
