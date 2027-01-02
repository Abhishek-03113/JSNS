import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Alert, BackHandler, Linking, NativeModules, StatusBar} from 'react-native';
import WebView from 'react-native-webview';
import {ORIGIN, isPaperless, validSession, signIn, type Session} from './api';
import {local, page} from './pages';

const vault = NativeModules.DeviceSession;
const login = page('login');
const preview = page('builder');

export default function App() {
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const [session, setSession] = useState<Session>();
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(true);

  function signedOut() {
    setSession(undefined);
    setOffline(false);
    vault
      .save(null)
      .catch(() => Alert.alert('Could not clear session', 'Clear app storage in Android settings.'));
  }

  async function connect(restore = false) {
    setBusy(true);
    try {
      const next: Session | null = restore
        ? JSON.parse(await vault.read())
        : await signIn((id, scopes) => NativeModules.GoogleAccess.authorize(id, scopes));
      if (!validSession(next)) return signedOut();
      await vault.attach(next.token);
      if (!restore) await vault.save(JSON.stringify(next));
      setSession(next);
    } catch (error) {
      signedOut();
      Alert.alert('Could not sign in', String(error));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void connect(true);
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(signedOut, Math.max(0, session.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (offline) setOffline(false);
      else if (canGoBack.current) web.current?.goBack();
      else return false;
      return true;
    });
    return () => back.remove();
  }, [offline]);

  return (
    <>
      <StatusBar backgroundColor="#fffffd" barStyle="dark-content" />
      {busy ? (
        <ActivityIndicator style={{flex: 1}} />
      ) : (
        <WebView
          key={session ? 'online' : offline ? 'builder' : 'login'}
          ref={web}
          source={session ? {uri: ORIGIN + '/school'} : offline ? preview : login}
          allowFileAccess={false}
          thirdPartyCookiesEnabled={false}
          originWhitelist={[ORIGIN, local]}
          onOpenWindow={({nativeEvent: {targetUrl}}) => {
            if (!session) return;
            if (/^https:\/\/(docs\.google\.com|forms\.gle)\//.test(targetUrl))
              Linking.openURL(targetUrl).catch(() => Alert.alert('Unable to open the link.'));
            else if (isPaperless(targetUrl))
              web.current?.injectJavaScript('location.assign(' + JSON.stringify(targetUrl) + ');true;');
          }}
          onNavigationStateChange={(state) => {
            canGoBack.current = state.canGoBack;
          }}
          injectedJavaScript={
            session
              ? "if(document.getElementById('go')) window.ReactNativeWebView.postMessage('signed-out');true;"
              : undefined
          }
          onMessage={({nativeEvent: {data, url}}) => {
            if (session) {
              if (data === 'signed-out' && (url === ORIGIN || url.startsWith(ORIGIN + '/'))) signedOut();
            } else if (url === local || url + '/' === local || url === 'about:blank') {
              // Android can report about:blank for loadDataWithBaseURL on bundled pages.
              if (offline) setOffline(false);
              else if (data === 'preview:') setOffline(true);
              else if (data === 'sign-in') void connect();
            }
          }}
        />
      )}
    </>
  );
}
