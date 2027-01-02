import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  NativeModules,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {client, signIn, type Api, type Profile, type Session} from './api';
import Quiz from './Quiz';
import School from './School';

const vault = NativeModules.DeviceSession;
const tabs = ['School', 'New quiz', 'My forms', 'Account'] as const;
type Account = {api: Api; profile: Profile; origin: string; expiresAt: number};

function Button({
  title,
  onPress,
  secondary = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({pressed}) => [s.button, secondary && s.secondary, pressed && {opacity: 0.7}]}
    >
      <Text style={[s.bold, {color: secondary ? '#104B43' : 'white'}]}>{title}</Text>
    </Pressable>
  );
}

export default function App() {
  const [account, setAccount] = useState<Account>();
  const [tab, select] = useState<(typeof tabs)[number]>('School');
  const [address, setAddress] = useState('');
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const current = useRef<Api>();

  function clearSession(message = '') {
    current.current = undefined;
    setAccount(undefined);
    select('School');
    setError(message);
    vault
      .save(null)
      .catch(() => setError('Could not clear this phone. Clear app storage in Android settings.'));
  }

  async function logout() {
    const api = current.current;
    clearSession();
    if (!api) return;
    try {
      await api('/auth/mobile/logout', 'POST');
    } catch {
      Alert.alert(
        'Signed out on this phone',
        'Server revocation could not be confirmed. The session expires within one hour.'
      );
    }
  }

  async function connect(saved?: Session) {
    setBusy(true);
    setError('');
    try {
      const session =
        saved ?? (await signIn(address, (id, scopes) => NativeModules.GoogleAccess.authorize(id, scopes)));
      const api: Api = client(session, () => {
        if (current.current === api) clearSession('Your session ended. Sign in again.');
      });
      const profile = await api<Profile>('/api/me');
      if (profile?.via !== 'mobile' || !profile.user?.email)
        throw new Error('Could not verify your mobile session.');
      await vault.save(JSON.stringify(session));
      current.current = api;
      setAccount({api, profile, origin: session.origin, expiresAt: session.expiresAt});
    } catch (e) {
      clearSession(e instanceof Error ? e.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    vault
      .read()
      .then((raw: string | null) => {
        if (!raw) return setBusy(false);
        const session: Session = JSON.parse(raw);
        setAddress(session.origin);
        return connect(session);
      })
      .catch(() => {
        clearSession('Please sign in again.');
        setBusy(false);
      });
  }, []);

  useEffect(() => {
    if (!account) return;
    const timer = setTimeout(() => {
      if (current.current === account.api) clearSession('Your one-hour session ended. Sign in again.');
    }, Math.max(0, account.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [account]);

  function open(path: string) {
    if (account)
      Linking.openURL(account.origin + path).catch(() => Alert.alert('Could not open your browser.'));
  }

  return (
    <View style={s.page}>
      <StatusBar backgroundColor="#104B43" barStyle="light-content" />
      <View style={s.header}>
        <View style={s.mark}>
          <Text style={s.lines}>● ━</Text>
          <Text style={[s.lines, {color: '#EFB557'}]}>● ━</Text>
        </View>
        <Text style={s.brand}>Paperless</Text>
        {account && <Text style={s.section}>{tab}</Text>}
      </View>
      {preview ? (
        <>
          <View style={{paddingHorizontal: 16, paddingTop: 12}}>
            <Button title="Exit offline preview" secondary onPress={() => setPreview(false)} />
          </View>
          <Quiz forms={false} />
        </>
      ) : !account ? (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.pad}>
          <Text style={s.kicker}>TEACHER WORKSPACE</Text>
          <Text style={s.title}>Welcome to Paperless</Text>
          <Text style={s.note}>Enter your school’s Paperless site to manage classes, meals and quizzes.</Text>
          {busy ? (
            <ActivityIndicator color="#104B43" size="large" />
          ) : (
            <>
              <Text style={s.bold}>Paperless site</Text>
              <TextInput
                style={s.input}
                value={address}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                accessibilityLabel="Paperless site"
                placeholder="https://your-school.example.org"
                placeholderTextColor="#778482"
                onChangeText={(v) => {
                  setAddress(v);
                  setError('');
                }}
              />
              {!!error && (
                <Text accessibilityRole="alert" style={s.error}>
                  {error}
                </Text>
              )}
              <Button title="Sign in with Google" onPress={() => void connect()} />
              <Text style={s.note}>
                Only use a site you trust. Google will ask for access to Forms and Apps Script. Your session
                lasts one hour.
              </Text>
              <Button secondary title="Try the quiz builder offline" onPress={() => setPreview(true)} />
            </>
          )}
        </ScrollView>
      ) : (
        <>
          {tab === 'School' && <School api={account.api} />}
          <View style={{flex: 1, display: tab === 'New quiz' || tab === 'My forms' ? 'flex' : 'none'}}>
            <Quiz api={account.api} forms={tab === 'My forms'} />
          </View>
          {tab === 'Account' && (
            <ScrollView contentContainerStyle={s.pad}>
              <Text style={s.kicker}>CONNECTED AS</Text>
              <Text style={s.title}>{account.profile.user.name || 'Teacher'}</Text>
              <Text selectable style={s.note}>
                {account.profile.user.email}
                {'\n'}
                {account.origin}
              </Text>
              <Button secondary title="School on the web ↗" onPress={() => open('/school')} />
              <Text style={s.note}>
                Session ends at {new Date(account.expiresAt).toLocaleTimeString()}. Save your work before
                signing out.
              </Text>
              <Button
                title="Sign out"
                onPress={() =>
                  Alert.alert('Sign out of Paperless?', 'Unsaved work will be lost.', [
                    {text: 'Cancel', style: 'cancel'},
                    {text: 'Sign out', style: 'destructive', onPress: () => void logout()},
                  ])
                }
              />
            </ScrollView>
          )}
          <View style={s.nav}>
            {tabs.map((t) => (
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{selected: t === tab}}
                key={t}
                onPress={() => select(t)}
                style={[s.tab, t === tab && s.active]}
              >
                <Text style={[s.label, t === tab && {color: '#104B43'}]}>{t}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  page: {flex: 1, backgroundColor: '#F7F6F0'},
  header: {
    backgroundColor: '#104B43',
    paddingHorizontal: 20,
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
  },
  brand: {color: 'white', fontWeight: '800', fontSize: 23, letterSpacing: -0.8},
  mark: {marginRight: 9},
  lines: {color: 'white', fontSize: 11, lineHeight: 12, fontWeight: '900'},
  section: {marginLeft: 'auto', color: '#DAEAE6', fontSize: 14, fontWeight: '600'},
  pad: {padding: 24, paddingTop: 36, maxWidth: 600, width: '100%', alignSelf: 'center'},
  kicker: {color: '#357B69', fontWeight: '800', letterSpacing: 1.6, fontSize: 12, marginBottom: 9},
  title: {fontWeight: '800', fontSize: 30, letterSpacing: -1, color: '#182F2D'},
  note: {fontSize: 16, lineHeight: 24, color: '#49605C', marginTop: 10, marginBottom: 22},
  bold: {fontWeight: '700', fontSize: 16, color: '#182F2D'},
  input: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#B6C7C0',
    borderRadius: 12,
    padding: 14,
    marginVertical: 10,
    fontSize: 16,
    color: '#182F2D',
  },
  button: {backgroundColor: '#104B43', borderRadius: 12, padding: 16, alignItems: 'center', marginBottom: 10},
  secondary: {backgroundColor: '#DDEDE5'},
  error: {color: '#A32123', marginVertical: 10, fontSize: 15},
  nav: {flexDirection: 'row', backgroundColor: 'white', borderTopWidth: 1, borderColor: '#DAE4DE'},
  tab: {
    flex: 1,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 3,
    borderTopColor: 'transparent',
  },
  active: {borderTopColor: '#EFB557', backgroundColor: '#EEF6F0'},
  label: {fontWeight: '700', fontSize: 13, color: '#546662'},
});
