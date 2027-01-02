import React, {useState} from 'react';
import {fromByteArray} from 'base64-js';
import {NativeModules, ScrollView, Text, View} from 'react-native';
import {Action, Load, Submit, s, type Source} from './ui';

import {formatCell, type Report, type ReportSection as Section} from '../../paperless/src/documents/report';
import {academicYearOf} from '../../paperless/src/school/calendar';

type Definition = {name: string; period: 'now' | 'year' | 'month' | 'date'};

function Block({part}: {part: Section}) {
  if (part.kind === 'text')
    return (
      <Text selectable style={s.note}>
        {part.text}
      </Text>
    );
  return (
    <View style={{gap: 8}}>
      {!!part.heading && <Text style={s.label}>{part.heading}</Text>}
      {part.kind === 'facts' ? (
        part.facts.map(({label, value}, i) => (
          <Text style={s.note} key={i}>
            {label} · {value}
          </Text>
        ))
      ) : (
        <ScrollView horizontal>
          <View>
            <View style={{flexDirection: 'row', backgroundColor: '#E6F0EB'}}>
              {part.columns.map((col, i) => (
                <Text
                  key={i}
                  style={[s.note, {fontWeight: '700', padding: 8, width: Math.max(90, col.width * 9)}]}
                >
                  {col.label}
                </Text>
              ))}
            </View>
            {part.rows.map((row, j) => (
              <View
                key={j}
                style={{flexDirection: 'row', backgroundColor: row.isTotal ? '#F7F6F0' : 'white'}}
              >
                {row.cells.map((value, i) => {
                  const col = part.columns[i];
                  return (
                    <Text
                      selectable
                      key={i}
                      style={[s.note, {padding: 8, width: Math.max(90, col.width * 9)}]}
                    >
                      {formatCell(value, col)}
                    </Text>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

export function Reports({api, path, date}: Source & {date: string}) {
  const [report, select] = useState<Definition>();
  const [language, setLanguage] = useState('en');
  if (!report)
    return (
      <Load<{reports: Definition[]}> api={api} path={path + '/reports'}>
        {({reports}) =>
          reports.map((r) => (
            <Action
              key={r.name}
              label={r.name
                .split('-')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ')}
              onPress={() => select(r)}
            />
          ))
        }
      </Load>
    );

  const periods = {year: academicYearOf(date), month: date.slice(0, 7), date, now: ''};
  const url =
    path +
    '/reports/' +
    encodeURIComponent(report.name) +
    '?period=' +
    periods[report.period] +
    '&language=' +
    language;
  return (
    <>
      <View style={s.row}>
        <Action label="All reports" onPress={() => select(undefined)} />
        <Action label="English" primary={language === 'en'} onPress={() => setLanguage('en')} />
        <Action label="मराठी" primary={language === 'mr'} onPress={() => setLanguage('mr')} />
      </View>
      <View style={s.row}>
        {(['pdf', 'xlsx'] as const).map((format) => (
          <Submit
            key={format}
            label={'Save ' + format.toUpperCase()}
            save={async () => {
              const bytes = await api<ArrayBuffer>(url + '&format=' + format, 'GET', undefined, true);
              const mime =
                format === 'pdf'
                  ? 'application/pdf'
                  : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
              await NativeModules.PaperFile.save(
                report.name + '-' + date + '.' + format,
                mime,
                fromByteArray(new Uint8Array(bytes))
              );
            }}
          />
        ))}
      </View>
      <Load<{reports: Report[]}> api={api} path={url}>
        {({reports}) =>
          reports.map((r, i) => (
            <View key={i} style={s.card}>
              <Text style={s.title}>{r.title}</Text>
              <Text style={s.note}>{r.details.join('\n')}</Text>
              {r.sections.map((part, j) => (
                <Block key={j} part={part} />
              ))}
            </View>
          ))
        }
      </Load>
    </>
  );
}
