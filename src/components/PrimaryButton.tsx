import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { COLORS } from '@/constants';

interface Props {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'instagram';
  loading?: boolean;
  disabled?: boolean;
  big?: boolean;
  style?: StyleProp<ViewStyle>;
}

const BG: Record<NonNullable<Props['variant']>, string> = {
  primary: COLORS.primary,
  secondary: COLORS.surface,
  danger: COLORS.danger,
  instagram: COLORS.instagram,
};

export function PrimaryButton({ title, onPress, variant = 'primary', loading, disabled, big, style }: Props) {
  const isSecondary = variant === 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        big && styles.big,
        { backgroundColor: BG[variant], opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        isSecondary && styles.secondary,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isSecondary ? COLORS.primary : '#FFF'} />
      ) : (
        <Text style={[styles.text, big && styles.bigText, isSecondary && { color: COLORS.primaryDark }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    borderRadius: 16,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  big: { minHeight: 68, borderRadius: 22 },
  secondary: { borderWidth: 1.5, borderColor: COLORS.border, elevation: 0 },
  text: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  bigText: { fontSize: 20, fontWeight: '800' },
});
