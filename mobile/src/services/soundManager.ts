import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

class MobileSoundManager {
  private soundEnabled = true;
  private voiceEnabled = true;
  private vibrationEnabled = true;

  public setPreferences(sound: boolean, voice: boolean, vibration: boolean): void {
    this.soundEnabled = sound;
    this.voiceEnabled = voice;
    this.vibrationEnabled = vibration;
  }

  public triggerTapHaptic(): void {
    if (!this.vibrationEnabled || Platform.OS === 'web') return;
    void Haptics.selectionAsync().catch(() => {});
  }

  public triggerSuccessHaptic(): void {
    if (!this.vibrationEnabled || Platform.OS === 'web') return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }

  public triggerWarningHaptic(): void {
    if (!this.vibrationEnabled || Platform.OS === 'web') return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }

  public speakBall(letter: string, number: number): void {
    if (!this.voiceEnabled || !this.soundEnabled) return;
    try {
      Speech.stop();
      Speech.speak(`${letter} ${number}`, {
        language: 'en-US',
        rate: 1.0,
        pitch: 1.05,
      });
    } catch {
      // Ignore speech synthesizer unavailability
    }
  }

  public speakAnnouncement(text: string): void {
    if (!this.voiceEnabled || !this.soundEnabled) return;
    try {
      Speech.stop();
      Speech.speak(text, { language: 'en-US', rate: 0.98 });
    } catch {
      // Ignore
    }
  }
}

export const mobileSoundManager = new MobileSoundManager();
