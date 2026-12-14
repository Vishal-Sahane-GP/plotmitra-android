import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, Pencil } from 'lucide-react-native';
import { C } from '@/components/ui';
import { fonts } from '@/lib/fonts';
import { kv } from '@/lib/kv';
import { ApiError, type UserProfile } from '@/lib/api';
import { getProfile, putProfile, type ServerProfile } from '@/lib/profileApi';

// Email, profession and company: optional, saved on the server (/users/profile, table user_profiles).
// A copy stays on the phone (per user id) so the card shows at once and offline.
export type ProfileDetails = { email: string; profession: string; company: string };

const PROFESSIONS = ['Buyer', 'Broker / Agent', 'Developer', 'Architect', 'Lawyer', 'Surveyor', 'Investor', 'Other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const keyFor = (id: number) => `profile_${id}`;
// Set once the phone's details are on the server: from then on the server's answer is the truth
// (before the server existed, details were kept on the phone only and are sent up once)
const syncedKey = (id: number) => `profile_synced_${id}`;

/** Drops the details saved on this phone (account deleted) */
export const clearProfileDetails = (id: number) => { kv.remove(keyFor(id)); kv.remove(syncedKey(id)); };

const EMPTY: ProfileDetails = { email: '', profession: '', company: '' };

const fromServer = (p: ServerProfile): ProfileDetails =>
  ({ email: p.email ?? '', profession: p.profession ?? '', company: p.company ?? '' });
const anyOf = (d: ProfileDetails) => !!(d.email || d.profession || d.company);

/** Only what the user saved themselves (the backend email is not shown until they save it) */
function loadDetails(user: UserProfile): ProfileDetails {
  const raw = kv.get(keyFor(user.id));
  if (!raw) return EMPTY;
  try { return { ...EMPTY, ...JSON.parse(raw) }; } catch { return EMPTY; }
}

/** Render with key={user?.id} so another login on this phone starts from that user's details */
export function ProfileCard({ user, mobile, onSaved }: { user: UserProfile | null; mobile: string; onSaved: () => void }) {
  const [details, setDetails] = useState<ProfileDetails | null>(() => (user ? loadDetails(user) : null));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileDetails>(EMPTY);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The server's details replace the phone's copy; offline or failing, the copy stays shown
  useEffect(() => {
    if (!user) return;
    let alive = true;
    (async () => {
      try {
        const server = fromServer(await getProfile());
        if (!alive) return;
        const local = loadDetails(user);
        if (!anyOf(server) && anyOf(local) && !kv.get(syncedKey(user.id))) {
          // Details saved on this phone before the server kept them: send them up once
          const sent = fromServer(await putProfile(local));
          kv.set(syncedKey(user.id), '1');
          if (!alive) return;
          kv.set(keyFor(user.id), JSON.stringify(sent));
          setDetails(sent);
          return;
        }
        kv.set(syncedKey(user.id), '1');
        kv.set(keyFor(user.id), JSON.stringify(server));
        setDetails(server);
      } catch { /* offline / not available yet: keep the phone's copy */ }
    })();
    return () => { alive = false; };
  }, [user]);

  const hasAny = !!details && !!(details.email || details.profession || details.company);
  // Avatar letter: company, else email, else "P"; summary line: profession · company, else email
  const initial = ((details?.company || details?.email || 'P').trim()[0] || 'P').toUpperCase();
  const summary = details && hasAny
    ? [details.profession, details.company].filter(Boolean).join(' · ') || details.email
    : 'Add email, profession and company';

  const startEdit = () => {
    if (!details || !user) return;
    // Email box starts with the backend email until the user has saved one of their own
    setDraft({ ...details, email: details.email || user.email || '' }); setEmailError(null); setSaveError(null); setEditing(true);
  };

  /** Saved on the server first; on failure the form stays open with what the user typed */
  const save = async () => {
    if (!user || saving) return;
    const next = { email: draft.email.trim(), profession: draft.profession, company: draft.company.trim() };
    if (next.email && !EMAIL_RE.test(next.email)) { setEmailError('Enter a valid email address'); return; }
    setSaving(true); setSaveError(null);
    try {
      const saved = fromServer(await putProfile(next));
      kv.set(keyFor(user.id), JSON.stringify(saved));
      kv.set(syncedKey(user.id), '1');
      setDetails(saved); setEditing(false); onSaved();
    } catch (e) {
      setSaveError(e instanceof ApiError && e.status !== 404 && e.status < 500 && e.message
        ? e.message : "Couldn't save. Check your internet and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.card}>
      <View style={s.top}>
        <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <View style={s.mobileRow}>
            <Text style={s.mobile}>{mobile}</Text>
            {user && (
              <View style={s.verified}>
                <Check size={9} color="#15803d" strokeWidth={4} />
                <Text style={s.verifiedText}>Verified</Text>
              </View>
            )}
          </View>
          {user && <Text style={s.summary} numberOfLines={1}>{summary}</Text>}
        </View>
        {user && !editing && (
          <Pressable onPress={startEdit} style={s.editBtn} accessibilityRole="button">
            <Pencil size={12} color={C.blue} strokeWidth={2.4} />
            <Text style={s.editText}>{hasAny ? 'Edit' : 'Add details'}</Text>
          </Pressable>
        )}
      </View>

      {/* Only after the user saved details, and only the fields they filled in */}
      {details && hasAny && !editing && (
        <View style={s.rows}>
          {!!details.email && <InfoRow label="Email" value={details.email} />}
          {!!details.profession && <InfoRow label="Profession" value={details.profession} />}
          {!!details.company && <InfoRow label="Company" value={details.company} />}
        </View>
      )}

      {editing && (
        <View style={s.form}>
          <Field label="Mobile number" required>
            <View style={[s.input, s.inputLocked]}><Text style={s.lockedText}>{mobile}</Text></View>
            <Text style={s.hint}>Used to log in. Contact support to change it.</Text>
          </Field>
          <Field label="Email">
            <TextInput
              value={draft.email}
              onChangeText={(email) => { setDraft((d) => ({ ...d, email })); setEmailError(null); }}
              placeholder="name@example.com" placeholderTextColor="#9aa1ab"
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
              style={[s.input, !!emailError && { borderColor: C.red }]}
            />
            {!!emailError && <Text style={[s.hint, { color: C.red }]}>{emailError}</Text>}
          </Field>
          <Field label="Profession">
            <View style={s.chips}>
              {PROFESSIONS.map((p) => {
                const on = draft.profession === p;
                return (
                  <Pressable key={p} onPress={() => setDraft((d) => ({ ...d, profession: on ? '' : p }))} style={[s.chip, on && s.chipOn]}>
                    <Text style={[s.chipText, on && s.chipTextOn]}>{p}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Field>
          <Field label="Company name">
            <TextInput
              value={draft.company}
              onChangeText={(company) => setDraft((d) => ({ ...d, company }))}
              placeholder="Company or firm" placeholderTextColor="#9aa1ab"
              autoCapitalize="words" style={s.input}
            />
          </Field>
          {!!saveError && <Text style={[s.hint, { color: C.red }]}>{saveError}</Text>}
          <View style={s.actions}>
            <Pressable onPress={() => setEditing(false)} disabled={saving} style={[s.actionBtn, s.cancel, saving && { opacity: 0.5 }]}><Text style={s.cancelText}>Cancel</Text></Pressable>
            <Pressable onPress={save} disabled={saving} style={[s.actionBtn, s.save, saving && { opacity: 0.8 }]}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.saveText}>Save</Text>}
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.infoRow}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.fieldLabel}>{label}{required ? <Text style={{ color: C.red }}> *</Text> : <Text style={s.optional}>  optional</Text>}</Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontFamily: fonts.extrabold },
  mobileRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mobile: { fontSize: 15, fontFamily: fonts.extrabold, color: C.dark, letterSpacing: 0.2 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#e9f8ee', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999 },
  verifiedText: { fontSize: 10, fontFamily: fonts.extrabold, color: '#15803d' },
  summary: { fontSize: 12, color: C.faint, fontFamily: fonts.regular },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#cfdcf0' },
  editText: { fontSize: 12, fontFamily: fonts.bold, color: C.blue },
  rows: { marginTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  infoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 10, borderBottomWidth: 1, borderBottomColor: '#f4f5f7' },
  infoLabel: { width: 84, fontSize: 12, color: C.faint, fontFamily: fonts.regular },
  infoValue: { flex: 1, fontSize: 13, color: C.dark, fontFamily: fonts.semibold },
  form: { marginTop: 12, gap: 12, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 },
  fieldLabel: { fontSize: 12, fontFamily: fonts.semibold, color: C.dark },
  optional: { fontSize: 11, color: '#9aa1ab', fontFamily: fonts.regular },
  input: { height: 42, borderWidth: 1, borderColor: '#d5dae2', borderRadius: 10, paddingHorizontal: 12, fontSize: 13.5, color: C.dark, fontFamily: fonts.regular, justifyContent: 'center' },
  inputLocked: { backgroundColor: C.chip },
  lockedText: { fontSize: 13.5, color: C.faint, fontFamily: fonts.semibold },
  hint: { fontSize: 11, color: C.faint, fontFamily: fonts.regular },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, height: 30, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff', justifyContent: 'center' },
  chipOn: { borderColor: C.blue, backgroundColor: '#eef4fc' },
  chipText: { fontSize: 12, color: '#374151', fontFamily: fonts.regular },
  chipTextOn: { color: C.blue, fontFamily: fonts.bold },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  actionBtn: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: C.chip },
  cancelText: { fontSize: 13, fontFamily: fonts.bold, color: C.dark },
  save: { backgroundColor: C.blue },
  saveText: { fontSize: 13, fontFamily: fonts.bold, color: '#fff' },
});
