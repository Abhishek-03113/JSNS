import React, {useState} from 'react';
import {Alert, Text, TextInput, View} from 'react-native';
import {Action, Load, Submit, s, type Source} from './ui';

import type {AttendanceRecord, DaySummary, SchoolClass} from '../../paperless/src/school/attendance';
type Group = SchoolClass & {teacherId: string | null};
type Register = {classes: Group[]; records: AttendanceRecord[]; days: DaySummary[]};
type Daily = Source & {date: string};
const title = (group: Group) => 'Grade ' + group.grade + ' ' + group.section;

export function Attendance({
  api,
  path,
  date,
  classes,
  meals,
}: Daily & {classes: () => void; meals: () => void}) {
  return (
    <Load<Register> retainDrafts api={api} path={path + '/attendance?from=' + date + '&to=' + date}>
      {({classes: groups, records, days}, refresh) => {
        const day = days[0];
        if (day.isHoliday)
          return (
            <View style={s.card}>
              <Text style={s.label}>School holiday</Text>
              <Text style={s.note}>Choose a dish to record a working day.</Text>
              <Action label="Open meals" onPress={meals} />
            </View>
          );
        const total = day.totals.school;
        return (
          <>
            <View style={[s.card, {backgroundColor: '#104B43'}]}>
              <Text style={{color: '#EFB557', fontWeight: '700'}}>
                {total.markedClasses} of {total.expectedClasses} classes marked
              </Text>
              <Text style={[s.title, {color: 'white'}]}>
                {total.present} present · {total.absent} absent
              </Text>
            </View>
            {groups.map((group) => {
              const record = records.find((r) => r.classId === group.id);
              if (!record && group.closedOn && group.closedOn <= date) return null;
              return (
                <Mark
                  key={[group.id, record?.present, record?.enrolled].join('/')}
                  api={api}
                  path={path}
                  date={date}
                  group={group}
                  record={record}
                  refresh={refresh}
                />
              );
            })}
            <Action label="Manage classes" onPress={classes} />
          </>
        );
      }}
    </Load>
  );
}

function Mark({
  api,
  path,
  date,
  group,
  record,
  refresh,
}: Daily & {
  group: Group;
  record?: Register['records'][number];
  refresh: () => void;
}) {
  const [count, setCount] = useState(record?.present.toString() ?? '');
  const enrolled = record?.enrolled ?? group.enrolled;
  const valid = /^\d+$/.test(count) && Number(count) <= enrolled;
  const save = async (clear: boolean) => {
    await api(path + '/attendance', 'PUT', {
      date,
      entries: [
        {
          classId: group.id,
          present: clear ? null : Number(count),
          absent: clear ? null : enrolled - Number(count),
        },
      ],
    });
    refresh();
  };
  return (
    <View style={s.card}>
      <Text style={s.label}>
        {title(group)} · {enrolled} enrolled
      </Text>
      <Text style={s.note}>
        {record ? 'Marked' : 'Unmarked'} ·{' '}
        {valid ? enrolled - Number(count) + ' absent' : 'Enter present count'}
      </Text>
      <View style={s.row}>
        <TextInput
          keyboardType="number-pad"
          accessibilityLabel={title(group) + ' present'}
          style={[s.field, {flex: 1}]}
          value={count}
          onChangeText={setCount}
          placeholder="Present"
          placeholderTextColor="#506867"
        />
        <Action label="All present" onPress={() => setCount(String(enrolled))} />
      </View>
      <Submit
        label="Save attendance"
        disabled={!valid || record?.present === Number(count)}
        save={() => save(false)}
      />
      {record && (
        <Action
          label="Clear entry"
          onPress={() =>
            Alert.alert('Clear attendance?', title(group) + ' · ' + date, [
              {text: 'Cancel', style: 'cancel'},
              {
                text: 'Clear',
                style: 'destructive',
                onPress: () => save(true).catch((err) => Alert.alert('Could not clear', String(err))),
              },
            ])
          }
        />
      )}
    </View>
  );
}

export function Classes({api, path}: Source) {
  return (
    <Load<{classes: Group[]}> api={api} path={path}>
      {({classes}, refresh) => (
        <>
          <ClassEditor api={api} path={path} refresh={refresh} />
          {classes
            .filter((c) => !c.closedOn)
            .map((group) => (
              <ClassEditor key={group.id} api={api} path={path} group={group} refresh={refresh} />
            ))}
        </>
      )}
    </Load>
  );
}

