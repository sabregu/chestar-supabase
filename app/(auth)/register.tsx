import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { sanitizeHandle, signUpWithProfileAndDog } from '@/services/socialRepository';
import { useAppTheme } from '@/theme/ThemeContext';

export default function RegisterScreen() {
  const { colors } = useAppTheme();

  // Datos de la persona (tutor)
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Datos del perro
  const [dogName, setDogName] = useState('');
  const [dogBreed, setDogBreed] = useState('');
  const [dogAge, setDogAge] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRegister = async () => {
    setErrorMsg(null);
    if (!SUPABASE_CONFIGURED) {
      setErrorMsg('Falta configurar EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY en .env.');
      return;
    }
    if (name.trim().length < 2) {
      setErrorMsg('Ingresá tu nombre.');
      return;
    }
    const cleanHandle = sanitizeHandle(handle);
    if (cleanHandle.length < 2) {
      setErrorMsg('Ingresá un @usuario válido (letras, números, punto o guion bajo).');
      return;
    }
    if (!email.trim().includes('@')) {
      setErrorMsg('Ingresá un email válido.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (dogName.trim().length < 1) {
      setErrorMsg('Ingresá el nombre de tu perro.');
      return;
    }
    const parsedAge = Number.parseInt(dogAge.trim() || '1', 10);
    if (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 35) {
      setErrorMsg('Ingresá una edad válida para tu perro (0 a 35 años).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await signUpWithProfileAndDog({
        name: name.trim(),
        handle: cleanHandle,
        email: email.trim(),
        password,
        dogName: dogName.trim(),
        dogBreed: dogBreed.trim() || 'Mestizo',
        dogAge: parsedAge,
      });

      if (res.needsEmailConfirmation) {
        Alert.alert(
          '¡Cuenta creada! 🐾',
          `Revisá tu correo (${email.trim()}) para confirmar tu cuenta y luego iniciá sesión con tu email y contraseña.`,
          [{ text: 'Ir a Iniciar Sesión', onPress: () => router.replace('/(auth)/login') }],
        );
      } else {
        router.replace('/(tabs)');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(msg);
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
          {/* Header compacto con botón volver + logo */}
          <View style={styles.topRow}>
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'))}
              style={[
                styles.backBtn,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
            </Pressable>

            <View style={styles.logoMiniRow}>
              <View style={[styles.logoMiniFrame, { borderColor: colors.primary + '66' }]}>
                <Image source={CHESTAR_LOGO} style={styles.logoImg} resizeMode="cover" />
              </View>
              <Text style={[styles.brandSmall, { color: colors.text }]}>Chestar</Text>
            </View>
            <View style={{ width: 40 }} />
          </View>

          <Text style={[styles.title, { color: colors.text }]}>Creá tu cuenta</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            Armamos tu perfil de tutor y la ficha de tu perro en un solo paso.
          </Text>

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

          {/* Sección 1: Datos del Tutor */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionIcon, { backgroundColor: colors.primaryContainer }]}>
                <MaterialCommunityIcons name="account-outline" size={18} color={colors.primary} />
              </View>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Tus datos</Text>
            </View>

            <Text style={[styles.label, { color: colors.textMuted }]}>Nombre</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Ej. Sebastián Abregú"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="words"
                style={[styles.input, { color: colors.text }]}
              />
            </View>

            <Text style={[styles.label, { color: colors.textMuted }]}>@usuario</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.atPrefix, { color: colors.primary }]}>@</Text>
              <TextInput
                value={handle}
                onChangeText={(txt) => setHandle(txt.replace(/^@+/, ''))}
                placeholder="seba_abregu"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, { color: colors.text }]}
              />
            </View>

            <Text style={[styles.label, { color: colors.textMuted }]}>Email</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="tu@email.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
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
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Mínimo 6 caracteres"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                style={[styles.input, { color: colors.text }]}
              />
              <Pressable onPress={() => setShowPassword((s) => !s)} hitSlop={8}>
                <MaterialCommunityIcons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>
          </View>

          {/* Sección 2: Datos de tu Perro */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border, marginTop: 14 },
            ]}
          >
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionIcon, { backgroundColor: colors.primaryContainer }]}>
                <MaterialCommunityIcons name="dog" size={18} color={colors.primary} />
              </View>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Tu perro</Text>
            </View>

            <Text style={[styles.label, { color: colors.textMuted }]}>Nombre del perro</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <TextInput
                value={dogName}
                onChangeText={setDogName}
                placeholder="Ej. Chester"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="words"
                style={[styles.input, { color: colors.text }]}
              />
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 2 }}>
                <Text style={[styles.label, { color: colors.textMuted }]}>Raza</Text>
                <View
                  style={[
                    styles.inputWrap,
                    { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                  ]}
                >
                  <TextInput
                    value={dogBreed}
                    onChangeText={setDogBreed}
                    placeholder="Golden Retriever"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="words"
                    style={[styles.input, { color: colors.text }]}
                  />
                </View>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={[styles.label, { color: colors.textMuted }]}>Edad (años)</Text>
                <View
                  style={[
                    styles.inputWrap,
                    { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                  ]}
                >
                  <TextInput
                    value={dogAge}
                    onChangeText={(txt) => setDogAge(txt.replace(/[^0-9]/g, ''))}
                    placeholder="3"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={2}
                    style={[styles.input, { color: colors.text }]}
                  />
                </View>
              </View>
            </View>
          </View>

          <Pressable
            disabled={submitting}
            onPress={handleRegister}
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
                <MaterialCommunityIcons name="paw" size={19} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Crear cuenta y empezar</Text>
              </>
            )}
          </Pressable>

          <View style={styles.footerRow}>
            <Text style={[styles.footerText, { color: colors.textMuted }]}>
              ¿Ya tenés cuenta?
            </Text>
            <Pressable onPress={() => router.replace('/(auth)/login')} hitSlop={8}>
              <Text style={[styles.footerLink, { color: colors.primary }]}>Iniciar sesión</Text>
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
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMiniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoMiniFrame: {
    width: 34,
    height: 34,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F6C344',
    borderWidth: 1.5,
  },
  logoImg: { width: '100%', height: '100%' },
  brandSmall: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  title: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13.5,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 19,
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
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 10,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 13,
    height: 48,
  },
  atPrefix: {
    fontSize: 16,
    fontWeight: '800',
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    marginTop: 20,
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
    marginTop: 18,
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
