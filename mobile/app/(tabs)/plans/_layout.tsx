import { Stack } from 'expo-router';
import { useTheme } from '@/theme/ThemeProvider';

export default function PlansStack() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.canvas } }} />;
}
