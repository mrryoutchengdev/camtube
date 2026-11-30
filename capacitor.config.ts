import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.camtube.webapp',
  appName: 'CamTube',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'www.youtube-nocookie.com',
      'www.youtube.com',
      'i.ytimg.com',
      '*.googlevideo.com',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
