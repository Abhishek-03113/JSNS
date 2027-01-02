import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';

type ActionProps = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  danger?: boolean;
};

export function Action({label, onPress, disabled, primary, danger}: ActionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({pressed}) => [s.action, primary && s.primary, (pressed || disabled) && {opacity: 0.5}]}
    >
      <Text style={[s.bold, primary && {color: '#fff'}, danger && s.error]}>{label}</Text>
    </Pressable>
  );
}

export function showError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export const s = StyleSheet.create({
  content: {padding: 18, paddingBottom: 40, gap: 16, backgroundColor: '#F7F6F0', flexGrow: 1},
  title: {fontSize: 28, lineHeight: 34, fontWeight: '800', color: '#182F2D', letterSpacing: -0.6},
  subtitle: {fontSize: 19, lineHeight: 26, fontWeight: '700', color: '#182F2D'},
  bold: {fontSize: 15, fontWeight: '700', color: '#104B43'},
  muted: {fontSize: 15, lineHeight: 21, color: '#516866'},
  error: {fontSize: 15, color: '#A42D2D'},
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  card: {
    padding: 16,
    gap: 14,
    backgroundColor: '#fff',
    borderColor: '#E1E6E2',
    borderWidth: 1,
    borderRadius: 20,
  },
  field: {
    borderWidth: 1,
    borderColor: '#BECBC8',
    borderRadius: 12,
    color: '#182F2D',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  action: {
    paddingHorizontal: 14,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#EAF2EF',
  },
  primary: {backgroundColor: '#104B43'},
  label: {fontWeight: '800', fontSize: 12, letterSpacing: 1.4, color: '#104B43'},
  mark: {width: 32, height: 4, backgroundColor: '#EFB557', borderRadius: 2},
});
