import React, {useState} from 'react';
import {ScrollView, Text, TextInput, View} from 'react-native';
import {addDays, formatDate, isDate} from '../paperless/src/school/calendar';
import type {Api} from './api';
import {Action, Load, Submit, s} from './school/ui';
import {Attendance, Classes, Meals} from './school/Register';
import {Settings} from './school/Settings';
import {Stock} from './school/Stock';
import {Reports} from './school/Reports';

type Listing = {id: string; name: string};
type Log = {
  id: number;
  userEmail: string;
  createdAt: string;
  subject: string;
  before: unknown;
  after: unknown;
};
const tabs = ['Attendance', 'Meals', 'Classes', 'Reports', 'Stock', 'Settings', 'Activity'] as const;

function DayPicker({date, today, change}: {date: string; today: string; change: (date: string) => void}) {
  const [draft, edit] = useState<string>();
  if (draft !== undefined) {
    const value = draft.split('/').reverse().join('-');
    return (
      <View style={s.card}>
        <Text style={s.label}>Go to date (DD/MM/YYYY)</Text>
        <TextInput
          style={s.field}
          accessibilityLabel="Date"
          autoFocus
          selectTextOnFocus
          value={draft}
          onChangeText={edit}
        />
        <View style={s.row}>
          <Action
            label="Go"
            primary
            disabled={!isDate(value) || value < '2000-01-01' || value > today}
            onPress={() => {
              change(value);
              edit(undefined);
            }}
          />
          <Action
            label="Today"
            onPress={() => {
              change(today);
              edit(undefined);
            }}
          />
          <Action label="Cancel" onPress={() => edit(undefined)} />
        </View>
      </View>
    );
  }
  return (
    <View style={[s.row, {justifyContent: 'space-between'}]}>
      <Action label="‹ Day" disabled={date <= '2000-01-01'} onPress={() => change(addDays(date, -1))} />
      <Action label={formatDate(date)} onPress={() => edit(formatDate(date))} />
      <Action label="Day ›" disabled={date >= today} onPress={() => change(addDays(date, 1))} />
    </View>
  );
}

export default function School({api}: {api: Api}) {
  const [school, select] = useState<Listing>();
  const [name, setName] = useState('');
  const [tab, setTab] = useState<(typeof tabs)[number]>('Attendance');
  // Match the backend's India school calendar, regardless of device timezone.
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const [date, setDate] = useState(today);

  if (!school)
    return (
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>My schools</Text>
        <Load<{schools: Listing[]}> api={api} path="/api/schools">
          {({schools}) => (
            <>
              {schools.map((item) => (
                <Action key={item.id} label={item.name} onPress={() => select(item)} />
              ))}
              <View style={s.card}>
                <Text style={s.label}>Add a school</Text>
                <TextInput
                  style={s.field}
                  placeholder="School name"
                  placeholderTextColor="#506867"
                  value={name}
                  onChangeText={setName}
                />
                <Submit
                  label="Create school"
                  disabled={!name.trim()}
                  save={async () => {
                    const created = await api<{school: Listing}>('/api/schools', 'POST', {name: name.trim()});
                    setName('');
                    setTab('Classes');
                    select(created.school);
                  }}
                />
              </View>
            </>
          )}
        </Load>
      </ScrollView>
    );

  const path = '/api/schools/' + school.id;
  return (
    <ScrollView key={school.id} contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <View style={s.row}>
        <Text style={[s.title, {flex: 1}]}>{school.name}</Text>
        <Action
          label="Switch"
          onPress={() => {
            select(undefined);
            setTab('Attendance');
            setDate(today);
          }}
        />
      </View>
      <ScrollView horizontal contentContainerStyle={{gap: 7}} showsHorizontalScrollIndicator={false}>
        {tabs.map((t) => (
          <Action key={t} primary={tab === t} label={t} onPress={() => setTab(t)} />
        ))}
      </ScrollView>
      {(tab === 'Attendance' || tab === 'Reports' || tab === 'Stock' || tab === 'Meals') && (
        <DayPicker date={date} today={today} change={setDate} />
      )}
      {tab === 'Attendance' && (
        <Attendance
          api={api}
          path={path}
          date={date}
          classes={() => setTab('Classes')}
          meals={() => setTab('Meals')}
        />
      )}
      {tab === 'Classes' && <Classes api={api} path={path} />}
      {tab === 'Meals' && <Meals api={api} path={path} date={date} />}
      {tab === 'Stock' && <Stock api={api} path={path} date={date} />}
      {tab === 'Settings' && (
        <Settings
          api={api}
          path={path}
          rename={(newName) =>
            select((current) => (current?.id === school.id ? {...current, name: newName} : current))
          }
        />
      )}
      {tab === 'Reports' && <Reports api={api} path={path} date={date} />}
      {tab === 'Activity' && (
        <Load<{entries: Log[]}> api={api} path={path + '/activity'}>
          {({entries}) =>
            entries.length === 0 ? (
              <Text style={s.note}>No changes yet.</Text>
            ) : (
              entries.map((item) => (
                <View key={item.id} style={s.card}>
                  <Text style={s.label}>
                    {item.before === null ? 'Added' : item.after === null ? 'Removed' : 'Updated'}{' '}
                    {item.subject}
                  </Text>
                  <Text style={s.note}>
                    {item.userEmail}
                    {'\n'}
                    {new Date(item.createdAt).toLocaleString()}
                  </Text>
                </View>
              ))
            )
          }
        </Load>
      )}
    </ScrollView>
  );
}
