import { AudioSession, registerGlobals } from '@livekit/react-native';
import { AppState } from 'react-native';

// Must run before any LiveKit module is used (index.ts imports this first).
registerGlobals();

const startAudio = () => {
  void AudioSession.startAudioSession().catch(() => undefined);
};
const stopAudio = () => {
  void AudioSession.stopAudioSession().catch(() => undefined);
};

startAudio();
AppState.addEventListener('change', (state) => {
  if (state === 'active') startAudio();
  else if (state === 'background') stopAudio();
});
