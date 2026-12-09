import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import type { ErrorBoundaryProps } from 'expo-router';
import { fonts } from '@/lib/fonts';

/**
 * Shown instead of a blank app when a screen fails to draw. Route files export it as
 * `ErrorBoundary`; `retry` mounts that route again. Uses no app context, which may be what failed.
 */
export function ErrorScreen({ retry }: ErrorBoundaryProps) {
  // A failure during startup would otherwise stay hidden behind the native splash
  useEffect(() => { SplashScreen.hideAsync().catch(() => {}); }, []);
  return (
    <View style={s.page}>
      <Text style={s.title}>Something went wrong</Text>
      <Text style={s.text}>Please try again. If it keeps happening, close the app and open it again.</Text>
      <Pressable onPress={retry} accessibilityRole="button" style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }]}>
        <Text style={s.btnText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#fff' },
  title: { fontFamily: fonts.extrabold, fontSize: 20, color: '#111827', textAlign: 'center' },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: '#6b7280', textAlign: 'center', marginTop: 8 },
  btn: { marginTop: 24, paddingVertical: 14, paddingHorizontal: 36, borderRadius: 14, backgroundColor: '#a855f7' },
  btnText: { fontFamily: fonts.bold, fontSize: 15, color: '#fff' },
});
