import React, {useState} from 'react';
import {Text, View} from 'react-native';
import {
  FACILITIES,
  FACILITY_NAMES,
  PROFILE_FIELDS,
  STAFF_ROLES,
  type Facilities,
  type Profile,
  type StaffMember,
} from '../../paperless/src/school/profile';
import {Action, Field, Load, Remove, Submit, words, s, type Source} from './ui';

type SchoolProfile = {name: string; profile: Profile; facilities: Facilities};
type Member = StaffMember & {id: string};
type Details = {school: SchoolProfile; staff: Member[]; users: string[]};
type Editor = Source & {refresh: () => void};
const sections = ['Profile', 'Staff', 'Access'] as const;

export function Settings({api, path, rename}: Source & {rename: (name: string) => void}) {
  const [section, setSection] = useState<(typeof sections)[number]>('Profile');
  return (
    <>
      <View style={s.row}>
        {sections.map((key) => (
          <Action key={key} label={key} primary={section === key} onPress={() => setSection(key)} />
        ))}
      </View>
      <Load<Details> api={api} path={path}>
        {({school, staff, users}, refresh) => {
          const editor = {api, path, refresh};
          if (section === 'Staff') return <Staff {...editor} staff={staff} />;
          if (section === 'Access') return <Access {...editor} users={users} />;
          return <ProfileForm {...editor} school={school} rename={rename} />;
        }}
      </Load>
    </>
  );
}

function ProfileForm({
  api,
  path,
  school,
  rename,
  refresh,
}: Editor & {school: SchoolProfile; rename: (name: string) => void}) {
  const [name, setName] = useState(school.name);
  const [profile, setProfile] = useState(school.profile);
  const [facilities, setFacilities] = useState(school.facilities);
  const [expanded, expand] = useState(false);
  return (
    <View style={s.card}>
      <Text style={s.label}>School details</Text>
      <Field label="School name" value={name} change={setName} />
      {PROFILE_FIELDS.map((key) => (
        <Field
          key={key}
          label={words(key)}
          value={profile[key] ?? ''}
          keyboardType={key === 'email' ? 'email-address' : key === 'phone' ? 'phone-pad' : 'default'}
          change={(value) => setProfile({...profile, [key]: value})}
        />
      ))}
      <Action label={expanded ? 'Hide facilities' : 'Edit facilities'} onPress={() => expand(!expanded)} />
      {expanded &&
        FACILITY_NAMES.map((key) => {
          const kind = FACILITIES[key];
          if (kind === 'yesNo')
            return (
              <View key={key} style={{gap: 4}}>
                <Text style={s.note}>{words(key)}</Text>
                <View style={s.row}>
                  {[true, false, null].map((value) => (
                    <Action
                      key={String(value)}
                      label={value === null ? 'Unset' : value ? 'Yes' : 'No'}
                      primary={(facilities[key] ?? null) === value}
                      onPress={() => setFacilities({...facilities, [key]: value})}
                    />
                  ))}
                </View>
              </View>
            );
          return (
            <Field
              key={key}
              label={words(key)}
              value={String(facilities[key] ?? '')}
              keyboardType={kind === 'count' ? 'number-pad' : 'default'}
              change={(v) => setFacilities({...facilities, [key]: v})}
            />
          );
        })}
      <Submit
        label="Save profile"
        disabled={!name.trim()}
        save={async () => {
          const values = {...facilities};
          for (const key of FACILITY_NAMES) {
            if (FACILITIES[key] !== 'count') continue;
            const v = values[key];
            if (v == null || v === '') {
              values[key] = null;
              continue;
            }
            if (!/^\d+$/.test(String(v)) || Number(v) > 1000)
              throw Error(words(key) + ' must be a whole number up to 1000.');
            values[key] = Number(v);
          }
          await api(path, 'PUT', {name: name.trim(), profile, facilities: values});
          rename(name.trim());
          refresh();
        }}
      />
    </View>
  );
}

const blank: StaffMember = {
  name: '',
  role: 'teacher',
  designation: '',
  responsibilities: '',
  subjects: '',
  phone: '',
};
function Staff({api, path, staff, refresh}: Editor & {staff: Member[]}) {
  const [member, edit] = useState<StaffMember & {id?: string}>();
  if (!member)
    return (
      <>
        <Action primary label="Add staff member" onPress={() => edit(blank)} />
        {staff.map((person) => (
          <View key={person.id} style={s.card}>
            <Text style={s.label}>{person.name}</Text>
            <Text style={s.note}>
              {[words(person.role), person.phone, person.subjects].filter(Boolean).join(' · ')}
            </Text>
            <Action label="Edit staff member" onPress={() => edit(person)} />
          </View>
        ))}
      </>
    );
  const url = path + '/staff' + (member.id ? '/' + member.id : '');
  return (
    <View style={s.card}>
      <Text style={s.label}>Staff member</Text>
      <View style={s.row}>
        {STAFF_ROLES.map((role) => (
          <Action
            key={role}
            primary={member.role === role}
            label={words(role)}
            onPress={() => edit({...member, role})}
          />
        ))}
      </View>
      {(['name', 'designation', 'subjects', 'responsibilities', 'phone'] as const).map((key) => (
        <Field
          key={key}
          label={words(key)}
          value={member[key]}
          keyboardType={key === 'phone' ? 'phone-pad' : 'default'}
          change={(v) => edit({...member, [key]: v})}
        />
      ))}
      <Submit
        label="Save staff member"
        disabled={!member.name.trim()}
        save={async () => {
          const {id, ...data} = member;
          await api(url, id ? 'PUT' : 'POST', data);
          refresh();
        }}
      />
      <Action label="Cancel" onPress={() => edit(undefined)} />
      {member.id && (
        <Remove
          api={api}
          path={url}
          label="Remove staff member"
          description={member.name}
          refresh={refresh}
        />
      )}
    </View>
  );
}

function Access({api, path, users, refresh}: Editor & {users: string[]}) {
  const [email, setEmail] = useState('');
  return (
    <>
      <View style={s.card}>
        <Text style={s.label}>Who can edit this school</Text>
        <Text style={s.note}>
          Each person can edit records and manage access. Adding a staff member alone does not grant access.
        </Text>
        <Field label="Google account email" keyboardType="email-address" value={email} change={setEmail} />
        <Submit
          label="Grant editing access"
          disabled={!email.trim()}
          save={async () => {
            await api(path + '/users', 'POST', {email: email.trim()});
            refresh();
          }}
        />
      </View>
      {users.map((user) => (
        <View key={user} style={s.card}>
          <Text style={s.note}>{user}</Text>
          {users.length > 1 && (
            <Remove
              api={api}
              path={path + '/users/' + encodeURIComponent(user)}
              label="Revoke access"
              description={user}
              refresh={refresh}
            />
          )}
        </View>
      ))}
    </>
  );
}
