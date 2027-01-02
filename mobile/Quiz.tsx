import React, {useState} from 'react';
import {
  Alert,
  FlatList,
  NativeModules,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type {Api} from './api';
import {EXAMPLE_PAPER} from '../paperless/src/web/lib/example';
import {isQuestion, isSection, type FormSettings, type Question} from '../paperless/src/web/lib/mcq';
import {FormCard, Forms, type Form} from './quiz/Forms';
import {checkAnswer, choose, prepareForm, readPaper, type Draft} from './quiz/paper';
import {importPaper, type PaperFile} from './quiz/importPaper';
import {Action, s, showError} from './quiz/ui';

const switches = [
  ['student', 'Ask for name and roll number'],
  ['keepLetters', 'Keep choice letters'],
  ['headings', 'Keep section headings'],
  ['pages', 'Split sections into pages'],
  ['shuffle', 'Shuffle questions'],
] as const;

function Settings({value, update}: {value: FormSettings; update: (settings: FormSettings) => void}) {
  return (
    <View style={s.card}>
      <Text style={s.subtitle}>Form settings</Text>
      <Text style={s.bold}>Quiz title</Text>
      <TextInput
        accessibilityLabel="Quiz title"
        value={value.title}
        style={s.field}
        onChangeText={(title) => update({...value, title})}
      />
      <Text style={s.bold}>Description</Text>
      <TextInput
        multiline
        accessibilityLabel="Description"
        value={value.description}
        style={s.field}
        onChangeText={(description) => update({...value, description})}
      />
      <Text style={s.bold}>Points per question</Text>
      <TextInput
        accessibilityLabel="Points per question"
        style={s.field}
        keyboardType="number-pad"
        value={value.points ? String(value.points) : ''}
        placeholder="0"
        placeholderTextColor="#516866"
        maxLength={3}
        onChangeText={(text) => update({...value, points: Number(text.replace(/\D/g, ''))})}
      />
      {switches.map(([key, label]) => (
        <View key={key} style={s.row}>
          <Text style={[s.muted, {flex: 1}]}>{label}</Text>
          <Switch
            accessibilityLabel={label}
            value={value[key]}
            trackColor={{true: '#104B43'}}
            onValueChange={(enabled) => update({...value, [key]: enabled})}
          />
        </View>
      ))}
      <Text style={s.bold}>After submission</Text>
      <TextInput
        multiline
        accessibilityLabel="Confirmation message"
        value={value.confirm}
        style={s.field}
        onChangeText={(confirm) => update({...value, confirm})}
      />
    </View>
  );
}

function Answers({question, select}: {question: Question; select: (index: number) => void}) {
  const flagged = checkAnswer(question);
  const warning = question.flags.some((flag) => flag.t === 'few')
    ? 'Edit the paper to add a second choice.'
    : question.answer < 0
    ? 'Pick the correct answer.'
    : question.flags.some((flag) => flag.t === 'conflict')
    ? 'The key and marked answer differ. Tap the correct one.'
    : 'Check the text and tap an answer to confirm.';
  return (
    <View style={s.card}>
      <Text style={s.label}>QUESTION {question.n}</Text>
      <Text style={s.subtitle}>{question.q}</Text>
      {question.word ? <Text style={s.bold}>Underlined · {question.word}</Text> : null}
      {flagged && <Text style={{color: '#80560B', fontWeight: '600'}}>{warning}</Text>}
      {question.options.map(({label, text}, index) => {
        const checked = question.answer === index;
        return (
          <Pressable
            key={index}
            accessibilityRole="radio"
            accessibilityState={{checked}}
            onPress={() => select(index)}
            style={[s.field, s.row, checked && {backgroundColor: '#E5F3E9', borderColor: '#104B43'}]}
          >
            <Text style={s.bold}>{label}</Text>
            <Text style={{flex: 1, color: '#182F2D', fontSize: 16}}>{text}</Text>
            {checked && <Text style={s.bold}>✓</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

export default function Quiz({api, forms}: {api?: Api; forms: boolean}) {
  const [paper, setPaper] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [result, setResult] = useState<Form>();
  const [saving, setSaving] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const [reading, setReading] = useState(false);

  async function pickPaper() {
    setReading(true);
    try {
      const file: PaperFile | null = await NativeModules.PaperFile.pick();
      if (!file) return;
      const text = importPaper(file);
      if (!text.trim()) throw new Error('No text found. Choose a paper with typed questions.');
      setPaper(text);
    } catch (err) {
      Alert.alert('Could not import paper', showError(err));
    } finally {
      setReading(false);
    }
  }

  function review(text: string) {
    try {
      setDraft(readPaper(text));
      setOnlyFlagged(false);
      setPaper(text);
    } catch (err) {
      Alert.alert('Could not read paper', showError(err));
    }
  }

  async function publish(quiz: Draft) {
    if (saving) return;
    let body;
    try {
      body = prepareForm(quiz);
    } catch (err) {
      Alert.alert('Check the quiz', showError(err));
      return;
    }
    if (!api) {
      Alert.alert(
        'Quiz checked',
        'Your paper is ready. To publish, sign in and import it again. This offline preview does not save a draft.'
      );
      return;
    }
    setSaving(true);
    try {
      const created = await api<{form: Form}>('/api/forms', 'POST', body);
      setResult(created.form);
      setDraft(undefined);
      setPaper('');
    } catch (err) {
      Alert.alert('Could not confirm creation', showError(err) + '\nCheck My forms before trying again.');
    } finally {
      setSaving(false);
    }
  }

  if (forms && api) return <Forms api={api} />;
  if (result)
    return (
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.mark} />
        <Text style={s.title}>{result.status === 'created' ? 'Quiz created' : 'Check form status'}</Text>
        <FormCard form={result} />
        <Action label="Start another quiz" onPress={() => setResult(undefined)} />
      </ScrollView>
    );
  if (!draft)
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <View style={s.mark} />
        <Text style={s.title}>New quiz</Text>
        <Text style={s.muted}>
          Open or paste a question paper in English or Marathi. Check the answers before creating a Google
          Form.
        </Text>
        <View style={s.card}>
          <Action
            label={reading ? 'Reading…' : 'Open .docx or .txt'}
            disabled={reading}
            onPress={() =>
              paper.trim()
                ? Alert.alert('Replace current text?', 'Opening a file will replace the text below.', [
                    {text: 'Cancel', style: 'cancel'},
                    {text: 'Choose file', onPress: pickPaper},
                  ])
                : pickPaper()
            }
          />
          <Text style={s.label}>QUESTION PAPER</Text>
          <TextInput
            multiline
            textAlignVertical="top"
            style={[s.field, {height: 245}]}
            value={paper}
            onChangeText={setPaper}
            accessibilityLabel="Question paper"
            placeholder={
              '1. Which planet is known as the Red Planet?\nA) Venus\nB) Mars\nC) Saturn\n\nAnswer key\n1. B'
            }
            placeholderTextColor="#677D79"
          />
          <Action
            primary
            label="Review answers"
            disabled={reading || !paper.trim()}
            onPress={() => review(paper)}
          />
        </View>
        {!paper && <Action label="Try a sample paper" onPress={() => review(EXAMPLE_PAPER)} />}
      </ScrollView>
    );

  const questions = draft.model.items.filter(isQuestion);
  const flagged = questions.filter(checkAnswer);
  return (
    <View style={{flex: 1}} pointerEvents={saving ? 'none' : 'auto'}>
      <FlatList
        data={onlyFlagged ? flagged : draft.model.items}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(_, index) => String(index)}
        contentContainerStyle={s.content}
        ListHeaderComponent={
          <View style={{gap: 12}}>
            <Text style={s.title}>Review answers</Text>
            <Text style={s.muted}>
              {questions.length} questions · {flagged.length} to check
            </Text>
            {(flagged.length > 0 || onlyFlagged) && (
              <View style={s.row}>
                <Text style={s.bold}>Show only questions to check</Text>
                <Switch
                  accessibilityLabel="Show only questions to check"
                  value={onlyFlagged}
                  onValueChange={setOnlyFlagged}
                  trackColor={{true: '#104B43'}}
                />
              </View>
            )}
            <Action
              label="Edit paper"
              onPress={() =>
                Alert.alert(
                  'Edit original paper?',
                  'Returning to the text resets answer changes and form settings.',
                  [
                    {text: 'Cancel', style: 'cancel'},
                    {text: 'Edit paper', onPress: () => setDraft(undefined)},
                  ]
                )
              }
            />
          </View>
        }
        renderItem={({item}) =>
          isSection(item) ? (
            <Text style={s.subtitle}>{item.section}</Text>
          ) : (
            <Answers question={item} select={(index) => setDraft(choose(draft, item, index))} />
          )
        }
        ListFooterComponent={
          <View style={{gap: 16}}>
            <Settings value={draft.settings} update={(settings) => setDraft({...draft, settings})} />
            <Action
              primary
              label={!api ? 'Check quiz offline' : saving ? 'Creating…' : 'Create Google Form'}
              disabled={saving}
              onPress={() => publish(draft)}
            />
          </View>
        }
      />
    </View>
  );
}
