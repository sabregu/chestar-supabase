import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CHESTAR_LOGO } from '@/components/PawPalsHeader';
import { SUPABASE_CONFIGURED } from '@/lib/supabase';
import { signInWithEmail } from '@/services/socialRepository';
import { useAppTheme } from '@/theme/ThemeContext';

export default function LoginScreen() {
  const { colors } = useAppTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLogin = async () => {
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Ingresá un correo electrónico válido.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Ingresá tu contraseña (mínimo 6 caracteres).');
      return;
    }
    if (!SUPABASE_CONFIGURED) {
      setErrorMsg('Falta configurar EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY en .env.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmail(trimmedEmail, password);
      router.replace('/(tabs)');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.toLowerCase().includes('invalid login credentials')) {
        setErrorMsg('Email o contraseña incorrectos. Revisá tus datos e intentá de nuevo.');
      } else if (msg.toLowerCase().includes('email not confirmed')) {
        setErrorMsg('Confirmá tu email desde el correo que te enviamos antes de iniciar sesión.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Marca Chestar */}
          <View style={styles.brandBlock}>
            <View
              style={[
                styles.logoFrame,
                {
                  borderColor: colors.primary + '88',
                  shadowColor: colors.primary,
                },
              ]}
            >
              <Image source={CHESTAR_LOGO} style={styles.logoImg} resizeMode="cover" />
            </View>
            <Text style={[styles.brandTitle, { color: colors.text }]}>Chestar</Text>
            <Text style={[styles.brandSub, { color: colors.textMuted }]}>
              Paseos 3D, manada en vivo y recaps con tu perro
            </Text>
          </View>

          {/* Tarjeta Nocturne Canine M3 */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.cardHeader}>
              <View
                style={[
                  styles.badgePill,
                  { backgroundColor: colors.primaryContainer, borderColor: colors.primary + '55' },
                ]}
              >
                <MaterialCommunityIcons name="paw" size={14} color={colors.primary} />
                <Text style={[styles.badgeText, { color: colors.accentLight }]}>
                  INICIAR SESIÓN
                </Text>
              </View>
              <Text style={[styles.cardHeading, { color: colors.text }]}>
                ¡Qué bueno verte de nuevo!
              </Text>
            </View>

            {errorMsg && (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: colors.danger + '1A', borderColor: colors.danger + '66' },
                ]}
              >
                <MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
              </View>
            )}

            <Text style={[styles.label, { color: colors.textMuted }]}>Email</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="email-outline" size={19} color={colors.textMuted} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="tu@email.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                returnKeyType="next"
                style={[styles.input, { color: colors.text }]}
              />
            </View>

            <Text style={[styles.label, { color: colors.textMuted }]}>Contraseña</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="lock-outline" size={19} color={colors.textMuted} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Tu contraseña"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                returnKeyType="done"
                onSubmitEditing={handleLogin}
                style={[styles.input, { color: colors.text }]}
              />
              <Pressable
                onPress={() => setShowPassword((s) => !s)}
                hitSlop={8}
                accessibilityLabel="Mostrar u ocultar contraseña"
              >
                <MaterialCommunityIcons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>

            <Pressable
              disabled={submitting}
              onPress={handleLogin}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: submitting ? 0.7 : pressed ? 0.88 : 1,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <MaterialCommunityIcons name="login" size={19} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Entrar a Chestar</Text>
                </>
              )}
            </Pressable>
          </View>

          {/* Ir a Crear Cuenta */}
          <View style={styles.footerRow}>
            <Text style={[styles.footerText, { color: colors.textMuted }]}>
              ¿Todavía no tenés cuenta?
            </Text>
            <Pressable onPress={() => router.push('/(auth)/register')} hitSlop={8}>
              <Text style={[styles.footerLink, { color: colors.primary }]}>Crear cuenta</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 28,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 26,
  },
  logoFrame: {
    width: 84,
    height: 84,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#F6C344',
    borderWidth: 2,
    marginBottom: 14,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 8,
  },
  logoImg: { width: '100%', height: '100%' },
  brandTitle: {
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  brandSub: {
    fontSize: 13.5,
    marginTop: 5,
    textAlign: 'center',
  },
  card: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
  },
  cardHeader: {
    marginBottom: 16,
  },
  badgePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 10,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  cardHeading: {
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 10,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    height: 52,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  primaryBtn: {
    marginTop: 22,
    height: 54,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 22,
  },
  footerText: {
    fontSize: 14,
    fontWeight: '500',
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '800',
  },
});
