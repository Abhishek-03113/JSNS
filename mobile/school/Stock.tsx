import React, {useState} from 'react';
import {Text, View} from 'react-native';
import {STOCK_ENTRY_KINDS, type StockEntry} from '../../paperless/src/school/meals/accounts';
import {CLASS_GROUP_KEYS} from '../../paperless/src/school/attendance';
import {FOOD_ITEMS, type FoodItem, type Quantities} from '../../paperless/src/school/meals/norms';
import {formatDate, isDate} from '../../paperless/src/school/calendar';
import {Action, Field, Load, Remove, Submit, s, words, type Source} from './ui';

type Row = StockEntry & {id: string};
type Ledger = {account: {groups: Record<string, {entries: Row[]}>}};
type Props = Source & {date: string};

export function Stock({api, path, date}: Props) {
  const month = date.slice(0, 7);
  return (
    <Load<Ledger> api={api} path={path + '/meals?month=' + month}>
      {({account}, refresh) => (
        <Register
          key={date}
          api={api}
          path={path + '/meals/stock'}
          date={date}
          groups={account.groups}
          refresh={refresh}
        />
      )}
    </Load>
  );
}

function Register({
  api,
  path,
  date,
  groups,
  refresh,
}: Props & {groups: Ledger['account']['groups']; refresh: () => void}) {
  const [entry, edit] = useState<Row | 'new'>();
  if (entry)
    return (
      <StockForm
        api={api}
        path={path}
        date={date}
        refresh={refresh}
        cancel={() => edit(undefined)}
        row={entry === 'new' ? undefined : entry}
      />
    );
  return (
    <>
      <Action primary label="Add stock entry" onPress={() => edit('new')} />
      <Text style={s.label}>Stock register · {date.slice(0, 7)}</Text>
      {Object.entries(groups).map(([group, {entries}]) => (
        <View key={group} style={s.card}>
          <Text style={s.label}>Grades {group}</Text>
          {!entries.length && <Text style={s.note}>No stock recorded this month.</Text>}
          {entries.map((row) => (
            <View key={row.id} style={{gap: 6}}>
              <Text style={s.label}>
                {formatDate(row.date)} · {words(row.kind)}
              </Text>
              <Text style={s.note}>
                {Object.entries(row.quantities)
                  .map(([name, n]) => words(name) + ' ' + n + ' kg')
                  .join(' · ') || '0 kg'}
              </Text>
              <Action label="Edit entry" onPress={() => edit(row)} />
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

function StockForm({
  api,
  path,
  date,
  row,
  refresh,
  cancel,
}: Props & {row?: Row; refresh: () => void; cancel: () => void}) {
  const [kind, setKind] = useState<StockEntry['kind']>(row?.kind ?? 'received');
  const [group, setGroup] = useState<StockEntry['classGroup']>(row?.classGroup ?? '1-5');
  const [day, setDay] = useState(formatDate(row?.date ?? date));
  const [amounts, setAmounts] = useState<Partial<Record<FoodItem, string>>>(() =>
    Object.fromEntries(Object.entries(row?.quantities ?? {}).map(([key, v]) => [key, String(v)]))
  );
  const monthly = kind === 'opening' || kind === 'requested';
  const effective = monthly ? date.slice(0, 7) + '-01' : day.split('/').reverse().join('-');
  const url = path + (row ? '/' + row.id : '');
  return (
    <View style={s.card}>
      <Text style={s.label}>{row ? 'Edit stock' : 'New stock entry'}</Text>
      <View style={s.row}>
        {CLASS_GROUP_KEYS.map((key) => (
          <Action key={key} primary={group === key} label={'Grades ' + key} onPress={() => setGroup(key)} />
        ))}
      </View>
      <View style={s.row}>
        {STOCK_ENTRY_KINDS.map((key) => (
          <Action key={key} primary={kind === key} label={words(key)} onPress={() => setKind(key)} />
        ))}
      </View>
      {monthly ? (
        <Text style={s.note}>Monthly entry dated {formatDate(effective)}</Text>
      ) : (
        <Field label="Date (DD/MM/YYYY)" value={day} change={setDay} />
      )}
      <Text style={s.label}>Quantities in kilograms</Text>
      <Text style={s.note}>Leave unused items blank. Use decimals for amounts below one kilogram.</Text>
      {FOOD_ITEMS.map((item) => (
        <Field
          key={item}
          label={words(item)}
          value={amounts[item] ?? ''}
          keyboardType="decimal-pad"
          change={(text) => setAmounts({...amounts, [item]: text})}
        />
      ))}
      <Submit
        label="Save stock entry"
        save={async () => {
          if (!isDate(effective) || effective.slice(0, 7) !== date.slice(0, 7))
            throw Error('Enter a date in ' + date.slice(0, 7) + '.');
          const quantities: Quantities = {};
          for (const item of FOOD_ITEMS) {
            const raw = amounts[item]?.trim();
            if (!raw) continue;
            if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || Number(raw) > 100000)
              throw Error('Enter a quantity from 0 to 100000 kg for ' + words(item) + '.');
            if (Number(raw) > 0) quantities[item] = Number(raw);
          }
          if (kind !== 'opening' && !Object.keys(quantities).length)
            throw Error('Enter at least one quantity.');
          await api(url, row ? 'PUT' : 'POST', {classGroup: group, kind, date: effective, quantities});
          refresh();
        }}
      />
      <Action label="Cancel" onPress={cancel} />
      {row && (
        <Remove
          api={api}
          path={url}
          label="Delete stock entry"
          description={words(row.kind) + ' · ' + formatDate(row.date) + ' · Grades ' + row.classGroup}
          refresh={refresh}
        />
      )}
    </View>
  );
}
