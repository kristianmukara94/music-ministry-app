// Face ID / Touch ID / fingerprint unlock of a stored, still-valid session. The device passcode is allowed as the fallback. A failed or
// cancelled prompt keeps the session stored and simply stays on the sign-in screen.
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export interface BiometricSupport {
  available: boolean;
  /** "Face ID", "Touch ID", "Fingerprint", "Face unlock" or "Biometrics", for labels. */
  label: string;
  kind: 'face' | 'fingerprint' | 'other';
}

export async function biometricSupport(): Promise<BiometricSupport> {
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    const label = Platform.OS === 'ios' ? (face ? 'Face ID' : finger ? 'Touch ID' : 'Biometrics') : face ? 'Face unlock' : finger ? 'Fingerprint' : 'Biometrics';
    return { available: hardware && enrolled, label, kind: face ? 'face' : finger ? 'fingerprint' : 'other' };
  } catch {
    return { available: false, label: 'Biometrics', kind: 'other' };
  }
}

/** Asks for biometrics (or the device passcode). True only on success. */
export async function unlockWithBiometrics(reason = 'Unlock APCCMMA'): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
      fallbackLabel: 'Use passcode',
    });
    return result.success;
  } catch {
    return false;
  }
}
