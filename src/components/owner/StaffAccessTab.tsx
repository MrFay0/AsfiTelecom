import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { UserCheck, Trash2, Shield } from 'lucide-react';
import { BOOTSTRAPPED_OWNER_EMAIL, db, handleFirestoreError, OperationType } from '../../firebase';
import { t } from '../../i18n/translations';
import {
  clampString,
  EMAIL_REGEX,
  type Language,
  type StaffInvite,
} from '../../types';

interface StaffAccessTabProps {
  lang: Language;
  staffInvites: StaffInvite[];
  onChanged: () => void;
}

export const StaffAccessTab: React.FC<StaffAccessTabProps> = ({
  lang,
  staffInvites,
  onChanged,
}) => {
  const copy = t(lang);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'staff' | 'admin'>('staff');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const normalizedEmail = clampString(email, 160).toLowerCase();
    const cleanName = clampString(displayName, 100);

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setErrorMsg(
        lang === 'bn' ? 'সঠিক গুগল/জিমেইল ঠিকানা লিখুন।' : 'Please enter a valid Google email address.'
      );
      return;
    }
    if (normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL) {
      setErrorMsg(
        lang === 'bn'
          ? 'প্রধান মালিকের অ্যাকাউন্ট ইতিমধ্যেই অনুমোদিত।'
          : 'The bootstrapped owner account already has full access.'
      );
      return;
    }
    if (!cleanName) {
      setErrorMsg(lang === 'bn' ? 'স্টাফের নাম লিখুন।' : 'Please enter staff member name.');
      return;
    }

    setSaving(true);
    try {
      const existing = staffInvites.find((s) => s.id === normalizedEmail);
      if (existing) {
        await updateDoc(doc(db, 'staffInvites', normalizedEmail), {
          displayName: cleanName,
          role,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'staffInvites', normalizedEmail), {
          email: normalizedEmail,
          displayName: cleanName,
          role,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEmail('');
      setDisplayName('');
      setRole('staff');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staffInvites/${normalizedEmail}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (invite: StaffInvite) => {
    try {
      await updateDoc(doc(db, 'staffInvites', invite.id), {
        active: !invite.active,
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staffInvites/${invite.id}`);
    }
  };

  const handleDeleteStaff = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'staffInvites', id));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `staffInvites/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0B1F3A] text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#132B4D] text-[#EAB308] flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-[#EAB308] font-medium">
              {lang === 'bn' ? 'প্রধান মালিক অ্যাকাউন্ট' : 'Bootstrapped Shop Owner'}
            </p>
            <p className="text-sm font-mono-num font-bold">{BOOTSTRAPPED_OWNER_EMAIL}</p>
          </div>
        </div>
        <p className="text-xs text-slate-300 max-w-md">
          {lang === 'bn'
            ? 'অনুমোদিত স্টাফরা নিজস্ব গুগল অ্যাকাউন্ট দিয়ে শপ ম্যানেজারে প্রবেশ করতে পারবেন, তবে শুধুমাত্র মালিক স্টাফ তালিকা পরিবর্তন করতে পারবেন।'
            : 'Invited staff can access the Shop Manager using their verified Google account, while only the shop owner can manage staff access.'}
        </p>
      </div>

      {/* Add Staff Form */}
      <form
        onSubmit={handleAddStaff}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <UserCheck className="w-5 h-5 text-[#0B1F3A]" />
          <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.tabStaff}</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'স্টাফের গুগল ইমেইল *' : 'Staff Google Email *'}
            </label>
            <input
              type="email"
              required
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff.member@gmail.com"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'স্টাফের নাম *' : 'Staff Name *'}
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={lang === 'bn' ? 'যেমন: করিম (টেকনিশিয়ান)' : 'e.g. Karim (Technician)'}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দায়িত্ব (Role)' : 'Role'}
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'staff' | 'admin')}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              <option value="staff">{lang === 'bn' ? 'স্টাফ / টেকনিশিয়ান' : 'Staff / Technician'}</option>
              <option value="admin">{lang === 'bn' ? 'ম্যানেজার (Admin)' : 'Shop Manager (Admin)'}</option>
            </select>
          </div>
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving
              ? lang === 'bn'
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : lang === 'bn'
              ? 'স্টাফ অনুমোদন দিন'
              : 'Authorize Staff Member'}
          </button>
        </div>
      </form>

      {/* Staff List Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'অনুমোদিত স্টাফ তালিকা' : 'Authorized Staff & Admins'}
          </h3>
          <span className="text-xs font-mono-num text-slate-500">
            {staffInvites.length} {lang === 'bn' ? 'জন' : 'members'}
          </span>
        </div>

        {staffInvites.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'এখনো কোনো স্টাফ যোগ করা হয়নি।' : 'No additional staff members added yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{lang === 'bn' ? 'নাম' : 'Name'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'ইমেইল' : 'Google Email'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'দায়িত্ব' : 'Role'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {staffInvites.map((invite) => (
                  <tr key={invite.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-slate-900">{invite.displayName}</td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600">{invite.email}</td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 uppercase">
                      {invite.role}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={invite.active ? 'text-emerald-700' : 'text-slate-400'}>
                        {invite.active
                          ? lang === 'bn'
                            ? 'সক্রিয়'
                            : 'Active'
                          : lang === 'bn'
                          ? 'নিষ্ক্রিয়'
                          : 'Paused'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(invite)}
                          className="px-3 py-1 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          {invite.active
                            ? lang === 'bn'
                              ? 'বিরতি দিন'
                              : 'Pause'
                            : lang === 'bn'
                            ? 'সক্রিয় করুন'
                            : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteStaff(invite.id)}
                          aria-label="Revoke staff"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
