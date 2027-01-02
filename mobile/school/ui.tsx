import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type KeyboardTypeOptions,
  View,
} from 'react-native';
import type {Api} from '../api';

export const s = StyleSheet.create({
  page: {padding: 18, gap: 14, paddingBottom: 48},
  row: {flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap'},
  card: {
    backgroundColor: 'white',
    borderRadius: 18,
    padding: 16,
    gap: 10,
    borderColor: '#E4E6DE',
    borderWidth: 1,
  },
  title: {color: '#182F2D', fontSize: 23, fontWeight: '700'},
  label: {color: '#182F2D', fontSize: 17, fontWeight: '600'},
  note: {color: '#506867', fontSize: 14, lineHeight: 21},
  field: {
    borderRadius: 12,
    borderColor: '#A4B5AE',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 17,
    color: '#182F2D',
    minHeight: 48,
  },
  button: {
    borderRadius: 14,
    paddingHorizontal: 15,
    paddingVertical: 12,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export function Action({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => [
        s.button,
        {backgroundColor: primary ? '#104B43' : '#E6F0EB', opacity: disabled ? 0.45 : pressed ? 0.7 : 1},
      ]}
    >
      <Text style={{color: primary ? '#FFFFFF' : '#104B43', fontSize: 15, fontWeight: '700'}}>{label}</Text>
    </Pressable>
  );
}

export function Submit({
  label,
  save,
  disabled,
}: {
  label: string;
  save: () => Promise<void>;
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  return (
    <Action
      primary
      label={pending ? 'Saving…' : label}
      disabled={pending || disabled}
      onPress={async () => {
        setPending(true);
        try {
          await save();
        } catch (err) {
          Alert.alert('Could not save', String(err));
        } finally {
          setPending(false);
        }
      }}
    />
  );
}

export type Source = {api: Api; path: string};

export function Load<T>({
  api,
  path,
  retainDrafts,
  children,
}: Source & {retainDrafts?: boolean; children: (data: T, refresh: () => void) => React.ReactNode}) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{path: string; version: number} & ({data: T} | {error: string})>();
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setResult({path, version, data}),
      (err) => current && setResult({path, version, error: String(err)})
    );
    return () => {
      current = false;
    };
  }, [api, path, version]);
  if (result?.path !== path || (!retainDrafts && result.version !== version))
    return <ActivityIndicator size="large" color="#104B43" />;
  if ('error' in result)
    return (
      <View style={s.card}>
        <Text style={s.note}>{result.error}</Text>
        <Action label="Try again" onPress={refresh} />
      </View>
    );
  return <>{children(result.data, refresh)}</>;
}

export function words(key: string) {
  if (key === 'udise') return 'UDISE';
  return key.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
}

export function Field({
  label,
  value,
  change,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  change: (text: string) => void;
  keyboardType?: KeyboardTypeOptions;
}) {
  return (
    <View style={{gap: 4}}>
      <Text style={s.note}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
        style={s.field}
        onChangeText={change}
      />
    </View>
  );
}

export function Remove({
  api,
  path,
  label,
  description,
  refresh,
}: Source & {label: string; description: string; refresh: () => void}) {
  return (
    <Action
      label={label}
      onPress={() =>
        Alert.alert(label + '?', description, [
          {text: 'Cancel', style: 'cancel'},
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () =>
              api(path, 'DELETE')
                .then(refresh)
                .catch((err) => Alert.alert('Could not remove', String(err))),
          },
        ])
      }
    />
  );
}
