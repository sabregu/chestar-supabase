import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/theme/ThemeContext';

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const CHESTAR_LOGO = require('../../assets/chestar-logo.png');

interface PawPalsHeaderProps {
  title?: string;
  subtitle?: string;
  avatarUri?: string;
  onSearchPress?: () => void;
  onFilterPress?: () => void;
  filterLabel?: string;
  filterActive?: boolean;
  onNotificationsPress?: () => void;
}

export function PawPalsHeader({
  title = 'Chestar',
  subtitle,
  avatarUri,
  onSearchPress,
  onFilterPress,
  filterLabel,
  filterActive,
  onNotificationsPress,
}: PawPalsHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insets.top + 8,
          backgroundColor: colors.headerBg,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.row}>
        <View style={styles.left}>
          <View
            style={[
              styles.logoBadge,
              {
                backgroundColor: '#F6C344',
                borderColor: colors.primary + '55',
              },
            ]}
          >
            <Image source={CHESTAR_LOGO} style={styles.logoImage} resizeMode="cover" />
          </View>
          <View>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            {subtitle ? (
              <Text style={[styles.subtitle, { color: colors.accentLight }]}>{subtitle}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.right}>
          {onSearchPress && (
            <Pressable
              accessibilityLabel="Buscar"
              onPress={onSearchPress}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialCommunityIcons name="magnify" size={21} color={colors.textMuted} />
            </Pressable>
          )}
          {onFilterPress && (
            <Pressable
              accessibilityLabel={filterLabel ? `Filtro: ${filterLabel}` : 'Filtrar'}
              onPress={onFilterPress}
              style={({ pressed }) => [
                filterLabel ? styles.filterPillBtn : styles.iconBtn,
                {
                  backgroundColor: filterActive ? colors.primaryContainer : colors.surfaceHigh,
                  borderColor: filterActive ? colors.primary : colors.border,
                },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialCommunityIcons
                name="tune-variant"
                size={17}
                color={filterActive ? colors.primary : colors.accentLight}
              />
              {filterLabel ? (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.filterPillText,
                    { color: filterActive ? colors.primary : colors.accentLight },
                  ]}
                >
                  {filterLabel}
                </Text>
              ) : null}
            </Pressable>
          )}
          {onNotificationsPress && (
            <Pressable
              accessibilityLabel="Notificaciones"
              onPress={onNotificationsPress}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                pressed && { opacity: 0.8 },
              ]}
            >
              <MaterialCommunityIcons name="bell-outline" size={20} color={colors.textMuted} />
            </Pressable>
          )}
          <Pressable
            accessibilityLabel="Ir a perfil"
            onPress={() => router.push('/(tabs)/profile')}
            style={({ pressed }) => [
              styles.avatarBtn,
              { backgroundColor: colors.primary },
              pressed && { transform: [{ scale: 0.95 }] },
            ]}
          >
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImg} />
            ) : (
              <MaterialCommunityIcons name="account" size={20} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillBtn: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 19,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  filterPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
});
