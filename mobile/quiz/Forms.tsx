import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Alert, Linking, ScrollView, Share, Text, View} from 'react-native';
import type {Api} from '../api';
import {Action, s, showError} from './ui';

export type Form = {
  id: string;
  title: string;
  status: 'created' | 'failed' | 'pending';
  error: string | null;
  questionCount: number;
  studentUrl: string | null;
  editUrl: string | null;
  responsesUrl: string | null;
  responseCount: number | null;
  acceptingResponses: boolean | null;
  createdAt: string;
};

type Page = {forms: Form[]; total: number};

export function FormCard({form, children}: React.PropsWithChildren<{form: Form}>) {
  const {studentUrl, editUrl, responsesUrl} = form;
  const linkError = (error: unknown) => Alert.alert('Unable to open link', showError(error));
  const open = (url: string) => Linking.openURL(url).catch(linkError);
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={s.label}>
          {form.status === 'created'
            ? form.acceptingResponses === false
              ? 'CLOSED'
              : 'CREATED'
            : form.status.toUpperCase()}
        </Text>
        <Text style={s.muted}>{new Date(form.createdAt).toLocaleDateString()}</Text>
      </View>
      <Text style={s.subtitle}>{form.title}</Text>
      <Text style={s.muted}>
        {form.questionCount} questions ·{' '}
        {form.responseCount == null ? 'No count yet' : `${form.responseCount} responses`}
      </Text>
      {form.error ? <Text style={s.error}>{form.error}</Text> : null}
      {studentUrl && (
        <Action
          primary
          label="Share student link"
          onPress={() => Share.share({message: form.title + '\n' + studentUrl}).catch(linkError)}
        />
      )}
      {(editUrl || responsesUrl) && (
        <View style={s.row}>
          {editUrl && <Action label="Edit form" onPress={() => open(editUrl)} />}
          {responsesUrl && <Action label="Responses" onPress={() => open(responsesUrl)} />}
        </View>
      )}
      {children}
    </View>
  );
}

export function Forms({api}: {api: Api}) {
  const [page, setPage] = useState<Page>({forms: [], total: 0});
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  async function sync(action: 'list' | 'more' | 'stats' | 'retry' | 'remove', id?: string) {
    setBusy(true);
    setError('');
    try {
      if (action === 'retry') await api('/api/forms/' + id + '/retry', 'POST');
      if (action === 'remove') await api('/api/forms/' + id, 'DELETE');
      if (action === 'stats') {
        const result = await api<Page & {unavailable: string[]}>('/api/forms/stats', 'POST');
        setPage(result);
        if (result.unavailable.length) setError('Some response counts could not be refreshed.');
      } else {
        const offset = action === 'more' ? page.forms.length : 0;
        const next = await api<Page>('/api/forms?limit=20&offset=' + offset);
        setPage(offset ? {forms: [...page.forms, ...next.forms], total: next.total} : next);
      }
    } catch (err) {
      setError(showError(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void sync('list');
  }, [api]);

  function remove(form: Form) {
    Alert.alert(
      'Remove record?',
      `“${form.title}” will stay in Google Drive. Only its Paperless record will be removed.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Remove', style: 'destructive', onPress: () => sync('remove', form.id)},
      ],
    );
  }

  return (
    <ScrollView contentContainerStyle={s.content}>
      <View style={s.mark} />
      <Text style={s.title}>My forms</Text>
      <View style={s.row}>
        <Text style={s.muted}>{page.total} saved</Text>
        <Action label="Refresh counts" disabled={busy} onPress={() => sync('stats')} />
      </View>
      {busy && <ActivityIndicator color="#104B43" />}
      {error ? (
        <>
          <Text accessibilityLiveRegion="polite" style={s.error}>
            {error}
          </Text>
          <Action label="Reload forms" disabled={busy} onPress={() => sync('list')} />
        </>
      ) : null}
      {!page.total && !busy && !error && <Text style={s.muted}>Create a quiz to see its links here.</Text>}
      {page.forms.map((form) => (
        <FormCard key={form.id} form={form}>
          <View style={s.row}>
            {form.status === 'failed' && (
              <Action label="Retry" disabled={busy} onPress={() => sync('retry', form.id)} />
            )}
            <Action label="Remove record" danger disabled={busy} onPress={() => remove(form)} />
          </View>
        </FormCard>
      ))}
      {page.forms.length < page.total && (
        <Action disabled={busy} label="Load more" onPress={() => sync('more')} />
      )}
    </ScrollView>
  );
}