function ClassEditor({api, path, group, refresh}: Source & {group?: Group; refresh: () => void}) {
  const [grade, setGrade] = useState(group?.grade.toString() ?? '');
  const [section, setSection] = useState(group?.section ?? '');
  const [count, setCount] = useState(group?.enrolled.toString() ?? '');
  const [editing, edit] = useState(!group);
  const url = path + '/classes' + (group ? '/' + group.id : '');
  if (group && !editing)
    return (
      <View style={[s.card, s.row]}>
        <Text style={[s.label, {flex: 1}]}>
          {title(group)} · {group.enrolled} enrolled
        </Text>
        <Action label="Edit" onPress={() => edit(true)} />
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.label}>{group ? 'Edit class' : 'Add a class'}</Text>
      <Text style={s.note}>Grade (1–12) and section</Text>
      <View style={s.row}>
        <TextInput
          style={[s.field, {flex: 1}]}
          accessibilityLabel="Grade"
          value={grade}
          keyboardType="number-pad"
          onChangeText={setGrade}
        />
        <TextInput
          style={[s.field, {flex: 1}]}
          accessibilityLabel="Section"
          value={section}
          placeholder="Optional"
          placeholderTextColor="#506867"
          onChangeText={setSection}
        />
      </View>
      <Text style={s.note}>Students enrolled</Text>
      <TextInput
        style={s.field}
        accessibilityLabel="Students enrolled"
        value={count}
        keyboardType="number-pad"
        onChangeText={setCount}
      />
      <Submit
        label={group ? 'Save changes' : 'Add class'}
        disabled={!/^([1-9]|1[0-2])$/.test(grade) || !/^\d+$/.test(count) || Number(count) > 2000}
        save={async () => {
          await api(url, group ? 'PUT' : 'POST', {
            grade: Number(grade),
            section: section.trim(),
            enrolled: Number(count),
            teacherId: group?.teacherId ?? null,
          });
          refresh();
        }}
      />
      {group && (
        <>
          <Action label="Cancel" onPress={refresh} />
          <Action
            label="Close class"
            onPress={() =>
              Alert.alert(
                'Close ' + title(group) + '?',
                'Classes with attendance retain their history. Empty classes are deleted.',
                [
                  {text: 'Cancel', style: 'cancel'},
                  {
                    text: 'Close class',
                    style: 'destructive',
                    onPress: () =>
                      api(url, 'DELETE')
                        .then(refresh)
                        .catch((err) => Alert.alert('Could not close', String(err))),
                  },
                ]
              )
            }
          />
        </>
      )}
    </View>
  );
}

type MealView = {
  account: {
    days: {date: string; dish: string | null; isChanged: boolean}[];
    norms: {dishes: {name: string}[]};
    groups: Record<string, {plates: number; cost: number; closing: Record<string, number>}>;
  };
  missingEntries: Record<string, number>;
};

export function Meals({api, path, date}: Daily) {
  const month = date.slice(0, 7);
  return (
    <Load<MealView> api={api} path={path + '/meals?month=' + month}>
      {({account, missingEntries}, refresh) => {
        const day = account.days.find((d) => d.date === date)!;
        const change = async (dish?: string | null) => {
          await api(
            path + '/days/' + date,
            dish === undefined ? 'DELETE' : 'PUT',
            dish === undefined ? undefined : {dish}
          );
          refresh();
        };
        return (
          <>
            <View style={s.card}>
              <Text style={s.note}>{day.isChanged ? 'Recorded menu' : 'Planned menu'}</Text>
              <Text style={s.title}>{day.dish ?? 'Holiday'}</Text>
              <Text style={s.note}>Choose the dish served</Text>
              <View style={s.row}>
                {[...account.norms.dishes.map((d) => d.name), null].map((dish) => (
                  <Action
                    label={dish ?? 'Holiday'}
                    key={dish ?? 'holiday'}
                    primary={dish === day.dish}
                    onPress={() =>
                      Alert.alert('Update ' + date + '?', dish ?? 'Mark as a holiday', [
                        {text: 'Cancel', style: 'cancel'},
                        {
                          text: 'Save',
                          onPress: () =>
                            change(dish).catch((err) => Alert.alert('Could not save', String(err))),
                        },
                      ])
                    }
                  />
                ))}
              </View>
              {day.isChanged && <Submit label="Restore planned menu" save={() => change()} />}
            </View>
            <Text style={s.label}>Meal accounts · {month}</Text>
            {Object.entries(account.groups).map(([key, group]) => (
              <View style={s.card} key={key}>
                <Text style={s.label}>Grades {key}</Text>
                <Text style={s.title}>
                  {group.plates} plates · ₹{group.cost}
                </Text>
                {missingEntries[key] > 0 && (
                  <Text style={s.note}>{missingEntries[key]} attendance entries missing</Text>
                )}
                <Text style={s.note}>Closing stock (kg)</Text>
                {Object.entries(group.closing)
                  .filter(([, v]) => v !== 0)
                  .map(([item, qty]) => (
                    <Text key={item} style={s.note}>
                      {item} · {qty}
                    </Text>
                  ))}
              </View>
            ))}
          </>
        );
      }}
    </Load>
  );
}
